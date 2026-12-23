/**
 * Direct-chat engine (S22–S26).
 *
 * Owns every direct room operation that touches the database or the network:
 * room CRUD, sending a message, streaming the answer, message status machine,
 * pause / resume / cancel, quote snapshots and context-meter aggregation.
 *
 * Streaming model:
 * - `send` persists the user message, an assistant placeholder and a `runs` row
 *   synchronously, then returns immediately. Generation continues in the
 *   background and reports progress through broadcasts (`chat:delta`,
 *   `chat:message`, `run:state`, `context:update`, `usage:new`).
 * - Pause/cancel abort the AbortController; the loop finalises the row with the
 *   partial content kept (paused / cancelled). Resume continues the same
 *   assistant message from its prefix without creating a new message.
 * - Streaming content is flushed to SQLite at most every 500 ms, so a crash
 *   loses at most half a second of output; on boot, interrupted runs are
 *   recovered as `paused` so they can be resumed (S24).
 */
import type { MarlDatabase } from './db'
import { createRepositories, type Repositories } from './db/repositories'
import { newId } from './db/helpers'
import type { Attachment, Member, Message, Model, Room, Run } from '@shared/types'
import { IPC_CHANNELS } from '@shared/ipc'
import { isModelCapability, type ModelCapability } from '@shared/providers'
import {
  DEFAULT_CONVERSATION_SETTINGS,
  MESSAGE_ARTIFACT_MAX,
  type ConversationSettings,
  type MessageArtifact,
} from '@shared/conversation'
import {
  buildExcerpt,
  CHAT_ROOM_NAME_MAX,
  CHAT_USER_CONTENT_MAX,
  CONTEXT_CATEGORY_KEYS,
  normalizeBreakdown,
  truncateChars,
  type ChatDeltaEvent,
  type ChatMessageEvent,
  type ChatMessageRemovedEvent,
  type ChatMessageView,
  type ChatSendInput,
  type ChatSendResult,
  type ContextCategory,
  type ContextCategoryKey,
  type ContextTotals,
  type ContextUsage,
  normalizeThinkingEffort,
  type ThinkingEffort,
  type DirectRoomView,
  type PromptAttachment,
  type ReplySnapshot,
  type RunStateEvent,
  type RunStateView,
} from '@shared/chat'
import { computeCostUsd, roundUsd } from '@shared/usage'
import { REPLY_CONTENT_MAX } from '@shared/chat'
import type { FinishReason } from '../adapters/types'
import type { ChatWithModelRequest } from './llm'
import { estimateTokens } from '../adapters/estimate'
import { LlmError } from '../adapters/errors'
import { broadcastToAll } from '../main/window'
import { sendSystemNotice } from '../main/systemNotifications'
import { logger } from '../main/logger'
import type { LlmService } from './llm'
import type { UsageEmitter, UsageService } from './usage'
import { createUsageService } from './usage'
import type { DashboardService } from './dashboard'
import { AppError } from './errors'
import { buildDirectContext, type PromptHistoryMessage } from './context'
import { listEnabledModels, planModelAttempts, shouldEscalateAnswer } from './modelRouter'
import { buildSystemPrompt, currentPromptLocale } from './prompt'
import { getSkillServiceOrNull, type SkillService } from './skills'
import { USE_SKILL_TOOL, type SkillStreamState } from './skillRuntime'
import { stripSkillMarkers } from '@shared/skills'
import { stripProactiveMarkers } from '@shared/proactive'
import { isExplicitRemember, rememberedInstruction } from '@shared/memory'
import { buildRememberDirective } from './prompt'
import { createMemoryService, type MemoryService } from './memory'
import {
  buildAgentRuntimePrompt,
  buildAgentTools,
  defaultWorkspaceDirFor,
  detectMessageIntent,
  streamWithAgent,
  stripWorkspacePaths,
  type AgentToolContext,
} from './agentRuntime'
import { APP_PATHS } from '../main/paths'
import {
  createAttachmentService,
  estimatePromptAttachment,
  type AttachmentService,
} from './attachment'

export const STREAM_PERSIST_INTERVAL_MS = 500

export interface ChatServiceOptions {
  db: MarlDatabase
  llm: LlmService
  /** Broadcast sink; defaults to every BrowserWindow. */
  emit?: UsageEmitter
  /** Injectable for tests; defaults to a usage service sharing `emit`. */
  usage?: UsageService
  /** Usage-limit engine (S51); when absent the chat is unlimited. */
  limits?: DashboardService
  /** Attachment storage; defaults to the app data directory (S27+). */
  attachments?: AttachmentService
  /** Skip interrupted-run recovery (tests only). */
  skipRecovery?: boolean
  /** Skill registry (S59); optional so unit tests stay isolated. */
  skills?: SkillService | null
  /** Employee memories for member DMs; defaults to a service sharing `llm`. */
  memory?: MemoryService
}

export interface ChatService {
  listDirectRooms(): DirectRoomView[]
  createDirectRoom(input: unknown): DirectRoomView
  /** Find or create the private chat room for one member. */
  ensureMemberRoom(memberId: unknown): DirectRoomView
  renameRoom(id: unknown, name: unknown): DirectRoomView
  removeRoom(id: unknown): void
  listMessages(roomId: unknown): ChatMessageView[]
  send(input: unknown): ChatSendResult
  /** Attachment service shared with the chat engine (S27+). */
  attachments(): AttachmentService
  deleteMessage(messageId: unknown): void
  pause(roomId: unknown): Promise<RunStateView | null>
  resume(roomId: unknown): RunStateView | null
  cancel(roomId: unknown): Promise<RunStateView | null>
  getContext(roomId: unknown): ContextUsage
  /** Test helper: resolves when the run's execution loop has finished. */
  awaitRun(runId: string): Promise<void>
}

interface ActiveRun {
  runId: string
  roomId: string
  controller: AbortController
  abortKind: 'pause' | 'cancel' | 'limit' | null
  settled: Promise<void>
}

interface DirectCursor {
  assistantMessageId?: string
  userMessageId?: string
  deepThink?: boolean
  thinkingEffort?: ThinkingEffort
}

const MIN_OVERLAP = 8
const PROBE_LENGTH = 64

/**
 * Strips a repeated prefix when a resumed answer echoes the end of the
 * existing partial content. It buffers the first PROBE_LENGTH chars to pick
 * the longest suffix overlap (≥ MIN_OVERLAP so a legitimate one-character
 * continuation is never eaten), then passes everything through untouched.
 */
export class ResumeOverlapFilter {
  private buffer = ''
  private done = false

  constructor(private readonly previous: string) {}

  push(text: string): string {
    if (this.done) return text
    this.buffer += text
    if (this.buffer.length < PROBE_LENGTH) return ''
    return this.resolve()
  }

  flush(): string {
    if (this.done) return ''
    return this.resolve()
  }

  private resolve(): string {
    this.done = true
    const buffer = this.buffer
    this.buffer = ''
    const maxOverlap = Math.min(buffer.length, this.previous.length)
    for (let length = maxOverlap; length >= MIN_OVERLAP; length -= 1) {
      const suffix = this.previous.slice(this.previous.length - length)
      if (buffer.startsWith(suffix)) return buffer.slice(length)
    }
    return buffer
  }
}

function parseCursor(raw: string): DirectCursor {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    return {
      assistantMessageId:
        typeof parsed.assistantMessageId === 'string' ? parsed.assistantMessageId : undefined,
      userMessageId: typeof parsed.userMessageId === 'string' ? parsed.userMessageId : undefined,
      deepThink: parsed.deepThink === true,
      thinkingEffort: normalizeThinkingEffort(parsed.thinkingEffort),
    }
  } catch {
    return {}
  }
}

function parseReplySnapshot(raw: string): ReplySnapshot | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<ReplySnapshot>
    if (!parsed || typeof parsed.messageId !== 'string') return null
    const role =
      parsed.role === 'user' ||
      parsed.role === 'assistant' ||
      parsed.role === 'system' ||
      parsed.role === 'task_card'
        ? parsed.role
        : 'user'
    return {
      messageId: parsed.messageId,
      role,
      speaker: typeof parsed.speaker === 'string' ? parsed.speaker : '',
      excerpt: typeof parsed.excerpt === 'string' ? parsed.excerpt : '',
      content: typeof parsed.content === 'string' ? parsed.content : '',
    }
  } catch {
    return null
  }
}

function parseBreakdownJson(raw: string): ContextCategory[] | null {
  if (!raw || raw === '{}') return null
  try {
    const parsed = JSON.parse(raw) as { categories?: unknown }
    if (!parsed || !Array.isArray(parsed.categories)) return null
    const map: Partial<Record<ContextCategoryKey, { tokens: number; count: number }>> = {}
    for (const item of parsed.categories) {
      if (!item || typeof item !== 'object') continue
      const record = item as { key?: unknown; tokens?: unknown; count?: unknown }
      if (
        typeof record.key !== 'string' ||
        !(CONTEXT_CATEGORY_KEYS as readonly string[]).includes(record.key)
      ) {
        continue
      }
      map[record.key as ContextCategoryKey] = {
        tokens: Number(record.tokens) || 0,
        count: Number(record.count) || 0,
      }
    }
    const list = normalizeBreakdown(map)
    return list.some((entry) => entry.tokens > 0) ? list : null
  } catch {
    return null
  }
}

function countChars(text: string): number {
  return Array.from(text).length
}

function hasControlChars(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

function readRoomName(value: unknown, fallback?: string): string {
  if ((value === undefined || value === null || value === '') && fallback !== undefined) {
    return fallback
  }
  if (typeof value !== 'string') throw new AppError('INVALID_ARGUMENT', 'name must be a string')
  const text = value.trim()
  if (!text) throw new AppError('INVALID_ARGUMENT', 'name is required')
  if (countChars(text) > CHAT_ROOM_NAME_MAX) {
    throw new AppError('INVALID_ARGUMENT', 'name is too long')
  }
  if (hasControlChars(text)) throw new AppError('INVALID_ARGUMENT', 'name has control characters')
  return text
}

function previewOf(content: string): string {
  const flat = content.replace(/\s+/g, ' ').trim()
  return truncateChars(flat, 120)
}

function capabilitiesOf(model: Model | null | undefined): ModelCapability[] {
  if (!model) return []
  try {
    const parsed = JSON.parse(model.capabilities_json) as unknown
    return Array.isArray(parsed) ? parsed.filter(isModelCapability) : []
  } catch {
    return []
  }
}

function supportsVision(model: Model | null | undefined): boolean {
  return capabilitiesOf(model).includes('image')
}

function isActiveRunStatus(status: Run['status']): boolean {
  return status === 'running' || status === 'paused' || status === 'paused_limit'
}

function classifyStartError(error: unknown): unknown {
  if (error instanceof LlmError) return new AppError('UNSUPPORTED', error.code)
  return error
}

export function createChatService(options: ChatServiceOptions): ChatService {
  const { db, llm } = options
  const repos: Repositories = createRepositories(db)
  const emit: UsageEmitter =
    options.emit ?? ((channel, payload) => broadcastToAll(channel, payload))
  const usage = options.usage ?? createUsageService(db, { emit, repos })
  const skills = options.skills ?? getSkillServiceOrNull()
  const memory: MemoryService = options.memory ?? createMemoryService({ db, llm, usage, emit })
  const limits = options.limits
  const attachments: AttachmentService =
    options.attachments ?? createAttachmentService({ db, baseDir: APP_PATHS.attachments })
  const active = new Map<string, ActiveRun>()

  const countStmt = db.prepare('SELECT COUNT(*) AS n FROM messages WHERE room_id = ?')
  const lastStmt = db.prepare(
    'SELECT content, created_at FROM messages WHERE room_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1',
  )

  if (!options.skipRecovery) recoverInterruptedRuns(db, repos)

  function recoverInterruptedRuns(handle: MarlDatabase, repositories: Repositories): number {
    const rows = handle
      .prepare("SELECT id, cursor_json FROM runs WHERE status = 'running'")
      .all() as Array<{ id: string; cursor_json: string }>
    for (const row of rows) {
      repositories.runs.update(row.id, { status: 'paused' })
      const messageId = parseCursor(row.cursor_json).assistantMessageId
      if (messageId) {
        const message = repositories.messages.get(messageId)
        if (message && message.status === 'streaming') {
          repositories.messages.update(messageId, { status: 'paused' })
        }
      }
    }
    handle.prepare("UPDATE messages SET status = 'paused' WHERE status = 'streaming'").run()
    if (rows.length > 0) logger.info('recovered interrupted runs as paused', { count: rows.length })
    return rows.length
  }

  function safeEmit(channel: string, payload: unknown): void {
    try {
      emit(channel, payload)
    } catch (error) {
      logger.warn('chat broadcast failed', { channel, error })
    }
  }

  function broadcastRoomList(): void {
    safeEmit(IPC_CHANNELS.roomsChanged, null)
  }

  function broadcastRunState(roomId: string, run: RunStateView | null): void {
    const payload: RunStateEvent = { roomId, run }
    safeEmit(IPC_CHANNELS.chatRunState, payload)
  }

  function broadcastMessage(roomId: string, message: Message): ChatMessageView {
    const view = toMessageView(message)
    const payload: ChatMessageEvent = { roomId, message: view }
    safeEmit(IPC_CHANNELS.chatMessage, payload)
    return view
  }

  function broadcastDelta(
    roomId: string,
    messageId: string,
    runId: string,
    kind: 'text' | 'thinking',
    delta: string,
  ): void {
    const payload: ChatDeltaEvent = { roomId, messageId, runId, kind, delta }
    safeEmit(IPC_CHANNELS.chatDelta, payload)
  }

  function emitContext(roomId: string): void {
    try {
      safeEmit(IPC_CHANNELS.chatContextUpdate, computeContextUsage(roomId))
    } catch (error) {
      logger.warn('context update failed', { roomId, error })
    }
  }

  function modelDisplayName(modelId: string | null): string | null {
    if (!modelId) return null
    return repos.models.get(modelId)?.display_name ?? null
  }

  function roomMember(room: Room): Member | undefined {
    return room.member_id ? repos.members.get(room.member_id) : undefined
  }

  function roomModelId(room: Room): string | null {
    const member = roomMember(room)
    return member?.model_id ?? room.model_id
  }

  function settingsOfRoom(room: Room): ConversationSettings {
    return {
      taskBrief: room.task_brief ?? DEFAULT_CONVERSATION_SETTINGS.taskBrief,
      permissionMode: room.permission_mode ?? DEFAULT_CONVERSATION_SETTINGS.permissionMode,
      workspaceDir: room.workspace_dir ?? DEFAULT_CONVERSATION_SETTINGS.workspaceDir,
      proactiveEnabled: Boolean(room.proactive_enabled),
    }
  }

  function parseArtifacts(raw: string): MessageArtifact[] {
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw) as unknown
      if (!Array.isArray(parsed)) return []
      return parsed.filter(
        (item): item is MessageArtifact =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as MessageArtifact).path === 'string' &&
          ((item as MessageArtifact).kind === 'file' ||
            (item as MessageArtifact).kind === 'directory'),
      )
    } catch {
      return []
    }
  }

  function skillCatalog(memberId: string): Array<{ name: string; description: string }> {
    return (
      skills?.listForMember(memberId).map((skill) => ({
        name: skill.name,
        description: skill.description,
      })) ?? []
    )
  }

  function toMessageView(message: Message): ChatMessageView {
    const reply = parseReplySnapshot(message.reply_snapshot)
    const replyExists = reply ? Boolean(repos.messages.get(reply.messageId)) : false
    return {
      id: message.id,
      roomId: message.room_id,
      memberId: message.member_id,
      role: message.role,
      content: message.content,
      thinking: message.thinking,
      status: message.status,
      modelId: message.model_id,
      modelName: modelDisplayName(message.model_id),
      errorCode: message.error_code,
      tokensIn: message.tokens_in,
      tokensOut: message.tokens_out,
      ttftMs: message.ttft_ms,
      latencyMs: message.latency_ms,
      costUsd: message.cost_usd,
      runId: message.run_id,
      createdAt: message.created_at,
      replyTo: message.reply_to,
      reply,
      replyExists,
      attachments: repos.attachments
        .listByMessage(message.id)
        .map((row) => attachments.toView(row)),
      isOneAnswer: message.is_one_answer === 1,
      isProactive: message.is_proactive === 1,
      artifacts: parseArtifacts(message.artifacts_json),
    }
  }

  function toRunView(run: Run): RunStateView {
    const cursor = parseCursor(run.cursor_json)
    return {
      id: run.id,
      roomId: run.room_id,
      kind: run.kind,
      status: run.status,
      updatedAt: run.updated_at,
      messageId: cursor.assistantMessageId ?? null,
    }
  }

  function activeRunView(run: Run | undefined): RunStateView | null {
    if (!run || !isActiveRunStatus(run.status)) return null
    return toRunView(run)
  }

  function requireRoom(roomId: unknown): Room {
    if (typeof roomId !== 'string' || !roomId) {
      throw new AppError('INVALID_ARGUMENT', 'roomId is required')
    }
    const room = repos.rooms.get(roomId)
    if (!room) throw new AppError('NOT_FOUND', 'room not found')
    return room
  }

  function requireDirectRoom(roomId: unknown): Room {
    const room = requireRoom(roomId)
    if (room.type !== 'direct') throw new AppError('INVALID_ARGUMENT', 'room is not a direct chat')
    return room
  }

  function assertModelReady(room: Room): Model {
    const modelId = roomModelId(room)
    if (!modelId) throw new AppError('UNSUPPORTED', 'no_model')
    const model = repos.models.get(modelId)
    if (!model) throw new AppError('NOT_FOUND', 'model not found')
    if (model.enabled !== 1) throw new AppError('UNSUPPORTED', 'model_disabled')
    const provider = repos.providers.get(model.provider_id)
    if (!provider) throw new AppError('NOT_FOUND', 'provider not found')
    if (provider.enabled !== 1) throw new AppError('UNSUPPORTED', 'provider_disabled')
    try {
      llm.resolveModelEndpoint(model.id)
    } catch (error) {
      throw classifyStartError(error)
    }
    return model
  }

  function buildDirectRoomView(room: Room): DirectRoomView {
    const modelId = roomModelId(room)
    const model = modelId ? repos.models.get(modelId) : undefined
    const provider = model ? repos.providers.get(model.provider_id) : undefined
    const count = (countStmt.get(room.id) as { n: number } | undefined)?.n ?? 0
    const last = lastStmt.get(room.id) as { content: string; created_at: string } | undefined
    const activeRun = activeRunView(repos.runs.activeByRoom(room.id))
    const member = roomMember(room)
    return {
      id: room.id,
      name: room.name,
      memberId: room.member_id,
      memberName: member?.name ?? null,
      settings: settingsOfRoom(room),
      modelId: modelId,
      modelName: model?.display_name ?? null,
      modelCapabilities: capabilitiesOf(model),
      providerName: provider?.name ?? null,
      createdAt: room.created_at,
      updatedAt: last?.created_at ?? room.created_at,
      messageCount: count,
      lastPreview: last ? previewOf(last.content) : '',
      lastMessageAt: last?.created_at ?? null,
      run: activeRun,
    }
  }

  function listDirectRooms(): DirectRoomView[] {
    return repos.rooms
      .listByType('direct')
      .map(buildDirectRoomView)
      .sort((left, right) => (left.updatedAt < right.updatedAt ? 1 : -1))
  }

  function createDirectRoom(input: unknown): DirectRoomView {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new AppError('INVALID_ARGUMENT', 'input must be an object')
    }
    const raw = input as Record<string, unknown>
    if (typeof raw.modelId !== 'string' || !raw.modelId) {
      throw new AppError('INVALID_ARGUMENT', 'modelId is required')
    }
    const model = repos.models.get(raw.modelId)
    if (!model) throw new AppError('NOT_FOUND', 'model not found')
    const name = readRoomName(raw.name, readRoomName(model.display_name || model.model_key))
    const room = repos.rooms.create({
      type: 'direct',
      name,
      mode: null,
      secretary_member_id: null,
      max_rounds: 0,
      token_budget: 0,
      model_id: model.id,
    })
    broadcastRoomList()
    return buildDirectRoomView(room)
  }

  /**
   * One private chat per member (like a DM). Reuses the member's direct room
   * when it already exists and keeps its model bound to the member's model.
   */
  function ensureMemberRoom(memberId: unknown): DirectRoomView {
    if (typeof memberId !== 'string' || !memberId) {
      throw new AppError('INVALID_ARGUMENT', 'memberId is required')
    }
    const member = repos.members.get(memberId)
    if (!member) throw new AppError('NOT_FOUND', 'member not found')
    const existing = repos.rooms.findByMember(member.id)
    if (existing) {
      const synced =
        existing.model_id === member.model_id
          ? existing
          : (repos.rooms.update(existing.id, { model_id: member.model_id }) ?? existing)
      return buildDirectRoomView(synced)
    }
    const room = repos.rooms.create({
      type: 'direct',
      name: member.name || readRoomName(member.name, 'Assistant'),
      mode: null,
      secretary_member_id: null,
      max_rounds: 0,
      token_budget: 0,
      model_id: member.model_id,
      member_id: member.id,
    })
    broadcastRoomList()
    return buildDirectRoomView(room)
  }

  function renameRoom(id: unknown, name: unknown): DirectRoomView {
    const room = requireDirectRoom(id)
    const nextName = readRoomName(name)
    const updated = repos.rooms.update(room.id, { name: nextName })
    if (!updated) throw new AppError('NOT_FOUND', 'room not found')
    broadcastRoomList()
    return buildDirectRoomView(updated)
  }

  function removeRoom(id: unknown): void {
    const room = requireDirectRoom(id)
    const activeRun = repos.runs.activeByRoom(room.id)
    if (activeRun) {
      const entry = active.get(activeRun.id)
      if (entry) {
        entry.abortKind = 'cancel'
        if (!entry.controller.signal.aborted) entry.controller.abort()
      }
      repos.runs.update(activeRun.id, { status: 'cancelled' })
    }
    const shas = repos.attachments.listByRoom(room.id).map((row) => row.sha256)
    // Detach message references first so FK constraints do not block the room
    // cascade; usage history stays, only its room/message links are cleared.
    const detachAndRemove = db.transaction(() => {
      repos.usageLogs.detachByRoom(room.id)
      repos.memories.detachSourceRoom(room.id)
      if (!repos.rooms.remove(room.id)) throw new AppError('NOT_FOUND', 'room not found')
    })
    detachAndRemove()
    if (shas.length > 0) {
      void attachments.releaseIfUnreferenced(shas).catch((error: unknown) => {
        logger.warn('failed to release room attachment files', { roomId: room.id, error })
      })
    }
    broadcastRoomList()
  }

  function listMessages(roomId: unknown): ChatMessageView[] {
    const room = requireRoom(roomId)
    return repos.messages.listByRoom(room.id).map(toMessageView)
  }

  function attachmentsByMessage(roomId: string): Map<string, Attachment[]> {
    const map = new Map<string, Attachment[]>()
    for (const row of repos.attachments.listByRoom(roomId)) {
      if (!row.message_id) continue
      const list = map.get(row.message_id) ?? []
      list.push(row)
      map.set(row.message_id, list)
    }
    return map
  }

  /**
   * History for the upstream prompt. Returns synchronously when the room has
   * no attachments at all so `send` can kick off the first request in the same
   * tick (existing callers rely on that); rooms with attachments wait for
   * extraction/keyframes and build multimodal parts asynchronously.
   */
  function historyFor(
    roomId: string,
    excludeId: string | null,
    model: Model | null,
  ): PromptHistoryMessage[] | Promise<PromptHistoryMessage[]> {
    const byMessage = attachmentsByMessage(roomId)
    const hasAttachments = [...byMessage.values()].some((rows) => rows.length > 0)
    if (!hasAttachments) {
      const plain: PromptHistoryMessage[] = []
      for (const message of repos.messages.listByRoom(roomId)) {
        if (message.id === excludeId) continue
        if (message.role !== 'user' && message.role !== 'assistant') continue
        if (!message.content.trim()) continue
        if (
          message.status === 'streaming' ||
          message.status === 'error' ||
          message.status === 'timeout'
        ) {
          continue
        }
        plain.push({
          role: message.role,
          content: message.content,
          reply: parseReplySnapshot(message.reply_snapshot),
        })
      }
      return plain
    }
    return historyWithAttachments(roomId, excludeId, model, byMessage)
  }

  async function historyWithAttachments(
    roomId: string,
    excludeId: string | null,
    model: Model | null,
    byMessage: Map<string, Attachment[]>,
  ): Promise<PromptHistoryMessage[]> {
    const vision = supportsVision(model)
    const list: PromptHistoryMessage[] = []
    for (const message of repos.messages.listByRoom(roomId)) {
      if (message.id === excludeId) continue
      if (message.role !== 'user' && message.role !== 'assistant') continue
      const rows = byMessage.get(message.id) ?? []
      if (!message.content.trim() && rows.length === 0) continue
      if (
        message.status === 'streaming' ||
        message.status === 'error' ||
        message.status === 'timeout'
      ) {
        continue
      }
      let promptAttachments: PromptAttachment[] | undefined
      if (rows.length > 0) {
        await attachments.waitForProcessing(rows.map((row) => row.id))
        const fresh = rows.map((row) => repos.attachments.get(row.id) ?? row)
        promptAttachments = await attachments.buildPromptAttachments(fresh, { vision })
      }
      list.push({
        role: message.role,
        content: message.content,
        reply: parseReplySnapshot(message.reply_snapshot),
        attachments: promptAttachments,
      })
    }
    return list
  }

  function estimateContext(
    room: Room,
    model?: Model | null,
  ): { usedTokens: number; breakdown: ContextCategory[] } {
    const vision = supportsVision(model)
    const byMessage = attachmentsByMessage(room.id)
    const history: PromptHistoryMessage[] = []
    for (const message of repos.messages.listByRoom(room.id)) {
      if (message.role !== 'user' && message.role !== 'assistant') continue
      const rows = byMessage.get(message.id) ?? []
      if (!message.content.trim() && rows.length === 0) continue
      if (
        message.status === 'streaming' ||
        message.status === 'error' ||
        message.status === 'timeout'
      ) {
        continue
      }
      history.push({
        role: message.role,
        content: message.content,
        reply: parseReplySnapshot(message.reply_snapshot),
        attachments:
          rows.length > 0 ? rows.map((row) => estimatePromptAttachment(row, vision)) : undefined,
      })
    }
    const member = roomMember(room)
    const prompt = buildSystemPrompt(member ?? null, room, {
      locale: currentPromptLocale(),
      position: member ? repos.positions.get(member.position_id) : null,
      skills: member ? skillCatalog(member.id) : null,
    })
    const built = buildDirectContext({
      system: prompt.system,
      history,
      ctxWindow: 0,
      memory: { tokens: prompt.memoryTokens, count: prompt.memoryCount },
    })
    return { usedTokens: built.estimatedInputTokens, breakdown: built.breakdown }
  }

  function computeContextUsage(roomId: string): ContextUsage {
    const room = requireRoom(roomId)
    const modelId = roomModelId(room)
    const model = modelId ? repos.models.get(modelId) : undefined
    const ctxWindow = model?.ctx_window ?? 0
    const latest = repos.usageLogs.latestByRoom(room.id)
    const aggregate = repos.usageLogs.aggregateByRoom(room.id)
    const totals: ContextTotals = {
      tokensIn: aggregate.tokensIn,
      tokensOut: aggregate.tokensOut,
      requests: aggregate.requests,
      costUsd: roundUsd(aggregate.costUsd),
      avgTtftMs: Math.round(aggregate.avgTtftMs),
    }

    let usedTokens = 0
    let estimated = true
    let breakdown: ContextCategory[]
    let updatedAt: string | null = null

    if (latest) {
      usedTokens = latest.tokens_in
      estimated = false
      updatedAt = latest.ts
      breakdown = parseBreakdownJson(latest.context_json) ?? estimateContext(room, model).breakdown
    } else {
      const estimate = estimateContext(room, model)
      usedTokens = estimate.usedTokens
      breakdown = estimate.breakdown
    }

    const percent = ctxWindow > 0 ? Math.round((usedTokens / ctxWindow) * 1000) / 10 : 0
    const remainingTokens = ctxWindow > 0 ? Math.max(0, ctxWindow - usedTokens) : null

    return {
      roomId: room.id,
      roomType: room.type,
      modelId: model?.id ?? null,
      modelName: model?.display_name ?? null,
      ctxWindow,
      usedTokens,
      remainingTokens,
      percent,
      estimated,
      breakdown,
      totals,
      updatedAt,
    }
  }

  function buildReplySnapshot(original: Message): ReplySnapshot {
    const speaker =
      original.role === 'assistant' && original.model_id
        ? (modelDisplayName(original.model_id) ?? 'Assistant')
        : ''
    const attachedNames = repos.attachments
      .listByMessage(original.id)
      .map((row) => `[${row.file_name}]`)
      .join(' ')
    const text = original.content.trim()
      ? original.content
      : original.thinking.trim()
        ? original.thinking
        : attachedNames
    return {
      messageId: original.id,
      role: original.role,
      speaker,
      excerpt: buildExcerpt(text),
      content: truncateChars(text, REPLY_CONTENT_MAX),
    }
  }

  function readSendInput(input: unknown): ChatSendInput & { attachmentIds: string[] } {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new AppError('INVALID_ARGUMENT', 'input must be an object')
    }
    const raw = input as Record<string, unknown>
    if (typeof raw.roomId !== 'string' || !raw.roomId) {
      throw new AppError('INVALID_ARGUMENT', 'roomId is required')
    }
    if (typeof raw.content !== 'string') {
      throw new AppError('INVALID_ARGUMENT', 'content must be a string')
    }
    const content = raw.content.trim()
    const attachmentIds: string[] = []
    if (raw.attachmentIds !== undefined && raw.attachmentIds !== null) {
      if (!Array.isArray(raw.attachmentIds)) {
        throw new AppError('INVALID_ARGUMENT', 'attachmentIds must be an array')
      }
      for (const id of raw.attachmentIds) {
        if (typeof id !== 'string' || !id) {
          throw new AppError('INVALID_ARGUMENT', 'attachmentId must be a string')
        }
        if (!attachmentIds.includes(id)) attachmentIds.push(id)
      }
      if (attachmentIds.length > 100) {
        throw new AppError('INVALID_ARGUMENT', 'too many attachments')
      }
    }
    if (!content && attachmentIds.length === 0) {
      throw new AppError('INVALID_ARGUMENT', 'content is required')
    }
    if (countChars(content) > CHAT_USER_CONTENT_MAX) {
      throw new AppError('INVALID_ARGUMENT', 'content is too long')
    }
    let replyTo: string | null = null
    if (raw.replyTo !== undefined && raw.replyTo !== null && raw.replyTo !== '') {
      if (typeof raw.replyTo !== 'string') {
        throw new AppError('INVALID_ARGUMENT', 'replyTo must be a string')
      }
      replyTo = raw.replyTo
    }
    return {
      roomId: raw.roomId,
      content,
      replyTo,
      attachmentIds,
      deepThink: raw.deepThink === true,
      thinkingEffort: normalizeThinkingEffort(raw.thinkingEffort),
    }
  }

  /** S51: reserve before creating any rows, so a blocked send leaves no trace. */
  function assertLimitAllowed(
    roomId: string,
    reservationId: string,
    content: string,
    model: Model,
  ): void {
    if (!limits) return
    const result = limits.checkLimit({
      roomId,
      reservationId,
      estimatedTokens: estimateTokens(content),
      maxTokens: Math.min(4096, Math.floor(model.ctx_window / 4)),
    })
    if (result.kind === 'confirm') throw new AppError('LIMIT_CONFIRM', 'limit confirm required')
    if (result.kind === 'block') throw new AppError('LIMIT_BLOCK', 'limit reached')
  }

  function send(input: unknown): ChatSendResult {
    const parsed = readSendInput(input)
    const room = requireDirectRoom(parsed.roomId)
    const model = assertModelReady(room)
    const member = roomMember(room)

    if (repos.runs.activeByRoom(room.id)) {
      throw new AppError('CONFLICT', 'run_in_progress')
    }

    let replyTo: string | null = null
    let replySnapshot: ReplySnapshot | null = null
    if (parsed.replyTo) {
      const original = repos.messages.get(parsed.replyTo)
      if (!original || original.room_id !== room.id) {
        throw new AppError('NOT_FOUND', 'quoted message not found')
      }
      if (original.role !== 'user' && original.role !== 'assistant') {
        throw new AppError('INVALID_ARGUMENT', 'message cannot be quoted')
      }
      if (original.status === 'streaming') {
        throw new AppError('CONFLICT', 'message_streaming')
      }
      if (
        !original.content.trim() &&
        !original.thinking.trim() &&
        repos.attachments.listByMessage(original.id).length === 0
      ) {
        throw new AppError('INVALID_ARGUMENT', 'message cannot be quoted')
      }
      replyTo = original.id
      replySnapshot = buildReplySnapshot(original)
    }

    const draftRows: Attachment[] = []
    for (const attachmentId of parsed.attachmentIds) {
      const row = repos.attachments.get(attachmentId)
      if (!row) throw new AppError('NOT_FOUND', 'attachment not found')
      if (row.room_id !== room.id) {
        throw new AppError('INVALID_ARGUMENT', 'attachment belongs to another room')
      }
      if (row.message_id !== null) {
        throw new AppError('CONFLICT', 'attachment_attached')
      }
      draftRows.push(row)
    }

    const runId = newId()
    assertLimitAllowed(room.id, runId, parsed.content, model)
    const userMessageId = newId()
    const assistantMessageId = newId()

    let createdRun: Run
    let userMessage: Message
    let assistantMessage: Message
    const createAll = db.transaction(() => {
      createdRun = repos.runs.create({
        id: runId,
        room_id: room.id,
        kind: 'direct',
        status: 'running',
        cursor_json: JSON.stringify({
          assistantMessageId,
          userMessageId,
          deepThink:
            parsed.thinkingEffort === undefined
              ? parsed.deepThink === true
              : parsed.thinkingEffort > 0 || parsed.deepThink === true,
          thinkingEffort: parsed.thinkingEffort ?? 0,
        }),
      })
      userMessage = repos.messages.create({
        id: userMessageId,
        room_id: room.id,
        member_id: null,
        role: 'user',
        content: parsed.content,
        thinking: '',
        status: 'done',
        model_id: null,
        tokens_in: 0,
        tokens_out: 0,
        ttft_ms: 0,
        latency_ms: 0,
        cost_usd: 0,
        run_id: runId,
        reply_to: replyTo,
        reply_snapshot: replySnapshot ? JSON.stringify(replySnapshot) : '',
        error_code: null,
      })
      for (const row of draftRows) {
        repos.attachments.attachToMessage(row.id, userMessageId)
      }
      assistantMessage = repos.messages.create({
        id: assistantMessageId,
        room_id: room.id,
        member_id: member?.id ?? null,
        role: 'assistant',
        content: '',
        thinking: '',
        status: 'streaming',
        model_id: model.id,
        tokens_in: 0,
        tokens_out: 0,
        ttft_ms: 0,
        latency_ms: 0,
        cost_usd: 0,
        run_id: runId,
        reply_to: null,
        reply_snapshot: '',
        error_code: null,
      })
    })
    createAll()

    const userView = toMessageView(userMessage!)
    const assistantView = toMessageView(assistantMessage!)
    const runView = toRunView(createdRun!)
    safeEmit(IPC_CHANNELS.chatMessage, { roomId: room.id, message: userView })
    safeEmit(IPC_CHANNELS.chatMessage, { roomId: room.id, message: assistantView })
    broadcastRunState(room.id, runView)
    broadcastRoomList()

    if (member && isExplicitRemember(parsed.content)) {
      try {
        memory.recordExplicit(member.id, rememberedInstruction(parsed.content), userMessageId)
      } catch (error) {
        logger.warn('failed to store explicit memory', { memberId: member.id, error })
      }
    }

    launchExecution(room, createdRun!, assistantMessage!, false, model, runId)
    return { userMessage: userView, assistantMessage: assistantView, run: runView }
  }

  function resume(roomId: unknown): RunStateView | null {
    const room = requireDirectRoom(roomId)
    const run = repos.runs.activeByRoom(room.id)
    if (!run) throw new AppError('CONFLICT', 'no_paused_run')
    if (run.status === 'running' || active.has(run.id)) {
      throw new AppError('CONFLICT', 'run_in_progress')
    }
    if (run.status !== 'paused' && run.status !== 'paused_limit') {
      throw new AppError('CONFLICT', 'not_paused')
    }
    const model = assertModelReady(room)
    if (limits && limits.getLimitState().status === 'block') {
      throw new AppError('LIMIT_BLOCK', 'limit reached')
    }
    const cursor = parseCursor(run.cursor_json)
    if (!cursor.assistantMessageId) throw new AppError('NOT_FOUND', 'message not found')
    const assistant = repos.messages.get(cursor.assistantMessageId)
    if (!assistant) throw new AppError('NOT_FOUND', 'message not found')

    const updatedRun = repos.runs.update(run.id, { status: 'running' })
    if (!updatedRun) throw new AppError('NOT_FOUND', 'run not found')
    const updatedMessage =
      repos.messages.update(assistant.id, { status: 'streaming', error_code: null }) ?? assistant
    broadcastMessage(room.id, updatedMessage)
    const runView = toRunView(updatedRun)
    broadcastRunState(room.id, runView)
    broadcastRoomList()
    launchExecution(room, updatedRun, updatedMessage, true, model)
    return runView
  }

  async function pause(roomId: unknown): Promise<RunStateView | null> {
    const room = requireDirectRoom(roomId)
    const run = repos.runs.activeByRoom(room.id)
    if (!run) return null
    const entry = active.get(run.id)
    if (entry) {
      entry.abortKind = 'pause'
      if (!entry.controller.signal.aborted) entry.controller.abort()
      await entry.settled
      const latest = repos.runs.get(run.id)
      return latest ? activeRunView(latest) : null
    }
    if (run.status === 'running') {
      const updatedRun = repos.runs.update(run.id, { status: 'paused' })
      const messageId = parseCursor(run.cursor_json).assistantMessageId
      if (messageId) {
        const message = repos.messages.get(messageId)
        if (message && message.status === 'streaming') {
          const updated = repos.messages.update(messageId, { status: 'paused' })
          if (updated) broadcastMessage(room.id, updated)
        }
      }
      if (updatedRun) {
        const runView = toRunView(updatedRun)
        broadcastRunState(room.id, runView)
        broadcastRoomList()
        emitContext(room.id)
        return runView
      }
    }
    return activeRunView(run)
  }

  async function cancel(roomId: unknown): Promise<RunStateView | null> {
    const room = requireDirectRoom(roomId)
    const run = repos.runs.activeByRoom(room.id)
    if (!run) return null
    const entry = active.get(run.id)
    if (entry) {
      entry.abortKind = 'cancel'
      if (!entry.controller.signal.aborted) entry.controller.abort()
      await entry.settled
      if (limits) limits.cancelRequest(room.id, run.id)
      return null
    }
    if (isActiveRunStatus(run.status)) {
      const updatedRun = repos.runs.update(run.id, { status: 'cancelled' })
      const messageId = parseCursor(run.cursor_json).assistantMessageId
      if (messageId) {
        const message = repos.messages.get(messageId)
        if (
          message &&
          (message.status === 'streaming' ||
            message.status === 'paused' ||
            message.status === 'paused_limit')
        ) {
          const updated = repos.messages.update(messageId, {
            status: 'cancelled',
          })
          if (updated) broadcastMessage(room.id, updated)
        }
      }
      if (updatedRun) {
        broadcastRunState(room.id, null)
        broadcastRoomList()
        emitContext(room.id)
      }
    }
    return null
  }

  function deleteMessage(messageId: unknown): void {
    if (typeof messageId !== 'string' || !messageId) {
      throw new AppError('INVALID_ARGUMENT', 'messageId is required')
    }
    const message = repos.messages.get(messageId)
    if (!message) throw new AppError('NOT_FOUND', 'message not found')
    if (repos.runs.activeByRoom(message.room_id)) {
      throw new AppError('CONFLICT', 'run_in_progress')
    }
    const attachmentRows = repos.attachments.listByMessage(messageId)
    const removeTx = db.transaction(() => {
      repos.usageLogs.detachMessage(messageId)
      repos.memories.detachSourceMessage(messageId)
      db.prepare('UPDATE messages SET reply_to = NULL WHERE reply_to = ?').run(messageId)
      db.prepare('UPDATE tasks SET result_message_id = NULL WHERE result_message_id = ?').run(
        messageId,
      )
      for (const row of attachmentRows) repos.attachments.remove(row.id)
      repos.messages.remove(messageId)
    })
    removeTx()
    if (attachmentRows.length > 0) {
      void attachments
        .releaseIfUnreferenced(attachmentRows.map((row) => row.sha256))
        .catch((error: unknown) => {
          logger.warn('failed to release deleted message attachment files', { messageId, error })
        })
    }
    const payload: ChatMessageRemovedEvent = { roomId: message.room_id, messageId }
    safeEmit(IPC_CHANNELS.chatMessageRemoved, payload)
    broadcastRoomList()
    emitContext(message.room_id)
  }

  function launchExecution(
    room: Room,
    run: Run,
    assistant: Message,
    resumeMode: boolean,
    model: Model,
    reservationId?: string,
  ): void {
    const controller = new AbortController()
    let resolveSettled!: () => void
    const settled = new Promise<void>((resolve) => {
      resolveSettled = resolve
    })
    const entry: ActiveRun = {
      runId: run.id,
      roomId: room.id,
      controller,
      abortKind: null,
      settled,
    }
    active.set(run.id, entry)
    void execute(room, run, assistant, entry, resumeMode, model, reservationId)
      .catch((error: unknown) => {
        logger.error('chat execution crashed', { roomId: room.id, error })
      })
      .finally(() => {
        active.delete(run.id)
        resolveSettled()
      })
  }

  async function execute(
    room: Room,
    run: Run,
    assistantInput: Message,
    entry: ActiveRun,
    resumeMode: boolean,
    model: Model,
    reservationId?: string,
  ): Promise<void> {
    const assistant = assistantInput
    const previous = {
      tokensIn: assistant.tokens_in,
      tokensOut: assistant.tokens_out,
      ttftMs: assistant.ttft_ms,
      latencyMs: assistant.latency_ms,
      costUsd: assistant.cost_usd,
    }
    const cursor = parseCursor(run.cursor_json)
    const userMessage = cursor.userMessageId ? repos.messages.get(cursor.userMessageId) : undefined
    const hasAttachments = userMessage
      ? repos.attachments.listByMessage(userMessage.id).length > 0
      : false
    const attempts = planModelAttempts({
      boundModel: model,
      enabledModels: listEnabledModels(repos),
      content: userMessage?.content ?? '',
      hasAttachments,
      deepThink: cursor.deepThink === true,
      thinkingEffort: cursor.thinkingEffort ?? 0,
    })

    let content = assistant.content
    let thinking = assistant.thinking
    let failure: { code: string; message: string } | null = null
    let lastModel: Model = model
    let totalLatencyMs = 0
    let firstTtftMs = 0
    let abortedEarly = false
    let abortedPartial = false
    interface SegmentLog {
      model: Model
      tokensIn: number
      tokensOut: number
      ttftMs: number
      latencyMs: number
      ok: boolean
      errorCode: string | null
      breakdown: ContextCategory[]
    }
    const segmentLogs: SegmentLog[] = []
    const member = roomMember(room)
    const locale = currentPromptLocale()
    const userText = userMessage?.content ?? ''
    const defaultWorkspaceDir = defaultWorkspaceDirFor(room.name, room.id)
    // Chat-vs-work: chit-chat turns run without file tools and without any
    // deliverable-path instructions, so nothing is created or displayed.
    const messageIntent = detectMessageIntent(userText, hasAttachments)
    const selectedMemories = member ? memory.selectForPrompt(member.id, userText) : []
    if (selectedMemories.length > 0) memory.markUsed(selectedMemories.map((item) => item.id))
    const artifactList: MessageArtifact[] = parseArtifacts(assistant.artifacts_json)
    const artifactKeys = new Set(artifactList.map((item) => `${item.kind}:${item.path}`))
    const recordArtifacts = (items: MessageArtifact[]): void => {
      let changed = false
      for (const item of items) {
        const key = `${item.kind}:${item.path}`
        if (artifactKeys.has(key)) continue
        artifactKeys.add(key)
        artifactList.push(item)
        changed = true
      }
      if (!changed) return
      while (artifactList.length > MESSAGE_ARTIFACT_MAX) artifactList.shift()
      const updated = repos.messages.update(assistant.id, {
        artifacts_json: JSON.stringify(artifactList),
      })
      if (updated) broadcastMessage(room.id, updated)
    }
    const alwaysAllowRoom = (): void => {
      const fresh = repos.rooms.get(room.id)
      if (!fresh || fresh.permission_mode === 'full') return
      repos.rooms.update(room.id, { permission_mode: 'full' })
      safeEmit(IPC_CHANNELS.conversationChanged, { roomId: room.id, kind: 'direct' })
    }

    for (let attemptIndex = 0; attemptIndex < attempts.length; attemptIndex += 1) {
      const attempt = attempts[attemptIndex]!
      const attemptModel = attempt.model
      lastModel = attemptModel
      const provider = repos.providers.get(attemptModel.provider_id)
      if (attemptModel.enabled !== 1 || !provider || provider.enabled !== 1) {
        failure = {
          code: attemptModel.enabled !== 1 ? 'model_disabled' : 'provider_disabled',
          message: 'escalated model unavailable',
        }
        continue
      }
      failure = null
      const isRetry = attemptIndex > 0
      const effectiveResume = resumeMode && !isRetry
      if (isRetry) {
        content = ''
        thinking = ''
        repos.messages.update(assistant.id, {
          content: '',
          thinking: '',
          status: 'streaming',
          model_id: attemptModel.id,
          error_code: null,
        })
        const cleared = repos.messages.get(assistant.id)
        if (cleared) broadcastMessage(room.id, cleared)
      }
      const startedAt = Date.now()
      let segmentText = ''
      let segmentThinking = ''
      let firstChunkAt: number | null = null
      let segmentTtftMs = 0
      let reported: { input: number; output: number } | null = null
      let finishReason: FinishReason | null = null
      let breakdown: ContextCategory[] = []
      let estimatedInputTokens = 0
      let lastPersist = Date.now()
      let chunkCount = 0
      const skillState: SkillStreamState = {
        tokens: 0,
        loaded: [],
        sawMarker: false,
        sawProactiveMarker: false,
      }
      const overlapFilter =
        effectiveResume && assistant.content.length > 0
          ? new ResumeOverlapFilter(assistant.content)
          : null

      const appendText = (text: string): void => {
        if (!text) return
        content += text
        segmentText += text
        broadcastDelta(room.id, assistant.id, run.id, 'text', text)
      }
      let wasChat = false

      try {
        const historyOrPromise = historyFor(room.id, assistant.id, attemptModel)
        const history = Array.isArray(historyOrPromise) ? historyOrPromise : await historyOrPromise
        const rememberContent =
          member && userMessage && isExplicitRemember(userMessage.content)
            ? rememberedInstruction(userMessage.content)
            : null
        const toolCtx: AgentToolContext = {
          roomId: room.id,
          runId: run.id,
          messageId: assistant.id,
          memberId: member?.id ?? null,
          memberName: member?.name ?? modelDisplayName(attemptModel.id) ?? 'AI',
          permissionMode: room.permission_mode ?? 'auto',
          workspaceDir: room.workspace_dir ?? '',
          defaultWorkspaceDir,
          proactiveEnabled: room.proactive_enabled === 1,
          canManageMembers: false,
          // Pure greetings are chat by construction; every other message is
          // left null so the model's own declaration decides the mode.
          mode: messageIntent === 'chat' ? 'chat' : null,
          signal: entry.controller.signal,
          emit: (channel, payload) => safeEmit(channel, payload),
          recordArtifacts,
          onAlwaysAllow: alwaysAllowRoom,
        }
        const runtimeParts = [
          rememberContent ? buildRememberDirective(locale, rememberContent) : '',
          buildAgentRuntimePrompt({
            locale,
            workspaceDir: room.workspace_dir ?? '',
            defaultWorkspaceDir,
            permissionMode: room.permission_mode ?? 'auto',
            taskBrief: room.task_brief ?? '',
            canManageMembers: false,
            proactiveEnabled: room.proactive_enabled === 1,
            messageIntent,
          }),
        ].filter(Boolean)
        const prompt = buildSystemPrompt(member ?? null, room, {
          locale,
          position: member ? repos.positions.get(member.position_id) : null,
          memories: selectedMemories,
          runtime: runtimeParts.join('\n'),
          skills: member ? skillCatalog(member.id) : null,
        })
        const built = buildDirectContext({
          system: prompt.system,
          history,
          continuation: effectiveResume ? assistant.content : undefined,
          ctxWindow: attemptModel.ctx_window,
          memory: { tokens: prompt.memoryTokens, count: prompt.memoryCount },
        })
        breakdown = built.breakdown
        estimatedInputTokens = built.estimatedInputTokens

        const request: ChatWithModelRequest = {
          system: built.system,
          messages: built.messages,
          signal: entry.controller.signal,
          tools: messageIntent === 'chat' ? [] : [USE_SKILL_TOOL, ...buildAgentTools(toolCtx)],
        }
        if (attempt.thinking) {
          request.thinking = true
          if (cursor.thinkingEffort && cursor.thinkingEffort > 0) {
            request.thinkingEffort = cursor.thinkingEffort
          }
        }
        const stream = streamWithAgent({
          llm,
          modelId: attemptModel.id,
          request,
          ctx: toolCtx,
          memberId: member?.id ?? null,
          skills,
          state: skillState,
        })

        for await (const chunk of stream) {
          if (entry.controller.signal.aborted) break
          if (chunk.type === 'text') {
            if (firstChunkAt === null) {
              firstChunkAt = Date.now()
              segmentTtftMs = Math.max(0, firstChunkAt - startedAt)
            }
            if (overlapFilter) {
              const emitted = overlapFilter.push(chunk.text)
              if (emitted) appendText(emitted)
            } else {
              appendText(chunk.text)
            }
          } else if (chunk.type === 'thinking') {
            if (firstChunkAt === null) {
              firstChunkAt = Date.now()
              segmentTtftMs = Math.max(0, firstChunkAt - startedAt)
            }
            if (chunk.text) {
              thinking += chunk.text
              segmentThinking += chunk.text
              broadcastDelta(room.id, assistant.id, run.id, 'thinking', chunk.text)
            }
          } else if (chunk.type === 'usage') {
            reported = {
              input: Math.max(0, Math.round(chunk.inputTokens)),
              output: Math.max(0, Math.round(chunk.outputTokens)),
            }
          } else if (chunk.type === 'finish') {
            finishReason = chunk.reason
          }
          const now = Date.now()
          if (now - lastPersist >= STREAM_PERSIST_INTERVAL_MS) {
            lastPersist = now
            repos.messages.update(assistant.id, { content, thinking, status: 'streaming' })
          }
          if (limits && reservationId) {
            chunkCount += 1
            if (chunkCount % 64 === 0) {
              const progress = limits.checkProgress({
                roomId: room.id,
                reservationId,
                actualTokens:
                  (reported?.input ?? estimatedInputTokens) +
                  (reported?.output ?? 0) +
                  estimateTokens(segmentText + segmentThinking),
              })
              if (progress.kind === 'block') {
                entry.abortKind = 'limit'
                entry.controller.abort()
                break
              }
            }
          }
        }
        if (overlapFilter) {
          const rest = overlapFilter.flush()
          if (rest) appendText(rest)
        }
        wasChat = toolCtx.mode === 'chat'
        if (finishReason === 'content_filter') {
          failure = { code: 'content_filter', message: 'response blocked by content filter' }
        }
      } catch (error) {
        if (overlapFilter) {
          const rest = overlapFilter.flush()
          if (rest) appendText(rest)
        }
        const abortedByUser =
          entry.controller.signal.aborted || (error instanceof LlmError && error.code === 'aborted')
        if (!abortedByUser) {
          const code =
            error instanceof LlmError
              ? error.code
              : error instanceof AppError
                ? error.message
                : 'unknown'
          failure = { code, message: error instanceof Error ? error.message : String(error) }
        }
      }

      if (skillState.sawMarker) {
        content = stripSkillMarkers(content)
        segmentText = stripSkillMarkers(segmentText)
      }
      if (skillState.sawProactiveMarker) {
        content = stripProactiveMarkers(content)
        segmentText = stripProactiveMarkers(segmentText)
      }
      // Chit-chat never shows the working folder, even if the model mentions
      // it despite the prompt rule.
      if (wasChat) {
        const displayDir = room.workspace_dir?.trim() || defaultWorkspaceDir
        content = stripWorkspacePaths(content, displayDir)
        segmentText = stripWorkspacePaths(segmentText, displayDir)
      }
      if (skillState.tokens > 0) {
        breakdown = breakdown.map((category) =>
          category.key === 'skills'
            ? { ...category, tokens: skillState.tokens, count: skillState.loaded.length }
            : category,
        )
      }

      const segmentLatencyMs = Math.max(0, Date.now() - startedAt)
      totalLatencyMs += segmentLatencyMs
      if (segmentTtftMs > 0 && firstTtftMs === 0) firstTtftMs = segmentTtftMs
      const skipTokens =
        Boolean(failure) && segmentText.length === 0 && segmentThinking.length === 0
      const segmentTokensIn = reported?.input ?? (skipTokens ? 0 : estimatedInputTokens)
      const segmentTokensOut = reported?.output ?? estimateTokens(segmentText + segmentThinking)
      const aborted = entry.controller.signal.aborted || entry.abortKind !== null
      if (aborted) {
        abortedEarly = true
        abortedPartial =
          segmentLogs.length > 0 ||
          Boolean(reported) ||
          segmentText.length > 0 ||
          segmentThinking.length > 0
        segmentLogs.push({
          model: attemptModel,
          tokensIn: segmentTokensIn,
          tokensOut: segmentTokensOut,
          ttftMs: segmentTtftMs,
          latencyMs: segmentLatencyMs,
          ok: !failure,
          errorCode: failure?.code ?? null,
          breakdown,
        })
        break
      }

      segmentLogs.push({
        model: attemptModel,
        tokensIn: segmentTokensIn,
        tokensOut: segmentTokensOut,
        ttftMs: segmentTtftMs,
        latencyMs: segmentLatencyMs,
        ok: !failure,
        errorCode: failure?.code ?? null,
        breakdown,
      })

      const weak = !failure && shouldEscalateAnswer(content, finishReason)
      if (!failure && !weak) break
      if (attemptIndex >= attempts.length - 1) break
      logger.info('direct chat escalating model', {
        roomId: room.id,
        from: attemptModel.id,
        reason: failure?.code ?? 'insufficient_answer',
      })
    }

    const aborted = abortedEarly || entry.controller.signal.aborted || entry.abortKind !== null
    const abortKind = entry.abortKind
    let runStatus: Run['status']
    let messageStatus: Message['status']
    let errorCode: string | null = null
    let recordSegment = true

    if (aborted && abortKind === 'cancel') {
      runStatus = 'cancelled'
      messageStatus = 'cancelled'
      recordSegment = abortedPartial
    } else if (aborted && abortKind === 'limit') {
      runStatus = 'paused_limit'
      messageStatus = 'paused_limit'
      recordSegment = abortedPartial
    } else if (aborted && abortKind) {
      runStatus = 'paused'
      messageStatus = 'paused'
      recordSegment = abortedPartial
    } else if (aborted) {
      runStatus = 'paused'
      messageStatus = 'paused'
      recordSegment = abortedPartial
    } else if (failure) {
      runStatus = 'failed'
      messageStatus = failure.code === 'timeout' ? 'timeout' : 'error'
      errorCode = failure.code
      recordSegment = true
    } else {
      runStatus = 'done'
      messageStatus = 'done'
      recordSegment = true
    }

    let totalTokensIn = 0
    let totalTokensOut = 0
    let totalCost = 0
    for (const log of segmentLogs) {
      totalTokensIn += log.tokensIn
      totalTokensOut += log.tokensOut
      totalCost += computeCostUsd(
        log.tokensIn,
        log.tokensOut,
        log.model.price_in,
        log.model.price_out,
      )
    }

    const updatedMessage =
      repos.messages.update(assistant.id, {
        content,
        thinking,
        status: messageStatus,
        error_code: errorCode,
        model_id: lastModel.id,
        tokens_in: previous.tokensIn + totalTokensIn,
        tokens_out: previous.tokensOut + totalTokensOut,
        cost_usd: roundUsd(previous.costUsd + totalCost),
        ttft_ms: previous.ttftMs > 0 ? previous.ttftMs : firstTtftMs,
        latency_ms: previous.latencyMs + totalLatencyMs,
      }) ?? assistant

    const updatedRun = repos.runs.update(run.id, { status: runStatus }) ?? run

    if (messageStatus === 'done' && content.trim()) {
      sendSystemNotice({ kind: 'reply', title: member?.name ?? 'Marl Nest', body: content })
    }

    if (recordSegment) {
      for (const log of segmentLogs) {
        try {
          usage.record({
            roomId: room.id,
            modelId: log.model.id,
            providerId: log.model.provider_id,
            messageId: assistant.id,
            kind: 'chat',
            tokensIn: log.tokensIn,
            tokensOut: log.tokensOut,
            ttftMs: log.ttftMs,
            latencyMs: log.latencyMs,
            ok: log.ok,
            errorCode: log.errorCode,
            context: log.breakdown,
          })
        } catch (error) {
          logger.warn('failed to record chat usage', { roomId: room.id, error })
        }
      }
    }

    broadcastMessage(room.id, updatedMessage)
    broadcastRunState(
      room.id,
      runStatus === 'paused' || runStatus === 'paused_limit' ? toRunView(updatedRun) : null,
    )
    emitContext(room.id)
    broadcastRoomList()

    if (limits && reservationId) limits.settleLimit(reservationId, room.id)

    if (failure) {
      logger.warn('chat generation failed', {
        roomId: room.id,
        messageId: assistant.id,
        code: failure.code,
        message: failure.message.slice(0, 300),
      })
    }

    if (member && messageStatus === 'done' && content.trim() && userMessage && !entry.abortKind) {
      void memory.extractAfterReply({
        memberId: member.id,
        roomId: room.id,
        userMessageId: userMessage.id,
        assistantMessageId: assistant.id,
        userContent: userMessage.content,
        assistantContent: content,
      })
    }
  }

  async function awaitRun(runId: string): Promise<void> {
    const entry = active.get(runId)
    if (entry) await entry.settled
  }

  return {
    listDirectRooms,
    createDirectRoom,
    ensureMemberRoom,
    attachments: () => attachments,
    renameRoom,
    removeRoom,
    listMessages,
    send,
    deleteMessage,
    pause,
    resume,
    cancel,
    getContext: (roomId) => computeContextUsage(requireDirectRoom(roomId).id),
    awaitRun,
  }
}

let singleton: ChatService | null = null

export function initChatService(
  db: MarlDatabase,
  llm: LlmService,
  attachments?: AttachmentService,
  limits?: DashboardService,
  memory?: MemoryService,
): void {
  singleton = createChatService({ db, llm, attachments, limits, memory })
}

export function getChatService(): ChatService {
  if (!singleton) throw new Error('chat service not initialised')
  return singleton
}
