/**
 * Team rooms, free-discussion group chat and the team task board (S35–S38).
 *
 * - Rooms are `type='team'` with exactly one `secretary_member_id` drawn from
 *   their room members. Changing the secretary keeps the old one as an
 *   ordinary member.
 * - `send` runs a sequential roundtable queue: members answer in join order,
 *   each turn sees the earlier turns (and the shared history), and every
 *   member call uses its own position/member prompt and its own model. The
 *   same model bound to two members therefore produces two independent
 *   contexts.
 * - `@mention` narrows the queue to the mentioned members only.
 * - Attachments (S27–S31) are bound to the user message and delivered to each
 *   member with that member's own vision capability.
 * - Pause / resume / cancel work on the single active run per room; resume
 *   continues the interrupted member from its prefix and then the remaining
 *   members. (S45 will extend this with full orchestration checkpoints.)
 * - Context usage is reported per member plus room totals (S37).
 */
import type { MarlDatabase } from './db'
import { createRepositories, type Repositories } from './db/repositories'
import { newId, nowIso } from './db/helpers'
import type {
  Attachment,
  Member,
  Message,
  Model,
  Position,
  Room,
  Run,
  Task,
  TaskStatus,
} from '@shared/types'
import { IPC_CHANNELS } from '@shared/ipc'
import type { ModelCapability } from '@shared/providers'
import { isModelCapability } from '@shared/providers'
import {
  buildExcerpt,
  CHAT_ROOM_NAME_MAX,
  CHAT_USER_CONTENT_MAX,
  normalizeBreakdown,
  truncateChars,
  REPLY_CONTENT_MAX,
  type ChatDeltaEvent,
  type ChatMessageEvent,
  type ChatMessageView,
  type ContextCategory,
  type ContextCategoryKey,
  type ContextTotals,
  normalizeThinkingEffort,
  type ThinkingEffort,
  type PromptAttachment,
  type ReplySnapshot,
  type RunStateEvent,
  type RunStateView,
} from '@shared/chat'
import {
  type TaskCreateInput,
  type TaskView,
  type TeamContextUsage,
  type TeamMemberAssignment,
  type TeamMemberContext,
  type TeamMemberView,
  type TeamRoomCreateInput,
  type TeamRoomUpdateInput,
  type TeamRoomView,
  type TeamSendInput,
  type TeamSendResult,
} from '@shared/team'
import { POSITION_NAME_MAX, ROSTER_COLORS } from '@shared/roster'
import { isExplicitRemember, rememberedInstruction } from '@shared/memory'
import { computeCostUsd, roundUsd } from '@shared/usage'
import type { FinishReason } from '../adapters/types'
import type { ChatWithModelRequest } from './llm'
import { estimateTokens } from '../adapters/estimate'
import { LlmError } from '../adapters/errors'
import { broadcastToAll } from '../main/window'
import { sendSystemNotice, type SystemNotice } from '../main/systemNotifications'
import { logger } from '../main/logger'
import { APP_PATHS } from '../main/paths'
import type { LlmService } from './llm'
import type { UsageEmitter, UsageService } from './usage'
import { createUsageService } from './usage'
import { getSkillServiceOrNull, type SkillService } from './skills'
import { USE_SKILL_TOOL, type SkillStreamState } from './skillRuntime'
import { stripSkillMarkers } from '@shared/skills'
import { stripProactiveMarkers } from '@shared/proactive'
import {
  MESSAGE_ARTIFACT_MAX,
  parseMessageArtifacts,
  type ConversationSettings,
  type MessageArtifact,
} from '@shared/conversation'
import {
  buildAgentRuntimePrompt,
  buildAgentTools,
  defaultWorkspaceDirFor,
  detectMessageIntent,
  streamWithAgent,
  stripWorkspacePaths,
  type AgentToolContext,
} from './agentRuntime'
import type { DashboardService } from './dashboard'
import {
  createAttachmentService,
  estimatePromptAttachment,
  type AttachmentService,
} from './attachment'
import { buildDirectContext, type PromptHistoryMessage } from './context'
import { buildRememberDirective, buildSystemPrompt, currentPromptLocale } from './prompt'
import { createMemoryService, type MemoryService } from './memory'
import {
  ORCHESTRATION_CONCURRENCY,
  ORCHESTRATION_TASK_TIMEOUT_MS,
  buildDecompositionInstruction,
  buildDirectAnswerInstruction,
  buildMemberTaskInstruction,
  buildSummaryInstruction,
  degradeNotice,
  oneAnswerHeading,
  parseTaskPlan,
  type MemberResultLine,
  type TaskPlan,
} from './orchestrator'
import { ResumeOverlapFilter } from './chat'
import { AppError } from './errors'
import { readDisplayName, readPromptText, toMemberView } from './roster'
import {
  buildDiscussionRoundInstruction,
  buildFinalReportInstruction,
  buildInterjectionInstruction,
  detectAddressedMemberIds,
  detectReporterDirective,
  hasDiscussionIntent,
  hasGroupAddressIntent,
  parseDisputeMarker,
  resolveReporterId,
  resolveRunMode,
  stripDisputeMarker,
  type RoomParticipant,
} from './discussion'
import { listEnabledModels, planModelAttempts, shouldEscalateAnswer } from './modelRouter'

export const STREAM_PERSIST_INTERVAL_MS = 500
const TASK_TITLE_MAX = 120
const TASK_BRIEF_MAX = 2000
const MAX_DISCUSSION_ROUNDS = 4
const DEFAULT_DISCUSSION_ROUNDS = 2

interface TeamCursor {
  userMessageId?: string
  memberIds?: string[]
  nextIndex?: number
  assistantMessageId?: string
  /** Orchestration (S42–S45) */
  mode?: 'roundtable' | 'orchestrated'
  phase?: 'decompose' | 'dispatch' | 'aggregate'
  plan?: {
    understanding: string
    tasks: Array<{ assignee: string; title: string; brief: string }>
    answerNow: boolean
  }
  /** task id -> assistant message id, in dispatch order. */
  taskMessageIds?: Record<string, string>
  /** task id -> status while dispatching. */
  taskStatus?: Record<string, TaskStatus>
  degraded?: boolean
  summaryMessageId?: string
  /** Composer deep-thinking toggle for this run. */
  deepThink?: boolean
  /** 0 = automatic, 1–3 = low / medium / high. */
  thinkingEffort?: ThinkingEffort
  /** Roundtable discussion: multi-round debate + final report. */
  discussion?: boolean
  round?: number
  rounds?: number
  /** Whether any member declared [争议:有] in the current round (resume aid). */
  disputeSeen?: boolean
  reporterId?: string
  reporterDone?: boolean
  reportMessageId?: string
}

interface ActiveTeamRun {
  runId: string
  roomId: string
  controller: AbortController
  abortKind: 'pause' | 'cancel' | 'limit' | null
  settled: Promise<void>
  /** Per-task controllers so pause/cancel aborts every in-flight dispatch. */
  childControllers?: Set<AbortController>
}

export interface TeamServiceOptions {
  db: MarlDatabase
  llm: LlmService
  emit?: UsageEmitter
  usage?: UsageService
  /** Usage-limit engine (S51); when absent the team is unlimited. */
  limits?: DashboardService
  attachments?: AttachmentService
  memory?: MemoryService
  /** Skill registry (S59); optional so unit tests stay isolated. */
  skills?: SkillService | null
  /** OS notification sink; defaults to the allowlisted system notice sender. */
  notify?: (notice: SystemNotice) => void
}

export interface TeamService {
  listRooms(): TeamRoomView[]
  getRoom(roomId: unknown): TeamRoomView
  createRoom(input: unknown): TeamRoomView
  updateRoom(input: unknown): TeamRoomView
  removeRoom(id: unknown): void
  addMember(roomId: unknown, memberId: unknown): TeamRoomView
  removeMember(roomId: unknown, memberId: unknown): TeamRoomView
  send(input: unknown): TeamSendResult
  pause(roomId: unknown): Promise<RunStateView | null>
  resume(roomId: unknown): Promise<RunStateView | null>
  cancel(roomId: unknown): Promise<RunStateView | null>
  getContext(roomId: unknown): TeamContextUsage
  listTasks(roomId: unknown): TaskView[]
  createTask(input: unknown): TaskView
  awaitRun(runId: string): Promise<void>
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

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new AppError('INVALID_ARGUMENT', `${label} must be an object`)
  }
  return value as Record<string, unknown>
}

function readId(value: unknown, label = 'id'): string {
  if (typeof value !== 'string' || !value) {
    throw new AppError('INVALID_ARGUMENT', `${label} is required`)
  }
  return value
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

function isActiveStatus(status: Run['status']): boolean {
  return status === 'running' || status === 'paused' || status === 'paused_limit'
}

function parsePositiveInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 1
    ? Math.floor(value)
    : undefined
}

function parseCursor(raw: string): TeamCursor {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const memberIds = Array.isArray(parsed.memberIds)
      ? parsed.memberIds.filter((item): item is string => typeof item === 'string')
      : undefined
    return {
      userMessageId: typeof parsed.userMessageId === 'string' ? parsed.userMessageId : undefined,
      memberIds,
      nextIndex:
        typeof parsed.nextIndex === 'number' && Number.isFinite(parsed.nextIndex)
          ? Math.max(0, Math.floor(parsed.nextIndex))
          : undefined,
      assistantMessageId:
        typeof parsed.assistantMessageId === 'string' ? parsed.assistantMessageId : undefined,
      mode:
        parsed.mode === 'roundtable' || parsed.mode === 'orchestrated' ? parsed.mode : undefined,
      phase:
        parsed.phase === 'decompose' || parsed.phase === 'dispatch' || parsed.phase === 'aggregate'
          ? parsed.phase
          : undefined,
      plan: parsePlan(parsed.plan),
      taskMessageIds: parseStringMap(parsed.taskMessageIds),
      taskStatus: parseTaskStatusMap(parsed.taskStatus),
      degraded: parsed.degraded === true,
      summaryMessageId:
        typeof parsed.summaryMessageId === 'string' ? parsed.summaryMessageId : undefined,
      deepThink: parsed.deepThink === true,
      thinkingEffort: normalizeThinkingEffort(parsed.thinkingEffort),
      discussion: parsed.discussion === true,
      round: parsePositiveInt(parsed.round),
      rounds: parsePositiveInt(parsed.rounds),
      disputeSeen: parsed.disputeSeen === true,
      reporterId: typeof parsed.reporterId === 'string' ? parsed.reporterId : undefined,
      reporterDone: parsed.reporterDone === true,
      reportMessageId:
        typeof parsed.reportMessageId === 'string' ? parsed.reportMessageId : undefined,
    }
  } catch {
    return {}
  }
}

function parseStringMap(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const result: Record<string, string> = {}
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry === 'string') result[key] = entry
  }
  return result
}

function parseTaskStatusMap(value: unknown): Record<string, TaskStatus> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const allowed: TaskStatus[] = ['pending', 'running', 'done', 'paused', 'cancelled', 'failed']
  const result: Record<string, TaskStatus> = {}
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry === 'string' && allowed.includes(entry as TaskStatus)) {
      result[key] = entry as TaskStatus
    }
  }
  return result
}

function parsePlan(value: unknown): TeamCursor['plan'] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const raw = value as Record<string, unknown>
  if (typeof raw.understanding !== 'string' || !Array.isArray(raw.tasks)) return undefined
  const tasks: NonNullable<TeamCursor['plan']>['tasks'] = []
  for (const item of raw.tasks) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const row = item as Record<string, unknown>
    if (
      typeof row.assignee !== 'string' ||
      typeof row.title !== 'string' ||
      typeof row.brief !== 'string'
    ) {
      continue
    }
    tasks.push({ assignee: row.assignee, title: row.title, brief: row.brief })
  }
  return {
    understanding: raw.understanding,
    tasks,
    answerNow: raw.answerNow === true || raw.answer_now === true,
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
        !(
          [
            'system',
            'skills',
            'memory',
            'history',
            'attachmentText',
            'media',
            'reference',
          ] as string[]
        ).includes(record.key)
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

function aggregateToTotals(agg: {
  tokensIn: number
  tokensOut: number
  requests: number
  costUsd: number
  avgTtftMs: number
}): ContextTotals {
  return {
    tokensIn: agg.tokensIn,
    tokensOut: agg.tokensOut,
    requests: agg.requests,
    costUsd: roundUsd(agg.costUsd),
    avgTtftMs: Math.round(agg.avgTtftMs),
  }
}

export function createTeamService(options: TeamServiceOptions): TeamService {
  const { db, llm } = options
  const repos: Repositories = createRepositories(db)
  const emit: UsageEmitter =
    options.emit ?? ((channel, payload) => broadcastToAll(channel, payload))
  const usage = options.usage ?? createUsageService(db, { emit, repos })
  const skills = options.skills ?? getSkillServiceOrNull()
  const skillCatalog = (memberId: string): Array<{ name: string; description: string }> =>
    skills?.listForMember(memberId).map((skill) => ({
      name: skill.name,
      description: skill.description,
    })) ?? []
  const limits = options.limits
  const attachments: AttachmentService =
    options.attachments ?? createAttachmentService({ db, baseDir: APP_PATHS.attachments })
  const memory: MemoryService = options.memory ?? createMemoryService({ db, llm, usage, emit })
  const active = new Map<string, ActiveTeamRun>()
  const notify = options.notify ?? sendSystemNotice

  const countStmt = db.prepare('SELECT COUNT(*) AS n FROM messages WHERE room_id = ?')
  const lastStmt = db.prepare(
    'SELECT content, created_at FROM messages WHERE room_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1',
  )

  function safeEmit(channel: string, payload: unknown): void {
    try {
      emit(channel, payload)
    } catch (error) {
      logger.warn('team broadcast failed', { channel, error })
    }
  }

  function broadcastTeamChanged(): void {
    safeEmit(IPC_CHANNELS.teamChanged, null)
  }

  function broadcastRunState(roomId: string, run: RunStateView | null): void {
    const payload: RunStateEvent = { roomId, run }
    safeEmit(IPC_CHANNELS.chatRunState, payload)
  }

  function modelDisplayName(modelId: string | null): string | null {
    if (!modelId) return null
    return repos.models.get(modelId)?.display_name ?? null
  }

  function memberName(memberId: string | null): string | null {
    if (!memberId) return null
    return repos.members.get(memberId)?.name ?? null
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
      artifacts: parseMessageArtifacts(message.artifacts_json),
    }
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
    if (!run || !isActiveStatus(run.status)) return null
    return toRunView(run)
  }

  function requireRoom(roomId: unknown): Room {
    const id = readId(roomId, 'roomId')
    const room = repos.rooms.get(id)
    if (!room) throw new AppError('NOT_FOUND', 'room not found')
    return room
  }

  function requireTeamRoom(roomId: unknown): Room {
    const room = requireRoom(roomId)
    if (room.type !== 'team') throw new AppError('INVALID_ARGUMENT', 'room is not a team')
    return room
  }

  function roomMemberRows(roomId: string): Member[] {
    const rows: Member[] = []
    for (const entry of repos.rooms.listMembers(roomId)) {
      const member = repos.members.get(entry.member_id)
      if (member) rows.push(member)
    }
    return rows
  }

  function roomMemberViews(room: Room): TeamMemberView[] {
    return roomMemberRows(room.id).map((member) => ({
      ...toMemberView(repos, member),
      isSecretary: member.id === room.secretary_member_id,
    }))
  }

  function settingsOfRoom(room: Room): ConversationSettings {
    return {
      taskBrief: room.task_brief ?? '',
      permissionMode: room.permission_mode ?? 'auto',
      workspaceDir: room.workspace_dir ?? '',
      proactiveEnabled: Boolean(room.proactive_enabled),
    }
  }

  function buildRoomView(room: Room): TeamRoomView {
    const count = (countStmt.get(room.id) as { n: number } | undefined)?.n ?? 0
    const last = lastStmt.get(room.id) as { content: string; created_at: string } | undefined
    const run = activeRunView(repos.runs.activeByRoom(room.id))
    return {
      id: room.id,
      name: room.name,
      mode: room.mode ?? 'orchestrated',
      secretaryMemberId: room.secretary_member_id,
      members: roomMemberViews(room),
      settings: settingsOfRoom(room),
      messageCount: count,
      lastPreview: last ? previewOf(last.content) : '',
      lastMessageAt: last?.created_at ?? null,
      createdAt: room.created_at,
      updatedAt: last?.created_at ?? room.created_at,
      run,
    }
  }

  function listRooms(): TeamRoomView[] {
    return repos.rooms
      .listByType('team')
      .map(buildRoomView)
      .sort((left, right) => (left.updatedAt < right.updatedAt ? 1 : -1))
  }

  function getRoom(roomId: unknown): TeamRoomView {
    return buildRoomView(requireTeamRoom(roomId))
  }

  function createRoom(input: unknown): TeamRoomView {
    const raw = asRecord(input, 'room')
    const data = raw as Partial<TeamRoomCreateInput>
    const secretaryId = readId(data.secretaryMemberId, 'secretaryMemberId')
    const secretary = repos.members.get(secretaryId)
    if (!secretary) throw new AppError('NOT_FOUND', 'secretary member not found')
    if (!Array.isArray(data.members)) {
      throw new AppError('INVALID_ARGUMENT', 'members must be an array')
    }
    const seen = new Set<string>()
    const assignments: Array<{
      member: Member
      positionId?: string
      custom?: { name: string; prompt?: string }
    }> = []
    for (const item of data.members) {
      const entry = asRecord(item, 'member assignment') as Partial<TeamMemberAssignment>
      const memberId = readId(entry.memberId, 'memberId')
      if (seen.has(memberId)) throw new AppError('INVALID_ARGUMENT', 'duplicate room member')
      seen.add(memberId)
      const member = repos.members.get(memberId)
      if (!member) throw new AppError('NOT_FOUND', 'member not found')
      if (memberId === secretaryId) continue
      if (entry.customPosition !== undefined && entry.customPosition !== null) {
        const custom = asRecord(entry.customPosition, 'customPosition')
        const nameRaw = readDisplayName(custom.name, 'position name', POSITION_NAME_MAX)
        const prompt =
          custom.prompt === undefined
            ? ''
            : readPromptText(custom.prompt, 'position prompt', 20_000)
        assignments.push({ member, positionId: undefined, custom: { name: nameRaw, prompt } })
      } else {
        // A room uses the member's own position unless the caller explicitly
        // overrides it. New rooms never override: positions are edited on the
        // member page, not per group.
        const positionId =
          entry.positionId === undefined || entry.positionId === null
            ? member.position_id
            : readId(entry.positionId, 'positionId')
        if (!repos.positions.get(positionId)) {
          throw new AppError('NOT_FOUND', 'position not found')
        }
        assignments.push({ member, positionId })
      }
    }
    if (assignments.length === 0) {
      throw new AppError('INVALID_ARGUMENT', 'members_required')
    }
    const name = readRoomName(data.name, secretary.name || 'Team')

    let room: Room | undefined
    const createTx = db.transaction(() => {
      room = repos.rooms.create({
        type: 'team',
        name,
        mode: 'orchestrated',
        secretary_member_id: secretary.id,
        max_rounds: DEFAULT_DISCUSSION_ROUNDS,
        token_budget: 0,
        model_id: null,
      })
      repos.rooms.addMember(room.id, secretary.id)
      for (const assignment of assignments) {
        let positionId = assignment.positionId
        if (!positionId && assignment.custom) {
          const created = repos.positions.create({
            key: `custom-${newId()}`,
            name_i18n_key: null,
            name_raw: assignment.custom.name,
            system_prompt: assignment.custom.prompt ?? '',
            icon: 'briefcase',
            color: ROSTER_COLORS[7] ?? '#334155',
            sort: 1000,
            is_builtin: 0,
          })
          positionId = created.id
        }
        if (positionId && positionId !== assignment.member.position_id) {
          repos.members.update(assignment.member.id, { position_id: positionId })
        }
        repos.rooms.addMember(room.id, assignment.member.id)
      }
    })
    createTx()
    if (!room) throw new AppError('INTERNAL', 'room creation failed')
    broadcastTeamChanged()
    return buildRoomView(room)
  }

  function updateRoom(input: unknown): TeamRoomView {
    const raw = asRecord(input, 'room')
    const data = raw as Partial<TeamRoomUpdateInput>
    const room = requireTeamRoom(data.roomId)
    const patch: { name?: string; secretary_member_id?: string } = {}
    if (data.name !== undefined) patch.name = readRoomName(data.name)
    if (data.secretaryMemberId !== undefined) {
      const secretaryId = readId(data.secretaryMemberId, 'secretaryMemberId')
      if (!repos.members.get(secretaryId)) throw new AppError('NOT_FOUND', 'member not found')
      const inRoom = repos.rooms.listMembers(room.id).some((row) => row.member_id === secretaryId)
      if (!inRoom) throw new AppError('INVALID_ARGUMENT', 'secretary must be a room member')
      patch.secretary_member_id = secretaryId
    }
    const updated = repos.rooms.update(room.id, patch)
    if (!updated) throw new AppError('NOT_FOUND', 'room not found')
    broadcastTeamChanged()
    return buildRoomView(updated)
  }

  function removeRoom(id: unknown): void {
    const room = requireTeamRoom(id)
    // Deleting a room must always work. An active run is stopped first instead
    // of blocking the delete with `run_in_progress`; otherwise a running or
    // stale run leaves the room impossible to remove.
    const activeRun = repos.runs.activeByRoom(room.id)
    if (activeRun) {
      const entry = active.get(activeRun.id)
      if (entry) {
        entry.abortKind = 'cancel'
        if (!entry.controller.signal.aborted) entry.controller.abort()
      }
      repos.runs.update(activeRun.id, { status: 'cancelled' })
      const messageId = parseCursor(activeRun.cursor_json).assistantMessageId
      if (messageId) {
        const message = repos.messages.get(messageId)
        if (
          message &&
          (message.status === 'streaming' ||
            message.status === 'paused' ||
            message.status === 'paused_limit')
        ) {
          repos.messages.update(messageId, { status: 'cancelled' })
        }
      }
    }
    const shas = repos.attachments.listByRoom(room.id).map((row) => row.sha256)
    // SQLite foreign keys block the cascade when usage logs or memories still
    // point at messages of this room. Detach those references atomically with
    // the delete (usage stats are intentionally kept, with room_id set NULL).
    const detachAndRemove = db.transaction(() => {
      repos.usageLogs.detachByRoom(room.id)
      repos.memories.detachSourceRoom(room.id)
      if (!repos.rooms.remove(room.id)) throw new AppError('NOT_FOUND', 'room not found')
    })
    detachAndRemove()
    if (shas.length > 0) {
      void attachments.releaseIfUnreferenced(shas).catch((error: unknown) => {
        logger.warn('failed to release team room attachment files', { roomId: room.id, error })
      })
    }
    broadcastRunState(room.id, null)
    broadcastTeamChanged()
  }

  function addMember(roomId: unknown, memberId: unknown): TeamRoomView {
    const room = requireTeamRoom(roomId)
    const id = readId(memberId, 'memberId')
    if (!repos.members.get(id)) throw new AppError('NOT_FOUND', 'member not found')
    const existing = repos.rooms.listMembers(room.id).some((row) => row.member_id === id)
    if (existing) throw new AppError('CONFLICT', 'member_already_in_room')
    repos.rooms.addMember(room.id, id)
    broadcastTeamChanged()
    return buildRoomView(room)
  }

  function removeMember(roomId: unknown, memberId: unknown): TeamRoomView {
    const room = requireTeamRoom(roomId)
    const id = readId(memberId, 'memberId')
    if (room.secretary_member_id === id) {
      throw new AppError('CONFLICT', 'secretary_cannot_remove')
    }
    if (repos.runs.activeByRoom(room.id)) throw new AppError('CONFLICT', 'run_in_progress')
    const removed = repos.rooms.removeMember(room.id, id)
    if (!removed) throw new AppError('NOT_FOUND', 'member not in room')
    broadcastTeamChanged()
    return buildRoomView(room)
  }

  /** Resolve a roster member by id or (partial) display name for secretary tools. */
  function resolveMemberHint(target: string): Member | undefined {
    const text = target.trim()
    if (!text) return undefined
    const all = repos.members.list()
    const exactId = all.find((item) => item.id === text)
    if (exactId) return exactId
    const exactName = all.find((item) => item.name === text)
    if (exactName) return exactName
    const lower = text.toLowerCase()
    return (
      all.find((item) => item.name.toLowerCase() === lower) ??
      all.find((item) => item.name.toLowerCase().includes(lower))
    )
  }

  /** Tool callbacks that let the room secretary add/remove members mid-run. */
  function manageMembersFor(
    room: Room,
    actingMemberId: string,
  ): {
    remove: (target: string) => string
    add: (target: string) => string
  } {
    return {
      remove: (target: string): string => {
        const member = resolveMemberHint(target)
        if (!member) return `未找到成员「${target}」，群成员管理失败。`
        if (member.id === actingMemberId) return '不能把自己移出群聊。'
        const fresh = requireTeamRoom(room.id)
        if (fresh.secretary_member_id === member.id) {
          return `${member.name} 是当前群秘书，不能被移出群聊。`
        }
        const removed = repos.rooms.removeMember(fresh.id, member.id)
        if (!removed) return `${member.name} 本来就不在本群里。`
        broadcastTeamChanged()
        emitContext(fresh.id)
        return `已将「${member.name}」移出本群。`
      },
      add: (target: string): string => {
        const member = resolveMemberHint(target)
        if (!member) return `未在成员列表中找到「${target}」，无法加入群聊。`
        const fresh = requireTeamRoom(room.id)
        const already = repos.rooms.listMembers(fresh.id).some((row) => row.member_id === member.id)
        if (already) return `「${member.name}」已经在本群里。`
        repos.rooms.addMember(fresh.id, member.id)
        broadcastTeamChanged()
        emitContext(fresh.id)
        return `已将「${member.name}」加入本群。`
      },
    }
  }

  // -------------------------------------------------------------------------
  // Task board (S38)
  // -------------------------------------------------------------------------

  function toTaskView(task: Task, number: number): TaskView {
    return {
      id: task.id,
      roomId: task.room_id,
      assigneeId: task.assignee_id,
      assigneeName: memberName(task.assignee_id) ?? '',
      title: task.title,
      brief: task.brief,
      status: task.status,
      resultMessageId: task.result_message_id,
      createdAt: task.created_at,
      doneAt: task.done_at,
      number,
    }
  }

  function listTasks(roomId: unknown): TaskView[] {
    const room = requireTeamRoom(roomId)
    return repos.tasks.listByRoom(room.id).map((task, index) => toTaskView(task, index + 1))
  }

  function createTask(input: unknown): TaskView {
    const raw = asRecord(input, 'task')
    const data = raw as Partial<TaskCreateInput>
    const room = requireTeamRoom(data.roomId)
    const assigneeId = readId(data.assigneeId, 'assigneeId')
    if (!repos.members.get(assigneeId)) throw new AppError('NOT_FOUND', 'member not found')
    const inRoom = repos.rooms.listMembers(room.id).some((row) => row.member_id === assigneeId)
    if (!inRoom) throw new AppError('INVALID_ARGUMENT', 'assignee must be a room member')
    const title = readDisplayName(data.title, 'title', TASK_TITLE_MAX)
    const brief =
      data.brief === undefined ? '' : readPromptText(data.brief, 'brief', TASK_BRIEF_MAX)
    const before = repos.tasks.listByRoom(room.id).length
    const task = repos.tasks.create({
      room_id: room.id,
      assignee_id: assigneeId,
      title,
      brief,
      status: 'pending',
    })
    safeEmit(IPC_CHANNELS.tasksChanged, { roomId: room.id })
    return toTaskView(task, before + 1)
  }

  // -------------------------------------------------------------------------
  // Prompt history & context per member
  // -------------------------------------------------------------------------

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

  async function buildHistory(
    roomId: string,
    excludeId: string | null,
    model: Model | null | undefined,
  ): Promise<PromptHistoryMessage[]> {
    const vision = supportsVision(model)
    const byMessage = attachmentsByMessage(roomId)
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

  function estimateMemberContext(
    room: Room,
    member: Member,
    position: Position | undefined,
    model: Model | undefined,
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
    const lastUser =
      [...repos.messages.listByRoom(room.id)].reverse().find((message) => message.role === 'user')
        ?.content ?? ''
    const selected = memory.selectForPrompt(member.id, lastUser)
    const prompt = buildSystemPrompt(member, room, {
      locale: currentPromptLocale(),
      position,
      memories: selected,
      skills: skillCatalog(member.id),
    })
    const built = buildDirectContext({
      system: prompt.system,
      history,
      ctxWindow: 0,
      memory: { tokens: prompt.memoryTokens, count: prompt.memoryCount },
    })
    return { usedTokens: built.estimatedInputTokens, breakdown: built.breakdown }
  }

  function computeTeamContext(roomId: string): TeamContextUsage {
    const room = requireTeamRoom(roomId)
    const members: TeamMemberContext[] = []
    for (const member of roomMemberRows(room.id)) {
      const view = toMemberView(repos, member)
      const model = repos.models.get(member.model_id)
      const ctxWindow = model?.ctx_window ?? 0
      const latest = repos.usageLogs.latestByRoomMember(room.id, member.id)
      const totals = aggregateToTotals(repos.usageLogs.aggregateByRoomMember(room.id, member.id))
      let usedTokens = 0
      let estimated = true
      let breakdown: ContextCategory[]
      if (latest) {
        usedTokens = latest.tokens_in
        estimated = false
        breakdown =
          parseBreakdownJson(latest.context_json) ??
          estimateMemberContext(room, member, repos.positions.get(member.position_id), model)
            .breakdown
      } else {
        const estimate = estimateMemberContext(
          room,
          member,
          repos.positions.get(member.position_id),
          model,
        )
        usedTokens = estimate.usedTokens
        breakdown = estimate.breakdown
      }
      const percent = ctxWindow > 0 ? Math.round((usedTokens / ctxWindow) * 1000) / 10 : 0
      members.push({
        memberId: member.id,
        name: member.name,
        color: view.color,
        positionI18nKey: view.position.nameI18nKey,
        positionRaw: view.position.nameRaw,
        isSecretary: member.id === room.secretary_member_id,
        modelId: model?.id ?? null,
        modelName: model?.display_name ?? null,
        ctxWindow,
        usedTokens,
        remainingTokens: ctxWindow > 0 ? Math.max(0, ctxWindow - usedTokens) : null,
        percent,
        estimated,
        breakdown,
        totals,
      })
    }
    const latestRoom = repos.usageLogs.latestByRoom(room.id)
    return {
      roomId: room.id,
      roomType: 'team',
      members,
      totals: aggregateToTotals(repos.usageLogs.aggregateByRoom(room.id)),
      updatedAt: latestRoom?.ts ?? null,
    }
  }

  function emitContext(roomId: string): void {
    try {
      safeEmit(IPC_CHANNELS.teamContextUpdate, computeTeamContext(roomId))
    } catch (error) {
      logger.warn('team context update failed', { roomId, error })
    }
  }

  // -------------------------------------------------------------------------
  // Sending & roundtable queue
  // -------------------------------------------------------------------------

  function participantsFor(room: Room): RoomParticipant[] {
    return roomMemberRows(room.id).map((member) => {
      const position = repos.positions.get(member.position_id)
      return {
        memberId: member.id,
        name: member.name,
        positionKey: position?.key ?? null,
        positionRaw: position?.name_raw ?? null,
        positionI18nKey: position?.name_i18n_key ?? null,
      }
    })
  }

  function recentUserContents(room: Room, limit = 6): string[] {
    return repos.messages
      .listByRoom(room.id)
      .filter((message) => message.role === 'user')
      .slice(-limit)
      .reverse()
      .map((message) => message.content)
  }

  function discussionRoundsFor(room: Room): number {
    const configured = Number.isFinite(room.max_rounds) ? Math.floor(room.max_rounds) : 0
    if (configured <= 0) return DEFAULT_DISCUSSION_ROUNDS
    return Math.min(MAX_DISCUSSION_ROUNDS, Math.max(1, configured))
  }

  function resolveTargets(
    room: Room,
    content: string,
    explicitMentions: unknown,
  ): { members: Member[]; mentionIds: string[]; addressed: boolean; explicit: boolean } {
    const all = roomMemberRows(room.id)
    if (all.length === 0) throw new AppError('INVALID_ARGUMENT', 'no_members')
    const mentioned = new Set<string>()
    if (explicitMentions !== undefined && explicitMentions !== null) {
      if (!Array.isArray(explicitMentions)) {
        throw new AppError('INVALID_ARGUMENT', 'mentions must be an array')
      }
      for (const id of explicitMentions) {
        if (typeof id !== 'string')
          throw new AppError('INVALID_ARGUMENT', 'mention must be a string')
        if (all.some((member) => member.id === id)) mentioned.add(id)
      }
    }
    const byLength = [...all].sort((left, right) => right.name.length - left.name.length)
    for (const member of byLength) {
      if (member.name && content.includes(`@${member.name}`)) mentioned.add(member.id)
    }
    if (mentioned.size === 0) {
      const participants = participantsFor(room)
      // Naming the reporter ("最后由测试小周汇报") is a directive for the whole
      // room, not a one-on-one address to that member.
      if (detectReporterDirective(participants, content) === null) {
        // No `@`: still honor a direct name / position address ("秘书，你在吗").
        const addressedIds = new Set(detectAddressedMemberIds(participants, content))
        if (addressedIds.size > 0) {
          const targets = all.filter((member) => addressedIds.has(member.id))
          return {
            members: targets,
            mentionIds: targets.map((member) => member.id),
            addressed: true,
            explicit: false,
          }
        }
      }
      return { members: all, mentionIds: [], addressed: false, explicit: false }
    }
    const targets = all.filter((member) => mentioned.has(member.id))
    return {
      members: targets,
      mentionIds: targets.map((member) => member.id),
      addressed: true,
      explicit: true,
    }
  }

  function buildReplySnapshot(original: Message): ReplySnapshot {
    const speaker =
      original.member_id !== null
        ? (memberName(original.member_id) ?? 'Member')
        : original.role === 'assistant' && original.model_id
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

  function readSendInput(input: unknown): TeamSendInput & { attachmentIds: string[] } {
    const raw = asRecord(input, 'input')
    const roomId = readId(raw.roomId, 'roomId')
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
    const mentions = Array.isArray(raw.mentions)
      ? raw.mentions.filter((item): item is string => typeof item === 'string')
      : undefined
    // Explicit mode is kept only for API compatibility; the UI no longer
    // exposes a mode switch and normal messages are classified in `send`.
    const mode: 'roundtable' | 'orchestrated' | undefined =
      raw.mode === 'orchestrated' || raw.mode === 'roundtable' ? raw.mode : undefined
    const deepThink = raw.deepThink === true
    const thinkingEffort = normalizeThinkingEffort(raw.thinkingEffort)
    return {
      roomId,
      content,
      replyTo,
      attachmentIds,
      mentions,
      mode,
      deepThink: deepThink || thinkingEffort > 0,
      thinkingEffort,
    }
  }

  /** S51: reserve once per run before any rows are written. */
  function assertLimitAllowed(
    roomId: string,
    reservationId: string,
    content: string,
    targetCount: number,
    orchestrated: boolean,
  ): void {
    if (!limits) return
    const result = limits.checkLimit({
      roomId,
      reservationId,
      estimatedTokens: estimateTokens(content),
      maxTokens: Math.min(4096, 512 * Math.max(1, targetCount)) * (orchestrated ? 2 : 1),
    })
    if (result.kind === 'confirm') throw new AppError('LIMIT_CONFIRM', 'limit confirm required')
    if (result.kind === 'block') throw new AppError('LIMIT_BLOCK', 'limit reached')
  }

  /** S51: abort the whole run when a streaming turn crosses the hard stop. */
  function checkStreamLimit(roomId: string, entry: ActiveTeamRun, actualTokens: number): boolean {
    if (!limits) return false
    const result = limits.checkProgress({
      roomId,
      reservationId: entry.runId,
      actualTokens,
    })
    if (result.kind !== 'block') return false
    entry.abortKind = 'limit'
    if (!entry.controller.signal.aborted) entry.controller.abort()
    return true
  }

  function send(input: unknown): TeamSendResult {
    const parsed = readSendInput(input)
    const room = requireTeamRoom(parsed.roomId)
    if (repos.runs.activeByRoom(room.id)) {
      throw new AppError('CONFLICT', 'run_in_progress')
    }
    const resolved = resolveTargets(room, parsed.content, parsed.mentions)
    let targets = resolved.members
    let addressed = resolved.addressed
    let mentionIds = resolved.mentionIds
    const discussionIntent = hasDiscussionIntent(parsed.content)
    // "你们在吗" / "大家都在吗" speak to the whole room: every member must
    // answer visibly. Never route these to the secretary-only decomposition
    // path, which would let one member reply on behalf of everyone.
    const groupAddress = hasGroupAddressIntent(parsed.content)
    const groupOnly = groupAddress && !discussionIntent
    const hasSecretary = Boolean(
      room.secretary_member_id &&
      repos.members.get(room.secretary_member_id) &&
      repos.rooms.listMembers(room.id).some((row) => row.member_id === room.secretary_member_id),
    )
    const mode =
      parsed.mode ??
      resolveRunMode({
        explicitMentions: resolved.explicit,
        addressed: resolved.addressed,
        discussion: discussionIntent || groupAddress,
        hasSecretary,
      })
    // "大家讨论一下，前端小陈你先说" mentions names but still asks the whole
    // room: unless the user explicitly @-ed members, discussion intent makes
    // every member participate.
    if (
      mode === 'roundtable' &&
      !resolved.explicit &&
      addressed &&
      (discussionIntent || groupAddress)
    ) {
      targets = roomMemberRows(room.id)
      addressed = false
      mentionIds = []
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
    const userMessageId = newId()
    const orchestrated = mode === 'orchestrated'
    if (orchestrated) {
      const secretary = room.secretary_member_id
        ? repos.members.get(room.secretary_member_id)
        : undefined
      if (!secretary) throw new AppError('INVALID_ARGUMENT', 'secretary_required')
      const inRoom = repos.rooms.listMembers(room.id).some((row) => row.member_id === secretary.id)
      if (!inRoom) throw new AppError('INVALID_ARGUMENT', 'secretary must be a room member')
    }
    const memberIds = targets.map((member) => member.id)
    const rounds = discussionRoundsFor(room)
    // Full-group debate runs rounds until the members converge (capped by the
    // room's max rounds) and closes with the reporter's summary; an addressed
    // subset answers once without a summary.
    const discussion =
      !orchestrated && !addressed && targets.length >= 2 && rounds >= 2 && !groupOnly
    const reporterId =
      orchestrated || discussion
        ? (resolveReporterId(
            participantsFor(room),
            parsed.content,
            recentUserContents(room),
            room.secretary_member_id,
          ) ?? (orchestrated ? (room.secretary_member_id ?? undefined) : targets[0]?.id))
        : undefined
    assertLimitAllowed(room.id, runId, parsed.content, memberIds.length, orchestrated)
    const cursor: TeamCursor = orchestrated
      ? {
          userMessageId,
          memberIds,
          nextIndex: 0,
          mode: 'orchestrated',
          phase: 'decompose',
          deepThink: parsed.deepThink === true,
          thinkingEffort: parsed.thinkingEffort,
          reporterId,
        }
      : discussion
        ? {
            userMessageId,
            memberIds,
            nextIndex: 0,
            mode: 'roundtable',
            discussion: true,
            round: 1,
            rounds,
            disputeSeen: false,
            reporterId,
            reporterDone: false,
            deepThink: parsed.deepThink === true,
            thinkingEffort: parsed.thinkingEffort,
          }
        : {
            userMessageId,
            memberIds,
            nextIndex: 0,
            mode: 'roundtable',
            deepThink: parsed.deepThink === true,
            thinkingEffort: parsed.thinkingEffort,
          }
    let createdRun: Run
    let userMessage: Message
    const createAll = db.transaction(() => {
      createdRun = repos.runs.create({
        id: runId,
        room_id: room.id,
        kind: orchestrated ? 'orchestrated' : 'roundtable',
        status: 'running',
        cursor_json: JSON.stringify(cursor),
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
    })
    createAll()

    const userView = toMessageView(userMessage!)
    const runView = toRunView(createdRun!)
    safeEmit(IPC_CHANNELS.chatMessage, { roomId: room.id, message: userView })
    broadcastRunState(room.id, runView)
    broadcastTeamChanged()

    if (isExplicitRemember(parsed.content)) {
      const remembered = rememberedInstruction(parsed.content)
      for (const member of targets) {
        try {
          memory.recordExplicit(member.id, remembered, userMessageId)
        } catch (error) {
          logger.warn('failed to store explicit memory', { memberId: member.id, error })
        }
      }
    }

    launchRun(room, createdRun!, 0, undefined)
    return {
      userMessage: userView,
      assistantMessages: [],
      run: runView,
      targetMemberIds: mentionIds.length > 0 ? mentionIds : memberIds,
    }
  }

  function launchRun(
    room: Room,
    run: Run,
    startIndex: number,
    resumeMessageId: string | undefined,
  ): void {
    const controller = new AbortController()
    let resolveSettled!: () => void
    const settled = new Promise<void>((resolve) => {
      resolveSettled = resolve
    })
    const entry: ActiveTeamRun = {
      runId: run.id,
      roomId: room.id,
      controller,
      abortKind: null,
      settled,
      childControllers: new Set(),
    }
    controller.signal.addEventListener('abort', () => {
      for (const child of entry.childControllers ?? []) {
        if (!child.signal.aborted) child.abort()
      }
    })
    active.set(run.id, entry)
    void executeTeamRun(room, run.id, entry, startIndex, resumeMessageId)
      .catch((error: unknown) => {
        logger.error('team execution crashed', { roomId: room.id, runId: run.id, error })
      })
      .finally(() => {
        active.delete(run.id)
        if (limits) limits.settleLimit(run.id, room.id)
        resolveSettled()
      })
  }

  async function executeTeamRun(
    room: Room,
    runId: string,
    entry: ActiveTeamRun,
    startIndex: number,
    resumeMessageId: string | undefined,
  ): Promise<void> {
    const currentRun = repos.runs.get(runId)
    if (!currentRun) return
    const cursor = parseCursor(currentRun.cursor_json)
    if (cursor.mode === 'orchestrated' || currentRun.kind === 'orchestrated') {
      await executeOrchestratedRun(room, runId, entry, cursor)
    } else {
      await runRoundtableQueue(room, runId, entry, cursor, startIndex, resumeMessageId)
    }
    notifyTeamRunFinished(room, runId, entry)
  }

  /**
   * One OS notification per finished team run, sent only after every AI in the
   * round has finished. Per-member and per-task notices are suppressed so a
   * group reply with several members or tasks never spams the notification
   * centre. Cancelled/paused runs stay silent.
   */
  function notifyTeamRunFinished(room: Room, runId: string, entry: ActiveTeamRun): void {
    if (entry.abortKind) return
    const run = repos.runs.get(runId)
    if (!run) return
    if (run.status === 'failed') {
      const zh = currentPromptLocale() === 'zh-CN'
      notify({
        kind: 'task-interrupted',
        title: zh ? '任务中断' : 'Task interrupted',
        body: room.name,
      })
      return
    }
    if (run.status !== 'done') return
    const replies = repos.messages
      .listByRoom(room.id)
      .filter(
        (row) =>
          row.run_id === runId &&
          row.role === 'assistant' &&
          row.status === 'done' &&
          row.content.trim() !== '',
      )
    if (replies.length === 0) return
    const final =
      [...replies].reverse().find((row) => row.is_one_answer === 1) ?? replies[replies.length - 1]!
    notify({ kind: 'reply', title: room.name, body: final.content })
  }

  interface MemberTurnContext {
    /** Extra L4 instruction (task brief for orchestrated dispatch). */
    runtime: string
    /** Per-task abort signal; overrides the run controller when dispatching. */
    signal: AbortSignal
    /** Report a timeout status instead of paused when the task signal aborts. */
    timeout: boolean
    /** Usage kind for this turn (chat for roundtable, secretary for aggregation). */
    usageKind?: 'chat' | 'secretary'
    /** Composer deep-thinking toggle: force thinking on the first attempt. */
    deepThink?: boolean
    /** 0 = default effort, 1 = low, 2 = medium, 3 = high. */
    thinkingEffort?: ThinkingEffort
  }

  interface AttemptUsageLog {
    model: Model
    tokensIn: number
    tokensOut: number
    ttftMs: number
    latencyMs: number
    ok: boolean
    errorCode: string | null
    breakdown: ContextCategory[]
  }

  async function runMemberTurn(
    room: Room,
    runId: string,
    assistantInput: Message,
    member: Member,
    entry: ActiveTeamRun,
    resumeMode: boolean,
    userMessage: Message | undefined,
    taskCtx?: MemberTurnContext,
  ): Promise<void> {
    const assistant = assistantInput
    const previous = {
      tokensIn: assistant.tokens_in,
      tokensOut: assistant.tokens_out,
      ttftMs: assistant.ttft_ms,
      latencyMs: assistant.latency_ms,
      costUsd: assistant.cost_usd,
    }
    const streamSignal = taskCtx?.signal ?? entry.controller.signal
    const boundModel = repos.models.get(member.model_id)

    // Agent tool context shared by every attempt of this member turn.
    const artifactList: MessageArtifact[] = parseMessageArtifacts(assistant.artifacts_json)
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
      safeEmit(IPC_CHANNELS.conversationChanged, { roomId: room.id, kind: 'team' })
    }
    const canManageMembers = room.secretary_member_id === member.id

    let content = assistant.content
    let thinking = assistant.thinking
    let failure: { code: string; message: string } | null = null
    let lastModel: Model | null = boundModel ?? null
    let totalLatencyMs = 0
    let bestTtftMs = 0
    let abortedEarly = false
    let abortedPartial = false
    const attemptLogs: AttemptUsageLog[] = []

    if (!boundModel) {
      failure = { code: 'no_model', message: 'model not found' }
    } else if (boundModel.enabled !== 1) {
      failure = { code: 'model_disabled', message: 'model is disabled' }
    } else {
      const provider = repos.providers.get(boundModel.provider_id)
      if (!provider) failure = { code: 'no_model', message: 'provider not found' }
      else if (provider.enabled !== 1)
        failure = { code: 'provider_disabled', message: 'provider is disabled' }
    }

    if (!failure && boundModel) {
      const locale = currentPromptLocale()
      const userText = userMessage?.content ?? ''
      const hasAttachments = userMessage
        ? repos.attachments.listByMessage(userMessage.id).length > 0
        : false
      const messageIntent = detectMessageIntent(userText, hasAttachments)
      const selected = memory.selectForPrompt(member.id, userText)
      const rememberContent =
        userMessage && isExplicitRemember(userMessage.content)
          ? rememberedInstruction(userMessage.content)
          : null
      const freshRoom = repos.rooms.get(room.id) ?? room
      const defaultWorkspaceDir = defaultWorkspaceDirFor(room.name, room.id)
      const runtimeParts = [
        rememberContent ? buildRememberDirective(locale, rememberContent) : '',
        taskCtx?.runtime ?? '',
        buildAgentRuntimePrompt({
          locale,
          workspaceDir: freshRoom.workspace_dir ?? '',
          defaultWorkspaceDir,
          permissionMode: freshRoom.permission_mode ?? 'auto',
          taskBrief: freshRoom.task_brief ?? '',
          canManageMembers,
          proactiveEnabled: freshRoom.proactive_enabled === 1,
          messageIntent,
        }),
      ].filter(Boolean)
      const prompt = buildSystemPrompt(member, room, {
        locale,
        position: repos.positions.get(member.position_id),
        memories: selected,
        runtime: runtimeParts.length ? runtimeParts.join('\n') : undefined,
        skills: skillCatalog(member.id),
      })
      if (selected.length > 0) memory.markUsed(selected.map((item) => item.id))

      const attempts = planModelAttempts({
        boundModel,
        enabledModels: listEnabledModels(repos),
        content: userText,
        hasAttachments,
        deepThink: taskCtx?.deepThink === true,
        thinkingEffort: taskCtx?.thinkingEffort ?? 0,
      })

      for (let attemptIndex = 0; attemptIndex < attempts.length; attemptIndex += 1) {
        const attempt = attempts[attemptIndex]!
        const attemptModel = attempt.model
        lastModel = attemptModel
        const attemptProvider = repos.providers.get(attemptModel.provider_id)
        if (attemptModel.enabled !== 1 || !attemptProvider || attemptProvider.enabled !== 1) {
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

        let segmentText = ''
        let segmentThinking = ''
        let wasChat = false
        let firstChunkAt: number | null = null
        let segmentTtftMs = 0
        let reported: { input: number; output: number } | null = null
        let attemptFinish: FinishReason | null = null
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
        const attemptStartedAt = Date.now()
        const appendText = (text: string): void => {
          if (!text) return
          content += text
          segmentText += text
          broadcastDelta(room.id, assistant.id, runId, 'text', text)
        }

        try {
          const history = await buildHistory(room.id, assistant.id, attemptModel)
          const built = buildDirectContext({
            system: prompt.system,
            history,
            continuation: effectiveResume ? assistant.content : undefined,
            ctxWindow: attemptModel.ctx_window,
            memory: { tokens: prompt.memoryTokens, count: prompt.memoryCount },
          })
          breakdown = built.breakdown
          estimatedInputTokens = built.estimatedInputTokens

          const currentRoom = repos.rooms.get(room.id) ?? freshRoom
          const toolCtx: AgentToolContext = {
            roomId: room.id,
            runId,
            messageId: assistant.id,
            memberId: member.id,
            memberName: member.name || 'AI',
            permissionMode: currentRoom.permission_mode ?? 'auto',
            workspaceDir: currentRoom.workspace_dir ?? '',
            defaultWorkspaceDir,
            proactiveEnabled: currentRoom.proactive_enabled === 1,
            canManageMembers,
            // Greetings are chat by construction; other messages wait for the
            // model's own `<marl-mode:...>` declaration.
            mode: messageIntent === 'chat' ? 'chat' : null,
            signal: streamSignal,
            emit: (channel, payload) => safeEmit(channel, payload),
            recordArtifacts,
            ...(canManageMembers ? { manageMembers: manageMembersFor(room, member.id) } : {}),
            onAlwaysAllow: alwaysAllowRoom,
          }
          const request: ChatWithModelRequest = {
            system: built.system,
            messages: built.messages,
            signal: streamSignal,
            tools: messageIntent === 'chat' ? [] : [USE_SKILL_TOOL, ...buildAgentTools(toolCtx)],
          }
          if (attempt.thinking) {
            request.thinking = true
            if (taskCtx?.thinkingEffort && taskCtx.thinkingEffort > 0) {
              request.thinkingEffort = taskCtx.thinkingEffort
            }
          }
          const stream = streamWithAgent({
            llm,
            modelId: attemptModel.id,
            request,
            ctx: toolCtx,
            memberId: member.id,
            skills,
            state: skillState,
          })

          for await (const chunk of stream) {
            if (streamSignal.aborted) break
            if (chunk.type === 'text') {
              if (firstChunkAt === null) {
                firstChunkAt = Date.now()
                segmentTtftMs = Math.max(0, firstChunkAt - attemptStartedAt)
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
                segmentTtftMs = Math.max(0, firstChunkAt - attemptStartedAt)
              }
              if (chunk.text) {
                thinking += chunk.text
                segmentThinking += chunk.text
                broadcastDelta(room.id, assistant.id, runId, 'thinking', chunk.text)
              }
            } else if (chunk.type === 'usage') {
              reported = {
                input: Math.max(0, Math.round(chunk.inputTokens)),
                output: Math.max(0, Math.round(chunk.outputTokens)),
              }
            } else if (chunk.type === 'finish') {
              attemptFinish = chunk.reason
            }
            const now = Date.now()
            if (now - lastPersist >= STREAM_PERSIST_INTERVAL_MS) {
              lastPersist = now
              repos.messages.update(assistant.id, { content, thinking, status: 'streaming' })
            }
            if (limits) {
              chunkCount += 1
              if (
                chunkCount % 64 === 0 &&
                checkStreamLimit(
                  room.id,
                  entry,
                  estimatedInputTokens +
                    (reported?.output ?? 0) +
                    estimateTokens(segmentText + segmentThinking),
                )
              ) {
                break
              }
            }
          }
          if (overlapFilter) {
            const rest = overlapFilter.flush()
            if (rest) appendText(rest)
          }
          wasChat = toolCtx.mode === 'chat'
          if (attemptFinish === 'content_filter') {
            failure = { code: 'content_filter', message: 'response blocked by content filter' }
          }
        } catch (error) {
          if (overlapFilter) {
            const rest = overlapFilter.flush()
            if (rest) appendText(rest)
          }
          const abortedByUser =
            streamSignal.aborted || (error instanceof LlmError && error.code === 'aborted')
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
          const displayDir = freshRoom.workspace_dir?.trim() || defaultWorkspaceDir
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

        const attemptLatencyMs = Math.max(0, Date.now() - attemptStartedAt)
        const skipTokens =
          Boolean(failure) && segmentText.length === 0 && segmentThinking.length === 0
        const tokensIn = reported?.input ?? (skipTokens ? 0 : estimatedInputTokens)
        const tokensOut = reported?.output ?? estimateTokens(segmentText + segmentThinking)
        totalLatencyMs += attemptLatencyMs
        if (segmentTtftMs > 0 && bestTtftMs === 0) bestTtftMs = segmentTtftMs

        const aborted = streamSignal.aborted || entry.abortKind !== null
        if (aborted) {
          abortedEarly = true
          abortedPartial =
            attemptLogs.length > 0 ||
            Boolean(reported) ||
            segmentText.length > 0 ||
            segmentThinking.length > 0
          attemptLogs.push({
            model: attemptModel,
            tokensIn,
            tokensOut,
            ttftMs: segmentTtftMs,
            latencyMs: attemptLatencyMs,
            ok: !failure,
            errorCode: failure?.code ?? null,
            breakdown,
          })
          break
        }

        attemptLogs.push({
          model: attemptModel,
          tokensIn,
          tokensOut,
          ttftMs: segmentTtftMs,
          latencyMs: attemptLatencyMs,
          ok: !failure,
          errorCode: failure?.code ?? null,
          breakdown,
        })

        const weak = !failure && shouldEscalateAnswer(content, attemptFinish)
        if (!failure && !weak) break
        if (attemptIndex >= attempts.length - 1) break
        logger.info('team turn escalating model', {
          roomId: room.id,
          memberId: member.id,
          from: attemptModel.id,
          reason: failure?.code ?? 'insufficient_answer',
        })
      }
    }

    const aborted = abortedEarly || streamSignal.aborted || entry.abortKind !== null
    const abortKind = entry.abortKind
    let messageStatus: Message['status']
    let runOverride: Run['status'] | null = null
    let errorCode: string | null = null
    let recordLogs = true

    if (taskCtx?.timeout && streamSignal.aborted && !abortKind) {
      messageStatus = 'timeout'
      errorCode = 'timeout'
      recordLogs = abortedPartial
    } else if (aborted && abortKind === 'cancel') {
      runOverride = 'cancelled'
      messageStatus = 'cancelled'
      recordLogs = abortedPartial
    } else if (aborted && abortKind === 'limit') {
      runOverride = 'paused_limit'
      messageStatus = 'paused_limit'
      recordLogs = abortedPartial
    } else if (aborted && abortKind) {
      runOverride = 'paused'
      messageStatus = 'paused'
      recordLogs = abortedPartial
    } else if (aborted) {
      runOverride = 'paused'
      messageStatus = 'paused'
      recordLogs = abortedPartial
    } else if (failure) {
      messageStatus = failure.code === 'timeout' ? 'timeout' : 'error'
      errorCode = failure.code
    } else {
      messageStatus = 'done'
    }

    let totalTokensIn = 0
    let totalTokensOut = 0
    let totalCost = 0
    for (const log of attemptLogs) {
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
        model_id: lastModel?.id ?? member.model_id,
        tokens_in: previous.tokensIn + totalTokensIn,
        tokens_out: previous.tokensOut + totalTokensOut,
        cost_usd: roundUsd(previous.costUsd + totalCost),
        ttft_ms: previous.ttftMs > 0 ? previous.ttftMs : bestTtftMs,
        latency_ms: previous.latencyMs + totalLatencyMs,
      }) ?? assistant

    if (recordLogs) {
      for (const log of attemptLogs) {
        try {
          usage.record({
            roomId: room.id,
            memberId: member.id,
            modelId: log.model.id,
            providerId: log.model.provider_id,
            messageId: assistant.id,
            kind: taskCtx?.usageKind ?? 'chat',
            tokensIn: log.tokensIn,
            tokensOut: log.tokensOut,
            ttftMs: log.ttftMs,
            latencyMs: log.latencyMs,
            ok: log.ok,
            errorCode: log.errorCode,
            context: log.breakdown,
          })
        } catch (error) {
          logger.warn('failed to record team member usage', { roomId: room.id, error })
        }
      }
    }

    broadcastMessage(room.id, updatedMessage)

    if (runOverride) {
      const updatedRun = repos.runs.update(runId, { status: runOverride })
      if (runOverride === 'paused' || runOverride === 'paused_limit') {
        broadcastRunState(room.id, updatedRun ? toRunView(updatedRun) : null)
      } else {
        broadcastRunState(room.id, null)
      }
    }

    if (failure) {
      logger.warn('team member generation failed', {
        roomId: room.id,
        messageId: assistant.id,
        memberId: member.id,
        code: failure.code,
        message: failure.message.slice(0, 300),
      })
    }

    if (messageStatus === 'done' && content.trim() && userMessage && !entry.abortKind) {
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

  // -------------------------------------------------------------------------
  // Secretary orchestration (S42–S45)
  // -------------------------------------------------------------------------

  /** Call the secretary once and collect its full text (no streaming to UI). */
  async function callSecretary(
    room: Room,
    entry: ActiveTeamRun,
    runtime: string,
    userText: string,
    modelId: string,
    thinking = false,
    thinkingEffort: ThinkingEffort = 0,
  ): Promise<{
    text: string
    usage: { in: number; out: number; ttft: number; latency: number } | null
  }> {
    const member = repos.members.get(modelId)
    const model = member ? repos.models.get(member.model_id) : undefined
    if (!member || !model || model.enabled !== 1) return { text: '', usage: null }
    const provider = repos.providers.get(model.provider_id)
    if (!provider || provider.enabled !== 1) return { text: '', usage: null }
    const locale = currentPromptLocale()
    const prompt = buildSystemPrompt(member, room, {
      locale,
      position: repos.positions.get(member.position_id),
      runtime,
      skills: skillCatalog(member.id),
    })
    const built = buildDirectContext({
      system: prompt.system,
      history: [{ role: 'user', content: userText }],
      ctxWindow: model.ctx_window,
    })
    const controller = new AbortController()
    entry.childControllers?.add(controller)
    const startedAt = Date.now()
    let chunkCount = 0
    let firstAt: number | null = null
    let text = ''
    let reported: { in: number; out: number } | null = null
    try {
      const stream = llm.chatWithModel(model.id, {
        system: built.system,
        messages: built.messages,
        signal: controller.signal,
        ...(thinking ? { thinking: true } : {}),
        ...(thinking && thinkingEffort > 0 ? { thinkingEffort } : {}),
      })
      for await (const chunk of stream) {
        if (controller.signal.aborted) break
        if (chunk.type === 'text') {
          if (firstAt === null) firstAt = Date.now()
          text += chunk.text
        } else if (chunk.type === 'usage') {
          reported = {
            in: Math.max(0, Math.round(chunk.inputTokens)),
            out: Math.max(0, Math.round(chunk.outputTokens)),
          }
        }
        if (limits) {
          chunkCount += 1
          if (
            chunkCount % 64 === 0 &&
            checkStreamLimit(
              room.id,
              entry,
              built.estimatedInputTokens + (reported?.out ?? 0) + estimateTokens(text),
            )
          ) {
            break
          }
        }
      }
    } finally {
      entry.childControllers?.delete(controller)
    }
    const latency = Math.max(0, Date.now() - startedAt)
    const ttft = firstAt === null ? 0 : Math.max(0, firstAt - startedAt)
    return {
      text,
      usage: reported
        ? { in: reported.in, out: reported.out, ttft, latency }
        : { in: built.estimatedInputTokens, out: estimateTokens(text), ttft, latency },
    }
  }

  function recordSecretaryUsage(
    room: Room,
    modelId: string,
    counts: { in: number; out: number; ttft: number; latency: number },
    ok: boolean,
  ): void {
    const member = repos.members.get(modelId)
    if (!member) return
    const model = repos.models.get(member.model_id)
    try {
      usage.record({
        roomId: room.id,
        memberId: member.id,
        modelId: model?.id ?? null,
        providerId: model?.provider_id ?? null,
        messageId: null,
        kind: 'secretary',
        tokensIn: counts.in,
        tokensOut: counts.out,
        ttftMs: counts.ttft,
        latencyMs: counts.latency,
        ok,
        errorCode: ok ? null : 'decompose_failed',
      })
    } catch (error) {
      logger.warn('failed to record secretary usage', { roomId: room.id, error })
    }
  }

  /** Create a task-card message in the room timeline. */
  function emitTaskCard(room: Room, runId: string, task: Task, number: number): void {
    const content = [
      `#${number} ${task.title}`,
      task.brief ? task.brief : '',
      `${memberName(task.assignee_id) ?? ''}`,
    ]
      .filter(Boolean)
      .join('\n')
    const card = repos.messages.create({
      room_id: room.id,
      member_id: null,
      role: 'task_card',
      content,
      thinking: '',
      status: 'done',
      model_id: null,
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
    broadcastMessage(room.id, card)
  }

  function buildGroupSummary(room: Room, limit = 12): string {
    const lines = repos.messages
      .listByRoom(room.id)
      .filter((message) => message.role === 'user' || message.role === 'assistant')
      .filter((message) => message.status === 'done' && message.content.trim())
      .slice(-limit)
      .map(
        (message) =>
          `${message.role === 'user' ? 'User' : (memberName(message.member_id) ?? 'AI')}: ${truncateChars(message.content, 300)}`,
      )
    return lines.join('\n')
  }

  function rosterFor(room: Room): Array<{ memberId: string; name: string; position: string }> {
    return roomMemberRows(room.id).map((member) => {
      const view = toMemberView(repos, member)
      return {
        memberId: member.id,
        name: member.name,
        position: view.position.nameRaw ?? view.position.nameI18nKey ?? '',
      }
    })
  }

  async function executeOrchestratedRun(
    room: Room,
    runId: string,
    entry: ActiveTeamRun,
    cursor: TeamCursor,
  ): Promise<void> {
    const secretaryId = room.secretary_member_id
    if (!secretaryId) {
      repos.runs.update(runId, { status: 'failed' })
      broadcastRunState(room.id, null)
      return
    }
    const userMessage = cursor.userMessageId ? repos.messages.get(cursor.userMessageId) : undefined
    const requirement = userMessage?.content ?? ''
    let state = cursor
    try {
      // --- S42: decompose with one retry, then degrade --------------------
      if (state.phase === 'decompose' || !state.plan) {
        let plan: TaskPlan | null = null
        for (let attempt = 0; attempt < 2 && !entry.abortKind; attempt += 1) {
          const instruction = buildDecompositionInstruction(
            currentPromptLocale(),
            rosterFor(room),
            buildGroupSummary(room),
            '',
            attempt === 1 ? 'invalid_json_or_assignee' : undefined,
          )
          const result = await callSecretary(room, entry, instruction, requirement, secretaryId)
          if (result.usage) recordSecretaryUsage(room, secretaryId, result.usage, true)
          if (entry.abortKind) return
          const parsed = parseTaskPlan(
            result.text,
            roomMemberRows(room.id).map((m) => m.id),
          )
          if (parsed.ok) {
            plan = parsed.plan
            break
          }
        }
        if (entry.abortKind) return
        if (!plan) {
          const notice = degradeNotice(currentPromptLocale())
          const degraded = repos.messages.create({
            room_id: room.id,
            member_id: null,
            role: 'system',
            content: notice,
            thinking: '',
            status: 'done',
            model_id: null,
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
          broadcastMessage(room.id, degraded)
          const allIds = roomMemberRows(room.id).map((m) => m.id)
          const degradedRounds = discussionRoundsFor(room)
          state = {
            ...state,
            degraded: true,
            mode: 'roundtable',
            memberIds: allIds,
            nextIndex: 0,
            phase: undefined,
            discussion: allIds.length >= 2 && degradedRounds >= 2,
            round: 1,
            rounds: degradedRounds,
            reporterId: state.reporterId ?? secretaryId,
            reporterDone: false,
          }
          repos.runs.update(runId, { cursor_json: JSON.stringify(state) })
          await runRoundtableQueue(room, runId, entry, state, 0, undefined)
          return
        }
        state = {
          ...state,
          phase: 'dispatch',
          plan: {
            understanding: plan.understanding,
            tasks: plan.tasks,
            answerNow: plan.answerNow,
          },
          taskMessageIds: {},
          taskStatus: {},
          degraded: false,
        }
        repos.runs.update(runId, { cursor_json: JSON.stringify(state) })
        // Persist tasks + task-card messages in one transaction.
        const createTasks = db.transaction(() => {
          for (const task of plan!.tasks) {
            const row = repos.tasks.create({
              room_id: room.id,
              assignee_id: task.assignee,
              title: task.title,
              brief: task.brief,
              status: 'pending',
            })
            emitTaskCard(
              room,
              runId,
              row,
              (state.taskStatus ? Object.keys(state.taskStatus).length : 0) + 1,
            )
            state.taskStatus = { ...state.taskStatus, [row.id]: 'pending' }
          }
        })
        createTasks()
        repos.runs.update(runId, { cursor_json: JSON.stringify(state) })
        safeEmit(IPC_CHANNELS.tasksChanged, { roomId: room.id })
      }

      // --- S43: parallel dispatch with semaphore 3 ------------------------
      if (state.phase === 'dispatch' && state.plan) {
        // Only tasks created by this run belong to this plan. The room task
        // board keeps older tasks, which must not be dispatched again.
        const tasks = repos.tasks
          .listByRoom(room.id)
          .filter((task) => Object.prototype.hasOwnProperty.call(state.taskStatus ?? {}, task.id))
        const pending = tasks.filter((task) => state.taskStatus?.[task.id] !== 'done')
        let cursorIndex = 0
        const worker = async (): Promise<void> => {
          while (cursorIndex < pending.length) {
            if (entry.abortKind) return
            const task = pending[cursorIndex]
            cursorIndex += 1
            if (!task) continue
            const member = repos.members.get(task.assignee_id)
            if (!member) {
              state.taskStatus = { ...state.taskStatus, [task.id]: 'failed' }
              repos.tasks.update(task.id, { status: 'failed' })
              continue
            }
            repos.tasks.update(task.id, { status: 'running' })
            state.taskStatus = { ...state.taskStatus, [task.id]: 'running' }
            repos.runs.update(runId, { cursor_json: JSON.stringify(state) })
            safeEmit(IPC_CHANNELS.tasksChanged, { roomId: room.id })

            const existingId = state.taskMessageIds?.[task.id]
            const existing = existingId ? repos.messages.get(existingId) : undefined
            let assistant: Message
            let resumeMode = false
            if (existing && existing.member_id === member.id) {
              resumeMode = existing.content.length > 0
              assistant =
                repos.messages.update(existing.id, { status: 'streaming', error_code: null }) ??
                existing
              broadcastMessage(room.id, assistant)
            } else {
              assistant = repos.messages.create({
                room_id: room.id,
                member_id: member.id,
                role: 'assistant',
                content: '',
                thinking: '',
                status: 'streaming',
                model_id: member.model_id,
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
              broadcastMessage(room.id, assistant)
              state.taskMessageIds = { ...state.taskMessageIds, [task.id]: assistant.id }
            }

            const taskController = new AbortController()
            entry.childControllers?.add(taskController)
            const timer = setTimeout(() => {
              if (!taskController.signal.aborted) taskController.abort()
            }, ORCHESTRATION_TASK_TIMEOUT_MS)
            try {
              const runtime = buildMemberTaskInstruction(
                currentPromptLocale(),
                requirement,
                { assignee: task.assignee_id, title: task.title, brief: task.brief },
                buildGroupSummary(room),
              )
              await runMemberTurn(room, runId, assistant, member, entry, resumeMode, userMessage, {
                runtime,
                signal: taskController.signal,
                timeout: true,
                deepThink: state.deepThink === true,
                thinkingEffort: state.thinkingEffort ?? 0,
              })
            } finally {
              clearTimeout(timer)
              entry.childControllers?.delete(taskController)
            }
            const fresh = repos.messages.get(assistant.id) ?? assistant
            const taskStatus: TaskStatus =
              fresh.status === 'done'
                ? 'done'
                : fresh.status === 'cancelled'
                  ? 'cancelled'
                  : fresh.status === 'timeout'
                    ? 'failed'
                    : fresh.status === 'paused'
                      ? 'paused'
                      : 'failed'
            state.taskStatus = { ...state.taskStatus, [task.id]: taskStatus }
            repos.tasks.update(task.id, {
              status: taskStatus,
              result_message_id: taskStatus === 'done' ? assistant.id : null,
              done_at: taskStatus === 'done' ? nowIso() : null,
            })
            repos.runs.update(runId, { cursor_json: JSON.stringify(state) })
            safeEmit(IPC_CHANNELS.tasksChanged, { roomId: room.id })
          }
        }
        await Promise.all(
          Array.from({ length: Math.min(ORCHESTRATION_CONCURRENCY, pending.length) }, () =>
            worker(),
          ),
        )
        if (entry.abortKind) return
        state = { ...state, phase: 'aggregate' }
        repos.runs.update(runId, { cursor_json: JSON.stringify(state) })
      }

      // --- S44: aggregate into one answer ---------------------------------
      if (state.phase === 'aggregate' && state.plan) {
        const tasks = repos.tasks
          .listByRoom(room.id)
          .filter((task) => Object.prototype.hasOwnProperty.call(state.taskStatus ?? {}, task.id))
        const results: MemberResultLine[] = tasks.map((task) => {
          const messageId = state.taskMessageIds?.[task.id]
          const message = messageId ? repos.messages.get(messageId) : undefined
          return {
            name: memberName(task.assignee_id) ?? '',
            title: task.title,
            done: task.status === 'done',
            content: message?.content ?? '',
          }
        })
        const instruction = state.plan.answerNow
          ? buildDirectAnswerInstruction(currentPromptLocale(), state.plan.understanding)
          : buildSummaryInstruction(currentPromptLocale(), state.plan.understanding, results)
        const inRoom = (id: string | undefined): boolean =>
          Boolean(id) && roomMemberRows(room.id).some((member) => member.id === id)
        const reporterId =
          state.reporterId && inRoom(state.reporterId) ? state.reporterId : secretaryId
        const aggregated = await callSecretary(
          room,
          entry,
          instruction,
          requirement,
          reporterId,
          state.deepThink === true,
          state.thinkingEffort ?? 0,
        )
        if (aggregated.usage) recordSecretaryUsage(room, reporterId, aggregated.usage, true)
        if (entry.abortKind) return
        const heading = oneAnswerHeading(currentPromptLocale())
        const answer = aggregated.text.trim()
        const content = state.plan.answerNow
          ? answer || heading
          : answer
            ? `${heading}\n\n${answer}`
            : heading
        const reporterMember = repos.members.get(reporterId)
        const model = reporterMember ? repos.models.get(reporterMember.model_id) : undefined
        const summary = repos.messages.create({
          room_id: room.id,
          member_id: reporterId,
          role: 'assistant',
          content,
          thinking: '',
          status: 'done',
          model_id: model?.id ?? null,
          tokens_in: aggregated.usage?.in ?? 0,
          tokens_out: aggregated.usage?.out ?? 0,
          ttft_ms: aggregated.usage?.ttft ?? 0,
          latency_ms: aggregated.usage?.latency ?? 0,
          cost_usd:
            model && aggregated.usage
              ? roundUsd(
                  computeCostUsd(
                    aggregated.usage.in,
                    aggregated.usage.out,
                    model.price_in,
                    model.price_out,
                  ),
                )
              : 0,
          run_id: runId,
          reply_to: null,
          reply_snapshot: '',
          error_code: null,
          is_one_answer: 1,
        })
        broadcastMessage(room.id, summary)
        state = { ...state, phase: undefined, summaryMessageId: summary.id }
        repos.runs.update(runId, { status: 'done', cursor_json: JSON.stringify(state) })
        broadcastRunState(room.id, null)
      }
    } catch (error) {
      logger.error('orchestrated run failed', { roomId: room.id, runId, error })
      repos.runs.update(runId, { status: 'failed' })
      broadcastRunState(room.id, null)
    } finally {
      emitContext(room.id)
      broadcastTeamChanged()
    }
  }

  /**
   * Free-discussion queue (debate mode). With `cursor.discussion` every member
   * speaks each round in join order; a turn that names another room member
   * gives that member an automatic interjection right away — no user prompt
   * needed. Each round ends with the members' declared dispute markers: once
   * nobody holds an objection (after at least two rounds) the debate stops,
   * while open disputes extend it up to MAX_DISCUSSION_ROUNDS. The designated
   * reporter (`cursor.reporterId`, user-set or the secretary by default) then
   * delivers the final summary. Narrowed runs (@mention) and single-pass rooms
   * keep the original one-turn-per-member behavior.
   */
  async function runRoundtableQueue(
    room: Room,
    runId: string,
    entry: ActiveTeamRun,
    cursor: TeamCursor,
    startIndex: number,
    resumeMessageId: string | undefined,
  ): Promise<void> {
    const memberIds = cursor.memberIds ?? []
    const userMessage = cursor.userMessageId ? repos.messages.get(cursor.userMessageId) : undefined
    const deepThink = cursor.deepThink === true
    const thinkingEffort = cursor.thinkingEffort ?? 0
    const discussion = cursor.discussion === true && memberIds.length >= 2
    let totalRounds = discussion
      ? Math.min(MAX_DISCUSSION_ROUNDS, Math.max(2, cursor.rounds ?? DEFAULT_DISCUSSION_ROUNDS))
      : 1
    const resumeRound = cursor.round ?? 1
    let state: TeamCursor = { ...cursor, rounds: totalRounds }
    let currentRound = discussion ? Math.min(totalRounds, Math.max(1, resumeRound)) : 1
    let pendingIndex = startIndex
    let pendingResumeId = resumeMessageId
    const participants = participantsFor(room)
    const reporterName = state.reporterId
      ? (repos.members.get(state.reporterId)?.name ?? undefined)
      : undefined
    let roundsCompleted = 0
    let disputesOpen = false
    let roundDisputes = false

    /** Read the turn's dispute verdict, then hide the marker from the UI. */
    const consumeTurn = (messageId: string): void => {
      const row = repos.messages.get(messageId)
      if (!row || row.status !== 'done') return
      if (parseDisputeMarker(row.content) === true) roundDisputes = true
      const stripped = stripDisputeMarker(row.content)
      if (stripped !== row.content) {
        const updated = repos.messages.update(row.id, { content: stripped })
        if (updated) broadcastMessage(room.id, updated)
      }
    }

    /** An interjection turn: the named member answers back inside the round. */
    const runInterjection = async (targetId: string, opponentName: string): Promise<void> => {
      const target = repos.members.get(targetId)
      if (!target) return
      const message = repos.messages.create({
        room_id: room.id,
        member_id: target.id,
        role: 'assistant',
        content: '',
        thinking: '',
        status: 'streaming',
        model_id: target.model_id,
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
      broadcastMessage(room.id, message)
      const interjectCtx: MemberTurnContext = {
        runtime: buildInterjectionInstruction(currentPromptLocale(), target.name, opponentName),
        signal: entry.controller.signal,
        timeout: false,
        deepThink,
        thinkingEffort,
      }
      await runMemberTurn(room, runId, message, target, entry, false, userMessage, interjectCtx)
      consumeTurn(message.id)
    }

    try {
      while (currentRound <= totalRounds) {
        if (entry.abortKind) return
        const roundRuntime = discussion
          ? buildDiscussionRoundInstruction(
              currentPromptLocale(),
              currentRound,
              totalRounds,
              reporterName,
            )
          : ''
        let index = currentRound === resumeRound ? pendingIndex : 0
        roundDisputes = currentRound === resumeRound ? cursor.disputeSeen === true : false
        const spoken = new Set<string>()
        const interjected = new Set<string>()
        if (currentRound === resumeRound) {
          for (let k = 0; k < index; k += 1) spoken.add(memberIds[k] ?? '')
        }
        while (index < memberIds.length) {
          if (entry.abortKind) return
          const member = repos.members.get(memberIds[index] ?? '')
          if (!member || spoken.has(member.id)) {
            index += 1
            state = {
              ...state,
              round: currentRound,
              nextIndex: index,
              assistantMessageId: undefined,
              disputeSeen: roundDisputes,
            }
            repos.runs.update(runId, { cursor_json: JSON.stringify(state) })
            continue
          }
          let assistant: Message | undefined
          let resumeMode = false
          if (
            index === pendingIndex &&
            pendingResumeId &&
            currentRound === resumeRound &&
            resumeRound === (cursor.round ?? 1)
          ) {
            const existing = repos.messages.get(pendingResumeId)
            if (
              existing &&
              existing.member_id === member.id &&
              existing.role === 'assistant' &&
              existing.is_one_answer === 0
            ) {
              resumeMode = existing.content.length > 0
              assistant =
                repos.messages.update(existing.id, { status: 'streaming', error_code: null }) ??
                existing
              broadcastMessage(room.id, assistant)
            }
          }
          if (!assistant) {
            assistant = repos.messages.create({
              room_id: room.id,
              member_id: member.id,
              role: 'assistant',
              content: '',
              thinking: '',
              status: 'streaming',
              model_id: member.model_id,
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
            broadcastMessage(room.id, assistant)
          }
          state = {
            ...state,
            round: currentRound,
            nextIndex: index,
            assistantMessageId: assistant.id,
            disputeSeen: roundDisputes,
          }
          repos.runs.update(runId, { cursor_json: JSON.stringify(state) })
          const turnCtx: MemberTurnContext = {
            runtime: roundRuntime,
            signal: entry.controller.signal,
            timeout: false,
            deepThink,
            thinkingEffort,
          }
          await runMemberTurn(
            room,
            runId,
            assistant,
            member,
            entry,
            resumeMode,
            userMessage,
            turnCtx,
          )
          if (entry.abortKind) {
            state = {
              ...state,
              round: currentRound,
              nextIndex: index,
              assistantMessageId: assistant.id,
              disputeSeen: roundDisputes,
            }
            repos.runs.update(runId, { cursor_json: JSON.stringify(state) })
            return
          }
          consumeTurn(assistant.id)
          index += 1
          state = {
            ...state,
            round: currentRound,
            nextIndex: index,
            assistantMessageId: undefined,
            disputeSeen: roundDisputes,
          }
          repos.runs.update(runId, { cursor_json: JSON.stringify(state) })
          if (!discussion) continue
          // Cross-talk: whoever this turn names gets to answer back at once,
          // without waiting for the user to prompt them.
          const turnContent = repos.messages.get(assistant.id)?.content ?? ''
          if (!turnContent) continue
          for (const referencedId of detectAddressedMemberIds(participants, turnContent)) {
            if (entry.abortKind) break
            if (referencedId === member.id) continue
            if (!memberIds.includes(referencedId)) continue
            if (spoken.has(referencedId) || interjected.has(referencedId)) continue
            interjected.add(referencedId)
            spoken.add(referencedId)
            await runInterjection(referencedId, member.name)
            state = { ...state, disputeSeen: roundDisputes }
            repos.runs.update(runId, { cursor_json: JSON.stringify(state) })
          }
        }
        if (!discussion) break
        roundsCompleted = currentRound
        disputesOpen = roundDisputes
        // Converged: every member has argued at least two rounds and nobody
        // declared an open dispute — hand over to the reporter.
        if (currentRound >= 2 && !roundDisputes) break
        if (currentRound >= totalRounds) {
          // Still disputed: extend the debate while below the hard cap.
          if (roundDisputes && totalRounds < MAX_DISCUSSION_ROUNDS) {
            totalRounds += 1
            state = { ...state, rounds: totalRounds }
          } else {
            break
          }
        }
        currentRound += 1
        pendingIndex = 0
        pendingResumeId = undefined
        state = {
          ...state,
          round: currentRound,
          nextIndex: 0,
          assistantMessageId: undefined,
          disputeSeen: false,
        }
        repos.runs.update(runId, { cursor_json: JSON.stringify(state) })
      }

      if (discussion && !state.reporterDone) {
        const reporterId = state.reporterId
        const reporter = reporterId ? repos.members.get(reporterId) : undefined
        const inRoom =
          Boolean(reporterId) && roomMemberRows(room.id).some((member) => member.id === reporterId)
        if (reporter && inRoom) {
          let summaryMessage: Message | undefined
          let resumeMode = false
          const existing = state.reportMessageId
            ? repos.messages.get(state.reportMessageId)
            : undefined
          if (existing && existing.member_id === reporter.id) {
            resumeMode = existing.content.length > 0
            summaryMessage =
              repos.messages.update(existing.id, { status: 'streaming', error_code: null }) ??
              existing
            broadcastMessage(room.id, summaryMessage)
          } else {
            summaryMessage = repos.messages.create({
              room_id: room.id,
              member_id: reporter.id,
              role: 'assistant',
              content: '',
              thinking: '',
              status: 'streaming',
              model_id: reporter.model_id,
              tokens_in: 0,
              tokens_out: 0,
              ttft_ms: 0,
              latency_ms: 0,
              cost_usd: 0,
              run_id: runId,
              reply_to: null,
              reply_snapshot: '',
              error_code: null,
              is_one_answer: 1,
            })
            broadcastMessage(room.id, summaryMessage)
          }
          state = {
            ...state,
            round: totalRounds,
            nextIndex: memberIds.length,
            reportMessageId: summaryMessage.id,
            assistantMessageId: summaryMessage.id,
          }
          repos.runs.update(runId, { cursor_json: JSON.stringify(state) })
          const reportCtx: MemberTurnContext = {
            runtime: buildFinalReportInstruction(
              currentPromptLocale(),
              reporter.name,
              Math.max(1, roundsCompleted),
              disputesOpen,
            ),
            signal: entry.controller.signal,
            timeout: false,
            deepThink,
            thinkingEffort,
          }
          await runMemberTurn(
            room,
            runId,
            summaryMessage,
            reporter,
            entry,
            resumeMode,
            userMessage,
            reportCtx,
          )
          if (entry.abortKind) {
            repos.runs.update(runId, { cursor_json: JSON.stringify(state) })
            return
          }
          state = { ...state, reporterDone: true, assistantMessageId: undefined }
          repos.runs.update(runId, { cursor_json: JSON.stringify(state) })
        }
      }

      if (!entry.abortKind) {
        state = { ...state, nextIndex: memberIds.length, assistantMessageId: undefined }
        repos.runs.update(runId, { status: 'done', cursor_json: JSON.stringify(state) })
        broadcastRunState(room.id, null)
        emitContext(room.id)
      }
    } catch (error) {
      logger.error('roundtable run failed', { roomId: room.id, runId, error })
      repos.runs.update(runId, { status: 'failed' })
      broadcastRunState(room.id, null)
    }
  }

  async function pause(roomId: unknown): Promise<RunStateView | null> {
    const room = requireTeamRoom(roomId)
    const run = repos.runs.activeByRoom(room.id)
    if (!run) return null
    const entry = active.get(run.id)
    if (entry) {
      entry.abortKind = 'pause'
      if (!entry.controller.signal.aborted) entry.controller.abort()
      await entry.settled
      if (run.kind === 'orchestrated') {
        let changed = false
        for (const task of repos.tasks.listByRoom(room.id)) {
          if (task.status === 'pending' || task.status === 'running') {
            repos.tasks.update(task.id, { status: 'paused' })
            changed = true
          }
        }
        if (changed) safeEmit(IPC_CHANNELS.tasksChanged, { roomId: room.id })
      }
      const latestAfter = repos.runs.get(run.id)
      if (latestAfter?.status === 'running') repos.runs.update(run.id, { status: 'paused' })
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
        const view = toRunView(updatedRun)
        broadcastRunState(room.id, view)
        return view
      }
    }
    return activeRunView(run)
  }

  async function resume(roomId: unknown): Promise<RunStateView | null> {
    const room = requireTeamRoom(roomId)
    const run = repos.runs.activeByRoom(room.id)
    if (!run) throw new AppError('CONFLICT', 'no_paused_run')
    if (run.status === 'running' || active.has(run.id)) {
      throw new AppError('CONFLICT', 'run_in_progress')
    }
    if (run.status !== 'paused' && run.status !== 'paused_limit') {
      throw new AppError('CONFLICT', 'not_paused')
    }
    if (limits && limits.getLimitState().status === 'block') {
      throw new AppError('LIMIT_BLOCK', 'limit reached')
    }
    const cursor = parseCursor(run.cursor_json)
    const updatedRun = repos.runs.update(run.id, { status: 'running' })
    if (!updatedRun) throw new AppError('NOT_FOUND', 'run not found')
    const view = toRunView(updatedRun)
    broadcastRunState(room.id, view)
    launchRun(room, updatedRun, cursor.nextIndex ?? 0, cursor.assistantMessageId)
    return view
  }

  async function cancel(roomId: unknown): Promise<RunStateView | null> {
    const room = requireTeamRoom(roomId)
    const run = repos.runs.activeByRoom(room.id)
    if (!run) return null
    const entry = active.get(run.id)
    if (entry) {
      entry.abortKind = 'cancel'
      if (!entry.controller.signal.aborted) entry.controller.abort()
      await entry.settled
      if (limits) limits.cancelRequest(room.id, run.id)
      if (run.kind === 'orchestrated') {
        let changed = false
        for (const task of repos.tasks.listByRoom(room.id)) {
          if (task.status === 'pending' || task.status === 'running' || task.status === 'paused') {
            repos.tasks.update(task.id, { status: 'cancelled' })
            changed = true
          }
        }
        if (changed) safeEmit(IPC_CHANNELS.tasksChanged, { roomId: room.id })
      }
      const latestAfter = repos.runs.get(run.id)
      if (latestAfter?.status === 'running') repos.runs.update(run.id, { status: 'cancelled' })
      return null
    }
    if (isActiveStatus(run.status)) {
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
          const updated = repos.messages.update(messageId, { status: 'cancelled' })
          if (updated) broadcastMessage(room.id, updated)
        }
      }
      if (updatedRun) {
        broadcastRunState(room.id, null)
        emitContext(room.id)
        broadcastTeamChanged()
      }
    }
    return null
  }

  async function awaitRun(runId: string): Promise<void> {
    const entry = active.get(runId)
    if (entry) await entry.settled
  }

  return {
    listRooms,
    getRoom,
    createRoom,
    updateRoom,
    removeRoom,
    addMember,
    removeMember,
    send,
    pause,
    resume,
    cancel,
    getContext: (roomId) => computeTeamContext(requireTeamRoom(roomId).id),
    listTasks,
    createTask,
    awaitRun,
  }
}

let singleton: TeamService | null = null

export function initTeamService(
  db: MarlDatabase,
  llm: LlmService,
  attachments?: AttachmentService,
  memory?: MemoryService,
  limits?: DashboardService,
): void {
  singleton = createTeamService({ db, llm, attachments, memory, limits })
}

export function getTeamService(): TeamService {
  if (!singleton) throw new Error('team service not initialised')
  return singleton
}
