/**
 * Employee memory service (S40–S41).
 *
 * - Memories belong to one member and are shared across that member's rooms;
 *   reads/writes always scope by `member_id`.
 * - L3 selection: pinned first, then keyword relevance to the current user
 *   message, then most recently used, capped by `memoryTopK`.
 * - Explicit "记住…" messages store an `instruction` memory for the targeted
 *   members; auto extraction runs a lightweight model call after a reply and
 *   records usage under `kind='memory'`.
 * - Conflicts keep the newer entry and flag older similar entries as
 *   `superseded`; capacity beyond `memoryMaxPerMember` evicts least-recently
 *   used, unpinned entries. Extraction failures stay silent.
 */
import { IPC_CHANNELS } from '@shared/ipc'
import type { Member, Memory, MemoryKind } from '@shared/types'
import {
  isMemoryKind,
  MEMORY_AUTO_MAX_PER_TURN,
  MEMORY_CONTENT_MAX,
  normalizeMemoryText,
  type MemoryView,
} from '@shared/memory'
import { truncateChars } from '@shared/chat'
import { broadcastToAll } from '../main/window'
import { logger } from '../main/logger'
import type { MarlDatabase } from './db'
import { createRepositories, type Repositories } from './db/repositories'
import { estimateTokens } from '../adapters/estimate'
import type { LlmService } from './llm'
import type { UsageEmitter, UsageService } from './usage'
import { createUsageService } from './usage'
import { AppError } from './errors'
import { getSetting } from './settings'
import {
  buildSystemPrompt,
  currentPromptLocale,
  memoryExtractionInstruction,
  resolvePromptLocale,
} from './prompt'

export interface MemoryServiceOptions {
  db: MarlDatabase
  llm?: LlmService
  usage?: UsageService
  emit?: UsageEmitter
  /** Settings reader override for tests; defaults to the settings service. */
  getSetting?: (key: string) => string | undefined
}

export interface MemoryExtractionInput {
  memberId: string
  roomId: string
  userMessageId: string | null
  assistantMessageId: string | null
  userContent: string
  assistantContent: string
}

export interface MemoryService {
  list(memberId: unknown): MemoryView[]
  create(memberId: unknown, input: unknown): MemoryView
  update(id: unknown, input: unknown): MemoryView
  remove(id: unknown): void
  clear(memberId: unknown): number
  /** Select L3 memories for a prompt (does not touch usage counters). */
  selectForPrompt(memberId: string, userText: string): Memory[]
  /** Increment `use_count` / `last_used_at` for memories that entered a prompt. */
  markUsed(ids: string[]): number
  /** Store an explicit "记住…" instruction (deduped, ≤200 chars). */
  recordExplicit(memberId: string, content: string, sourceMessageId: string | null): MemoryView
  /** Background extraction after a completed reply; resolves when finished. */
  extractAfterReply(input: MemoryExtractionInput): Promise<void>
  /** Wait for every in-flight extraction (tests / shutdown helpers). */
  awaitPending(): Promise<void>
}

function asRecord(value: unknown, label = 'input'): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AppError('INVALID_ARGUMENT', `${label} must be an object`)
  }
  return value as Record<string, unknown>
}

function readId(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new AppError('INVALID_ARGUMENT', `${label} is required`)
  }
  return value
}

function hasControlChars(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

function readContent(value: unknown): string {
  if (typeof value !== 'string') {
    throw new AppError('INVALID_ARGUMENT', 'content must be a string')
  }
  const trimmed = value.trim()
  if (!trimmed) throw new AppError('INVALID_ARGUMENT', 'content is required')
  if (Array.from(trimmed).length > MEMORY_CONTENT_MAX) {
    throw new AppError('INVALID_ARGUMENT', 'content is too long')
  }
  if (hasControlChars(trimmed)) {
    throw new AppError('INVALID_ARGUMENT', 'content has control characters')
  }
  return trimmed
}

function readKind(value: unknown, fallback?: MemoryKind): MemoryKind {
  if (value === undefined && fallback) return fallback
  if (!isMemoryKind(value)) {
    throw new AppError('INVALID_ARGUMENT', 'invalid memory kind')
  }
  return value
}

function readPinned(value: unknown, fallback = false): boolean {
  if (value === undefined) return fallback
  if (typeof value !== 'boolean') {
    throw new AppError('INVALID_ARGUMENT', 'pinned must be a boolean')
  }
  return value
}

/** Tokens for keyword relevance: Latin words (2+) plus CJK bigrams. */
function tokenSet(text: string): Set<string> {
  const lower = text.toLowerCase()
  const tokens = new Set<string>()
  const words = lower.match(/[a-z0-9]{2,}/g) ?? []
  for (const word of words) tokens.add(word)
  const runs = lower.match(/[\u4e00-\u9fff]+/g) ?? []
  for (const run of runs) {
    if (run.length === 1) continue
    for (let index = 0; index < run.length - 1; index += 1) {
      tokens.add(run.slice(index, index + 2))
    }
  }
  return tokens
}

function relevanceScore(content: string, queryTokens: Set<string>): number {
  if (queryTokens.size === 0) return 0
  const lower = content.toLowerCase()
  let score = 0
  for (const token of queryTokens) {
    if (lower.includes(token)) score += 1
  }
  return score
}

/** Overlap coefficient over tokens; used to spot contradicting newer entries. */
function similarity(left: string, right: string): number {
  const a = tokenSet(left)
  const b = tokenSet(right)
  if (a.size === 0 || b.size === 0) return 0
  let shared = 0
  for (const token of a) {
    if (b.has(token)) shared += 1
  }
  return shared / Math.min(a.size, b.size)
}

function timestampOf(iso: string | null | undefined): number {
  if (!iso) return 0
  const value = Date.parse(iso)
  return Number.isFinite(value) ? value : 0
}

function parseExtractedMemories(text: string): Array<{ kind: MemoryKind; content: string }> {
  let raw = text.trim()
  raw = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim()
  const start = raw.indexOf('[')
  const end = raw.lastIndexOf(']')
  if (start === -1 || end <= start) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw.slice(start, end + 1))
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  const out: Array<{ kind: MemoryKind; content: string }> = []
  for (const item of parsed) {
    if (out.length >= MEMORY_AUTO_MAX_PER_TURN) break
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const record = item as Record<string, unknown>
    if (!isMemoryKind(record.kind) || typeof record.content !== 'string') continue
    const content = normalizeMemoryText(record.content)
    if (!content) continue
    out.push({ kind: record.kind, content })
  }
  return out
}

const SIMILARITY_THRESHOLD = 0.5

export function createMemoryService(options: MemoryServiceOptions): MemoryService {
  const { db } = options
  const repos: Repositories = createRepositories(db)
  const emit: UsageEmitter =
    options.emit ?? ((channel, payload) => broadcastToAll(channel, payload))
  const usage: UsageService = options.usage ?? createUsageService(db, { emit, repos })
  const llm = options.llm
  const pending = new Set<Promise<void>>()

  function readSetting(key: string): string | undefined {
    if (options.getSetting) return options.getSetting(key)
    try {
      return getSetting(key)
    } catch {
      return undefined
    }
  }

  function readNumberSetting(key: string, fallback: number, min: number, max: number): number {
    const value = Number(readSetting(key))
    if (!Number.isFinite(value)) return fallback
    return Math.min(max, Math.max(min, Math.floor(value)))
  }

  function autoExtractEnabled(): boolean {
    return readSetting('memoryAutoExtract') !== '0'
  }

  function emitChanged(memberId: string): void {
    try {
      emit(IPC_CHANNELS.memoryChanged, { memberId })
    } catch (error) {
      logger.warn('failed to broadcast memory:changed', { memberId, error })
    }
  }

  function requireMember(raw: unknown): Member {
    const memberId = readId(raw, 'memberId')
    const member = repos.members.get(memberId)
    if (!member) throw new AppError('NOT_FOUND', 'member not found')
    return member
  }

  function requireMemory(raw: unknown): Memory {
    const id = readId(raw, 'id')
    const memory = repos.memories.get(id)
    if (!memory) throw new AppError('NOT_FOUND', 'memory not found')
    return memory
  }

  function toView(memory: Memory): MemoryView {
    let sourceRoomId: string | null = null
    let sourceRoomType: MemoryView['sourceRoomType'] = null
    let sourceExists = false
    if (memory.source_message_id) {
      const message = repos.messages.get(memory.source_message_id)
      if (message) {
        sourceExists = true
        const room = repos.rooms.get(message.room_id)
        if (room) {
          sourceRoomId = room.id
          sourceRoomType = room.type
        }
      }
    }
    return {
      id: memory.id,
      memberId: memory.member_id,
      content: memory.content,
      kind: memory.kind,
      pinned: memory.pinned === 1,
      superseded: memory.superseded === 1,
      sourceMessageId: memory.source_message_id,
      sourceRoomId,
      sourceRoomType,
      sourceExists,
      createdAt: memory.created_at,
      updatedAt: memory.updated_at,
      lastUsedAt: memory.last_used_at,
      useCount: memory.use_count,
    }
  }

  function enforceCapacity(memberId: string): void {
    const max = readNumberSetting('memoryMaxPerMember', 200, 1, 10_000)
    const all = repos.memories.listByMember(memberId)
    let excess = all.length - max
    if (excess <= 0) return
    const candidates = all
      .filter((item) => item.pinned !== 1)
      .sort((left, right) => {
        const leftUsed = timestampOf(left.last_used_at ?? left.updated_at)
        const rightUsed = timestampOf(right.last_used_at ?? right.updated_at)
        if (leftUsed !== rightUsed) return leftUsed - rightUsed
        return timestampOf(left.created_at) - timestampOf(right.created_at)
      })
    for (const candidate of candidates) {
      if (excess <= 0) break
      if (repos.memories.remove(candidate.id)) excess -= 1
    }
  }

  interface InsertResult {
    memory: Memory
    created: boolean
    changed: boolean
  }

  function insertMemory(
    memberId: string,
    input: {
      content: string
      kind: MemoryKind
      pinned: boolean
      sourceMessageId: string | null
    },
    notify: boolean,
  ): InsertResult {
    const content = input.content.trim()
    const active = repos.memories.listActiveByMember(memberId)
    const existing = active.find(
      (item) =>
        item.kind === input.kind && item.content.trim().toLowerCase() === content.toLowerCase(),
    )
    if (existing) {
      return { memory: existing, created: false, changed: false }
    }
    for (const item of active) {
      if (item.kind !== input.kind) continue
      if (similarity(item.content, content) >= SIMILARITY_THRESHOLD) {
        repos.memories.markSuperseded(item.id)
      }
    }
    const memory = repos.memories.create({
      member_id: memberId,
      content,
      kind: input.kind,
      source_message_id: input.sourceMessageId,
      pinned: input.pinned ? 1 : 0,
      superseded: 0,
      last_used_at: null,
      use_count: 0,
    })
    enforceCapacity(memberId)
    if (notify) emitChanged(memberId)
    return { memory: repos.memories.get(memory.id) ?? memory, created: true, changed: true }
  }

  function list(memberIdRaw: unknown): MemoryView[] {
    const member = requireMember(memberIdRaw)
    return repos.memories.listByMember(member.id).map(toView)
  }

  function create(memberIdRaw: unknown, inputRaw: unknown): MemoryView {
    const member = requireMember(memberIdRaw)
    const raw = asRecord(inputRaw)
    const content = readContent(raw.content)
    const kind = readKind(raw.kind, 'fact')
    const pinned = readPinned(raw.pinned, false)
    const result = insertMemory(member.id, { content, kind, pinned, sourceMessageId: null }, true)
    return toView(result.memory)
  }

  function update(idRaw: unknown, inputRaw: unknown): MemoryView {
    const memory = requireMemory(idRaw)
    const raw = asRecord(inputRaw)
    const patch: Partial<Memory> = {}
    if (raw.content !== undefined) {
      patch.content = readContent(raw.content)
      patch.superseded = 0
    }
    if (raw.kind !== undefined) {
      patch.kind = readKind(raw.kind)
      patch.superseded = 0
    }
    if (raw.pinned !== undefined) {
      patch.pinned = readPinned(raw.pinned) ? 1 : 0
    }
    repos.memories.update(memory.id, patch)
    const updated = repos.memories.get(memory.id) ?? memory
    if (patch.content !== undefined && updated.superseded === 0) {
      for (const other of repos.memories.listActiveByMember(memory.member_id)) {
        if (other.id === updated.id || other.kind !== updated.kind) continue
        if (similarity(other.content, updated.content) >= SIMILARITY_THRESHOLD) {
          repos.memories.markSuperseded(other.id)
        }
      }
    }
    emitChanged(memory.member_id)
    return toView(repos.memories.get(memory.id) ?? updated)
  }

  function remove(idRaw: unknown): void {
    const memory = requireMemory(idRaw)
    repos.memories.remove(memory.id)
    emitChanged(memory.member_id)
  }

  function clear(memberIdRaw: unknown): number {
    const member = requireMember(memberIdRaw)
    const removed = repos.memories.removeByMember(member.id)
    emitChanged(member.id)
    return removed
  }

  function selectForPrompt(memberId: string, userText: string): Memory[] {
    const topK = readNumberSetting('memoryTopK', 20, 1, 100)
    const active = repos.memories.listActiveByMember(memberId)
    if (active.length === 0) return []
    const query = tokenSet(userText ?? '')
    const scored = active.map((memory) => ({
      memory,
      pinned: memory.pinned === 1,
      relevance: relevanceScore(memory.content, query),
      recent: timestampOf(memory.last_used_at ?? memory.updated_at ?? memory.created_at),
    }))
    scored.sort((left, right) => {
      if (left.pinned !== right.pinned) return left.pinned ? -1 : 1
      if (left.relevance !== right.relevance) return right.relevance - left.relevance
      if (left.recent !== right.recent) return right.recent - left.recent
      if (left.memory.updated_at !== right.memory.updated_at) {
        return left.memory.updated_at < right.memory.updated_at ? 1 : -1
      }
      return left.memory.id < right.memory.id ? -1 : 1
    })
    return scored.slice(0, topK).map((item) => item.memory)
  }

  function markUsed(ids: string[]): number {
    let touched = 0
    const members = new Set<string>()
    for (const id of new Set(ids)) {
      const memory = repos.memories.get(id)
      if (!memory || memory.superseded === 1) continue
      if (repos.memories.markUsed(memory.id)) {
        touched += 1
        members.add(memory.member_id)
      }
    }
    for (const memberId of members) emitChanged(memberId)
    return touched
  }

  function recordExplicit(
    memberId: string,
    content: string,
    sourceMessageId: string | null,
  ): MemoryView {
    const member = requireMember(memberId)
    const normalized = normalizeMemoryText(content)
    if (!normalized) throw new AppError('INVALID_ARGUMENT', 'content is required')
    const result = insertMemory(
      member.id,
      { content: normalized, kind: 'instruction', pinned: false, sourceMessageId },
      true,
    )
    return toView(result.memory)
  }

  async function runExtraction(input: MemoryExtractionInput): Promise<void> {
    const member = repos.members.get(input.memberId)
    if (!member) return
    const room = repos.rooms.get(input.roomId)
    if (!room) return
    const model = repos.models.get(member.model_id)
    if (!model || model.enabled !== 1) return
    const provider = repos.providers.get(model.provider_id)
    if (!provider || provider.enabled !== 1) return
    const position = repos.positions.get(member.position_id)
    const locale = currentPromptLocale()
    const promptLocale = resolvePromptLocale(locale)
    const existing = selectForPrompt(member.id, input.userContent)
    const prompt = buildSystemPrompt(member, room, {
      locale: promptLocale,
      position,
      memories: existing,
      runtime: memoryExtractionInstruction(promptLocale),
      // Extraction is a JSON-only tool call, not a conversation with the user.
      behavior: false,
    })
    const payload = JSON.stringify({
      userMessage: truncateChars(input.userContent, 1000),
      assistantReply: truncateChars(input.assistantContent, 1500),
    })

    const startedAt = Date.now()
    let firstChunkAt: number | null = null
    let text = ''
    let reported: { input: number; output: number } | null = null
    let failure: { code: string; message: string } | null = null

    if (!llm) return
    try {
      const stream = llm.chatWithModel(model.id, {
        system: prompt.system,
        messages: [{ role: 'user', content: payload }],
      })
      for await (const chunk of stream) {
        if (chunk.type === 'text') {
          if (firstChunkAt === null) firstChunkAt = Date.now()
          text += chunk.text
        } else if (chunk.type === 'usage') {
          reported = {
            input: Math.max(0, Math.round(chunk.inputTokens)),
            output: Math.max(0, Math.round(chunk.outputTokens)),
          }
        }
      }
    } catch (error) {
      failure = {
        code: error instanceof Error ? error.message.slice(0, 80) : 'unknown',
        message: error instanceof Error ? error.message : String(error),
      }
    }

    const latencyMs = Math.max(0, Date.now() - startedAt)
    const ttftMs = firstChunkAt === null ? 0 : Math.max(0, firstChunkAt - startedAt)
    const skipTokens = Boolean(failure) && !reported && !text
    const tokensIn =
      reported?.input ?? (skipTokens ? 0 : estimateTokens(prompt.system) + estimateTokens(payload))
    const tokensOut = reported?.output ?? (skipTokens ? 0 : estimateTokens(text))
    try {
      usage.record({
        roomId: room.id,
        memberId: member.id,
        modelId: model.id,
        providerId: model.provider_id,
        messageId: input.assistantMessageId,
        kind: 'memory',
        tokensIn,
        tokensOut,
        ttftMs,
        latencyMs,
        ok: !failure,
        errorCode: failure ? 'memory_extract_failed' : null,
      })
    } catch (error) {
      logger.warn('failed to record memory extraction usage', { memberId: member.id, error })
    }
    if (failure) {
      logger.debug('memory extraction request failed silently', { memberId: member.id })
      return
    }

    const extracted = parseExtractedMemories(text)
    if (extracted.length === 0) return

    // Skip anything already stored (active or superseded) and duplicates in-batch.
    const seen = new Set(
      repos.memories
        .listByMember(member.id)
        .map((item) => `${item.kind}:${item.content.trim().toLowerCase()}`),
    )
    let added = false
    for (const item of extracted) {
      const key = `${item.kind}:${item.content.toLowerCase()}`
      if (seen.has(key)) continue
      seen.add(key)
      const result = insertMemory(
        member.id,
        {
          content: item.content,
          kind: item.kind,
          pinned: false,
          sourceMessageId: input.userMessageId,
        },
        false,
      )
      if (result.changed) added = true
    }
    if (added) emitChanged(member.id)
  }

  function extractAfterReply(input: MemoryExtractionInput): Promise<void> {
    if (!llm || !autoExtractEnabled() || !input.userContent.trim()) return Promise.resolve()
    const task = runExtraction(input).catch((error: unknown) => {
      logger.warn('memory extraction failed silently', {
        memberId: input.memberId,
        error: error instanceof Error ? error.message : String(error),
      })
    })
    pending.add(task)
    void task.finally(() => pending.delete(task))
    return task
  }

  async function awaitPending(): Promise<void> {
    while (pending.size > 0) {
      await Promise.allSettled([...pending])
    }
  }

  return {
    list,
    create,
    update,
    remove,
    clear,
    selectForPrompt,
    markUsed,
    recordExplicit,
    extractAfterReply,
    awaitPending,
  }
}

let singleton: MemoryService | null = null

export function initMemoryService(db: MarlDatabase, llm?: LlmService, usage?: UsageService): void {
  singleton = createMemoryService({ db, llm, usage })
}

export function getMemoryService(): MemoryService {
  if (!singleton) throw new Error('memory service not initialised')
  return singleton
}
