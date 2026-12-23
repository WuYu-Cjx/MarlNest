/**
 * Proactive message tasks (S60–S63).
 *
 * Owns the lifecycle of scheduled tasks: CRUD + validation (S60), a 20s
 * scheduler with missed-run detection and deferral (S61), AI-created tasks
 * from `create_proactive_task` tool calls / `marl-action` JSON fallback (S62),
 * and the execution chain that writes a proactive message into the target
 * room, records `usage_logs(kind='proactive')`, bumps last_result and fires a
 * an allowlisted system notification (S63).
 */
import { sendSystemNotice } from '../main/systemNotifications'
import type { MarlDatabase } from './db'
import { createRepositories, type Repositories } from './db/repositories'
import { newId, nowIso } from './db/helpers'
import type { ProactiveTask, Run } from '@shared/types'
import { IPC_CHANNELS } from '@shared/ipc'
import {
  CREATE_PROACTIVE_TASK_TOOL,
  PROACTIVE_MAX_DEFERRALS,
  PROACTIVE_TICK_MS,
  PROACTIVE_DEFER_MS,
  PROACTIVE_TITLE_MAX,
  PROACTIVE_PROMPT_MAX,
  extractProactiveTaskRequests,
  formatProactiveCreated,
  formatProactiveValidation,
  nextRunAt,
  parseSchedule,
  scheduleSummary,
  stripProactiveMarkers,
  type ProactiveLimitEvent,
  type ProactiveMissedEvent,
  type ProactiveNotifyEvent,
  type ProactiveTaskView,
} from '@shared/proactive'
import { broadcastToAll } from '../main/window'
import { logger } from '../main/logger'
import { AppError } from './errors'
import type { LlmService } from './llm'
import type { ChatWithModelRequest } from './llm'
import type { UsageService } from './usage'
import type { MemoryService } from './memory'
import type { DashboardService } from './dashboard'
import { buildSystemPrompt, currentPromptLocale } from './prompt'
import { buildDirectContext, type PromptHistoryMessage } from './context'
import type { ChatMessageView } from '@shared/chat'
import type { ChatTool } from '../adapters/types'
import type { SkillService } from './skills'
import { getSkillServiceOrNull } from './skills'
import { streamWithSkills, USE_SKILL_TOOL, type SkillStreamState } from './skillRuntime'
import { stripSkillMarkers } from '@shared/skills'
import { estimateTokens } from '../adapters/estimate'
import { computeCostUsd, roundUsd } from '@shared/usage'
import { getSetting } from './settings'

export interface ProactiveServiceOptions {
  db: MarlDatabase
  llm: LlmService
  usage: UsageService
  memory?: MemoryService | null
  limits?: DashboardService | null
  skills?: SkillService | null
  /** Broadcast sink; defaults to all BrowserWindows. */
  emit?: (channel: string, payload: unknown) => void
  /** Start the scheduler immediately (false in tests). */
  autoStart?: boolean
}

/** Tool schema exposed to models that support function calling (S62). */
export const CREATE_TASK_TOOL: ChatTool = {
  name: CREATE_PROACTIVE_TASK_TOOL,
  description:
    'Create a proactive message task that will send a message on a schedule. ' +
    'Always call this instead of merely promising to remind the user.',
  parameters: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: [CREATE_PROACTIVE_TASK_TOOL] },
      title: { type: 'string', description: 'Short task title' },
      ownerMemberId: { type: 'string', description: 'Member id that will send the message' },
      roomId: { type: 'string', description: 'Target room id' },
      scheduleKind: {
        type: 'string',
        enum: ['once', 'daily', 'weekly', 'monthly', 'interval'],
      },
      scheduleExpr: { type: 'string', description: 'Schedule expression for the chosen kind' },
      prompt: { type: 'string', description: 'What the member should do when triggered' },
    },
    required: [
      'action',
      'title',
      'ownerMemberId',
      'roomId',
      'scheduleKind',
      'scheduleExpr',
      'prompt',
    ],
    additionalProperties: false,
  },
}

export interface ProactiveToolResult {
  /** Marker text to inject back into the model as a tool result. */
  feedback: string
  /** Topics of created task confirmation cards to broadcast. */
  created: ProactiveTaskView[]
  /** Text with `marl-action` fences removed. */
  cleanText: string
}

export interface ProactiveService {
  list(): ProactiveTaskView[]
  get(id: string): ProactiveTaskView | null
  create(input: unknown): ProactiveTaskView
  update(id: string, input: unknown): ProactiveTaskView
  remove(id: string): void
  setEnabled(id: string, enabled: boolean): ProactiveTaskView
  /** Acknowledge (discard) missed tasks; returns the ids acknowledged. */
  ackMissed(taskIds: string[]): string[]
  /** Run a task immediately (manual trigger / missed replay). */
  runNow(id: string): Promise<string>
  /** AI path: create a task from tool args, returning a confirmation card view. */
  createFromAi(input: unknown, sourceMessageId: string | null): ProactiveTaskView
  /**
   * S62: parse tool calls / `marl-action` markers from a model turn, validate
   * and create tasks, and return feedback to inject into the next model turn.
   */
  processToolRequests(
    text: string,
    toolCalls: Array<{ name: string; arguments: string }>,
    fallbackRoomId: string,
    fallbackMemberId: string,
    sourceMessageId: string | null,
  ): ProactiveToolResult
  onChanged(listener: () => void): () => void
  onMissed(listener: (event: ProactiveMissedEvent) => void): () => void
  onLimitSkipped(listener: (event: ProactiveLimitEvent) => void): () => void
  onNotify(listener: (event: ProactiveNotifyEvent) => void): () => void
  start(): void
  stop(): void
  /** Test helper: run one scheduler tick synchronously. */
  tick(now?: Date): Promise<void>
  /** Test helper: wait for all in-flight executions to settle. */
  awaitIdle(): Promise<void>
}

/** Fields accepted from both the UI form and the AI tool. */
interface ParsedTaskInput {
  title: string
  ownerMemberId: string
  roomId: string
  scheduleKind: ProactiveTask['schedule_kind']
  scheduleExpr: string
  prompt: string
  enabled: boolean
  createdBy: 'user' | 'ai'
  sourceMessageId: string | null
}

let singleton: ProactiveService | null = null

export function createProactiveService(options: ProactiveServiceOptions): ProactiveService {
  const { db, llm, usage } = options
  const repos: Repositories = createRepositories(db)
  const emit = options.emit ?? ((channel, payload) => broadcastToAll(channel, payload))
  const memory = options.memory ?? null
  const limits = options.limits ?? null
  const skills: SkillService | null = options.skills ?? getSkillServiceOrNull()

  const changedListeners = new Set<() => void>()
  const missedListeners = new Set<(event: ProactiveMissedEvent) => void>()
  const limitListeners = new Set<(event: ProactiveLimitEvent) => void>()
  const notifyListeners = new Set<(event: ProactiveNotifyEvent) => void>()
  /** taskId -> times deferred because the target room was busy. */
  const deferrals = new Map<string, number>()
  const inFlight = new Set<string>()
  const idleWaiters = new Set<() => void>()
  let timer: ReturnType<typeof setInterval> | null = null
  let bootingMissed = true

  function signalIdle(): void {
    if (inFlight.size > 0) return
    for (const resolve of idleWaiters) resolve()
    idleWaiters.clear()
  }

  function safeEmit(channel: string, payload: unknown): void {
    try {
      emit(channel, payload)
    } catch (error) {
      logger.warn('proactive broadcast failed', { channel, error })
    }
  }

  function broadcastChanged(): void {
    for (const listener of changedListeners) {
      try {
        listener()
      } catch (error) {
        logger.warn('proactive changed listener failed', error)
      }
    }
    safeEmit(IPC_CHANNELS.proactiveChanged, null)
  }

  function lastRunFor(task: ProactiveTask): { costUsd: number; tokens: number } {
    if (!task.last_result_message_id) return { costUsd: 0, tokens: 0 }
    const logs = repos.usageLogs.listByMessage(task.last_result_message_id)
    const costUsd = logs.reduce((sum, log) => sum + log.cost_usd, 0)
    const tokens = logs.reduce((sum, log) => sum + log.tokens_in + log.tokens_out, 0)
    return { costUsd: roundUsd(costUsd), tokens }
  }

  function toView(task: ProactiveTask): ProactiveTaskView {
    const owner = repos.members.get(task.owner_member_id)
    const room = repos.rooms.get(task.room_id)
    const last = lastRunFor(task)
    return {
      id: task.id,
      title: task.title,
      ownerMemberId: task.owner_member_id,
      ownerName: owner?.name ?? '',
      roomId: task.room_id,
      roomName: room?.name ?? '',
      scheduleKind: task.schedule_kind,
      scheduleExpr: task.schedule_expr,
      prompt: task.prompt,
      enabled: task.enabled,
      nextRunAt: task.next_run_at,
      lastRunAt: task.last_run_at,
      lastStatus: task.last_status,
      lastResultMessageId: task.last_result_message_id,
      createdBy: task.created_by,
      sourceMessageId: task.source_message_id,
      createdAt: task.created_at,
      updatedAt: task.updated_at,
      lastCostUsd: last.costUsd,
      lastTokens: last.tokens,
      deferrals: deferrals.get(task.id) ?? 0,
    }
  }

  function list(): ProactiveTaskView[] {
    return repos.proactiveTasks.list().map(toView)
  }

  function get(id: string): ProactiveTaskView | null {
    const task = repos.proactiveTasks.get(id)
    return task ? toView(task) : null
  }

  function readString(raw: unknown, field: string, max: number, required = true): string {
    if (raw === undefined || raw === null || raw === '') {
      if (required) throw new AppError('INVALID_ARGUMENT', `${field} is required`)
      return ''
    }
    if (typeof raw !== 'string') throw new AppError('INVALID_ARGUMENT', `${field} must be a string`)
    const value = raw.trim()
    if (required && !value) throw new AppError('INVALID_ARGUMENT', `${field} is required`)
    if (Array.from(value).length > max) {
      throw new AppError('INVALID_ARGUMENT', `${field} is too long`)
    }
    return value
  }

  function parseTaskInput(raw: unknown, defaults?: ProactiveTask): ParsedTaskInput {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new AppError('INVALID_ARGUMENT', 'input must be an object')
    }
    const input = raw as Record<string, unknown>
    const title = readString(input.title, 'title', PROACTIVE_TITLE_MAX)
    const prompt = readString(input.prompt, 'prompt', PROACTIVE_PROMPT_MAX, false)

    const ownerMemberId = readString(input.ownerMemberId, 'ownerMemberId', 200)
    if (!repos.members.get(ownerMemberId)) {
      throw new AppError('NOT_FOUND', 'owner member not found')
    }
    const roomId = readString(input.roomId, 'roomId', 200)
    const room = repos.rooms.get(roomId)
    if (!room) throw new AppError('NOT_FOUND', 'room not found')

    const scheduleKindRaw = input.scheduleKind
    if (
      scheduleKindRaw !== 'once' &&
      scheduleKindRaw !== 'daily' &&
      scheduleKindRaw !== 'weekly' &&
      scheduleKindRaw !== 'monthly' &&
      scheduleKindRaw !== 'interval'
    ) {
      throw new AppError('INVALID_ARGUMENT', 'invalid scheduleKind')
    }
    const scheduleExpr = readString(input.scheduleExpr, 'scheduleExpr', 200)
    const parsed = parseSchedule(scheduleKindRaw, scheduleExpr)
    if (!parsed) throw new AppError('INVALID_ARGUMENT', 'invalid schedule expression')
    const at = nextRunAt(scheduleKindRaw, scheduleExpr, new Date())
    if (!at) throw new AppError('INVALID_ARGUMENT', 'schedule has no future run')

    const enabledRaw = input.enabled ?? defaults?.enabled ?? 1
    if (typeof enabledRaw !== 'boolean' && enabledRaw !== 0 && enabledRaw !== 1) {
      throw new AppError('INVALID_ARGUMENT', 'enabled must be a boolean')
    }
    const createdByRaw = input.createdBy ?? defaults?.created_by ?? 'user'
    if (createdByRaw !== 'user' && createdByRaw !== 'ai') {
      throw new AppError('INVALID_ARGUMENT', 'invalid createdBy')
    }
    if (createdByRaw === 'ai' && room.proactive_enabled !== 1) {
      throw new AppError('CONFLICT', 'proactive_disabled')
    }
    const sourceMessageId = input.sourceMessageId ?? defaults?.source_message_id ?? null
    if (sourceMessageId !== null && typeof sourceMessageId !== 'string') {
      throw new AppError('INVALID_ARGUMENT', 'invalid sourceMessageId')
    }

    return {
      title,
      ownerMemberId,
      roomId,
      scheduleKind: scheduleKindRaw,
      scheduleExpr: parsed.expr,
      prompt,
      enabled: enabledRaw === true || enabledRaw === 1,
      createdBy: createdByRaw,
      sourceMessageId,
    }
  }

  function create(raw: unknown): ProactiveTaskView {
    const input = parseTaskInput(raw)
    const task = repos.proactiveTasks.create({
      title: input.title,
      owner_member_id: input.ownerMemberId,
      room_id: input.roomId,
      schedule_kind: input.scheduleKind,
      schedule_expr: input.scheduleExpr,
      prompt: input.prompt,
      enabled: input.enabled ? 1 : 0,
      next_run_at: nextRunAt(input.scheduleKind, input.scheduleExpr, new Date())!,
      last_run_at: null,
      last_status: null,
      last_result_message_id: null,
      created_by: input.createdBy,
      source_message_id: input.sourceMessageId,
    })
    broadcastChanged()
    return toView(task)
  }

  function createFromAi(raw: unknown, sourceMessageId: string | null): ProactiveTaskView {
    const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
    const withSource = { ...input, createdBy: 'ai', sourceMessageId }
    return create(withSource)
  }

  /** Emit a task-card message into the room so the user can see + undo it. */
  function emitTaskCard(roomId: string, task: ProactiveTaskView, runId: string | null): void {
    const content = [
      task.title,
      `${scheduleSummary(task.scheduleKind, task.scheduleExpr)}`,
      task.prompt,
      `marl-task-id:${task.id}`,
    ]
      .filter(Boolean)
      .join('\n')
    const card = repos.messages.create({
      id: newId(),
      room_id: roomId,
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
      run_id: runId ?? null,
      is_proactive: 1,
      error_code: null,
    })
    const view: ChatMessageView = {
      id: card.id,
      roomId: card.room_id,
      memberId: card.member_id,
      role: card.role,
      content: card.content,
      thinking: card.thinking,
      status: card.status,
      modelId: card.model_id,
      modelName: null,
      errorCode: card.error_code,
      tokensIn: card.tokens_in,
      tokensOut: card.tokens_out,
      ttftMs: card.ttft_ms,
      latencyMs: card.latency_ms,
      costUsd: card.cost_usd,
      runId: card.run_id,
      createdAt: card.created_at,
      replyTo: null,
      reply: null,
      replyExists: false,
      attachments: [],
      isOneAnswer: false,
      isProactive: true,
      artifacts: [],
    }
    safeEmit(IPC_CHANNELS.chatMessage, { roomId, message: view })
  }

  function processToolRequests(
    text: string,
    toolCalls: Array<{ name: string; arguments: string }>,
    fallbackRoomId: string,
    fallbackMemberId: string,
    sourceMessageId: string | null,
  ): ProactiveToolResult {
    const requests = extractProactiveTaskRequests(text, toolCalls)
    const feedback: string[] = []
    const created: ProactiveTaskView[] = []
    for (const request of requests) {
      const payload = request.payload
      try {
        const input = {
          title: payload['title'],
          ownerMemberId: payload['ownerMemberId'] ?? fallbackMemberId,
          roomId: payload['roomId'] ?? fallbackRoomId,
          scheduleKind: payload['scheduleKind'],
          scheduleExpr: payload['scheduleExpr'],
          prompt: payload['prompt'] ?? '',
          createdBy: 'ai',
          sourceMessageId,
        }
        const view = create(input)
        created.push(view)
        emitTaskCard(view.roomId, view, null)
        feedback.push(
          formatProactiveCreated(view.title, scheduleSummary(view.scheduleKind, view.scheduleExpr)),
        )
      } catch (error) {
        const reason = error instanceof AppError ? error.message : 'invalid task parameters'
        feedback.push(formatProactiveValidation(reason))
      }
    }
    return { feedback: feedback.join('\n'), created, cleanText: stripProactiveMarkers(text) }
  }

  function update(id: string, raw: unknown): ProactiveTaskView {
    const current = repos.proactiveTasks.get(id)
    if (!current) throw new AppError('NOT_FOUND', 'task not found')
    const input = parseTaskInput(raw, current)
    const next = repos.proactiveTasks.update(id, {
      title: input.title,
      owner_member_id: input.ownerMemberId,
      room_id: input.roomId,
      schedule_kind: input.scheduleKind,
      schedule_expr: input.scheduleExpr,
      prompt: input.prompt,
      enabled: input.enabled ? 1 : 0,
      next_run_at: nextRunAt(input.scheduleKind, input.scheduleExpr, new Date())!,
      created_by: input.createdBy,
      source_message_id: input.sourceMessageId,
    })
    if (!next) throw new AppError('NOT_FOUND', 'task not found')
    deferrals.delete(id)
    broadcastChanged()
    return toView(next)
  }

  function remove(id: string): void {
    if (!repos.proactiveTasks.remove(id)) throw new AppError('NOT_FOUND', 'task not found')
    deferrals.delete(id)
    inFlight.delete(id)
    broadcastChanged()
  }

  function setEnabled(id: string, enabled: boolean): ProactiveTaskView {
    const task = repos.proactiveTasks.get(id)
    if (!task) throw new AppError('NOT_FOUND', 'task not found')
    if (enabled) {
      // Re-arm the schedule from now; a disabled 'once' task in the past must
      // not fire immediately on re-enable.
      const at = nextRunAt(task.schedule_kind, task.schedule_expr, new Date())
      const next = repos.proactiveTasks.update(id, {
        enabled: 1,
        next_run_at: at ?? nextRunAt(task.schedule_kind, task.schedule_expr, new Date())!,
      })!
      deferrals.delete(id)
      broadcastChanged()
      return toView(next)
    }
    const next = repos.proactiveTasks.update(id, { enabled: 0 })!
    broadcastChanged()
    return toView(next)
  }

  function ackMissed(taskIds: string[]): string[] {
    if (!Array.isArray(taskIds)) throw new AppError('INVALID_ARGUMENT', 'taskIds must be an array')
    const acked: string[] = []
    for (const id of taskIds) {
      if (typeof id !== 'string') continue
      const task = repos.proactiveTasks.get(id)
      if (!task) continue
      // Skipping a missed run still re-arms the next occurrence.
      const at = nextRunAt(task.schedule_kind, task.schedule_expr, new Date())
      repos.proactiveTasks.update(id, {
        next_run_at: at ?? addMinutes(new Date(), 1).toISOString(),
        last_run_at: nowIso(),
        last_status: 'skipped_missed',
      })
      acked.push(id)
    }
    if (acked.length > 0) broadcastChanged()
    return acked
  }

  function addMinutes(base: Date, minutes: number): Date {
    return new Date(base.getTime() + minutes * 60_000)
  }

  function roomBusy(roomId: string): boolean {
    return Boolean(repos.runs.activeByRoom(roomId))
  }

  function limitBlocked(_roomId: string): boolean {
    if (!limits) return false
    const state = limits.getLimitState()
    if (!state.enabled) return false
    // 'block' is the hard stop; pendingConfirmation means a request is paused
    // awaiting the user's decision. Proactive runs must not auto-confirm.
    return state.status === 'block' || state.pendingConfirmation
  }

  function broadcastLimitSkipped(task: ProactiveTask): void {
    const event: ProactiveLimitEvent = {
      taskId: task.id,
      title: task.title,
      roomId: task.room_id,
    }
    for (const listener of limitListeners) {
      try {
        listener(event)
      } catch (error) {
        logger.warn('proactive limit listener failed', error)
      }
    }
    safeEmit(IPC_CHANNELS.proactiveLimitSkipped, event)
  }

  function broadcastNotify(task: ProactiveTask, messageId: string, preview: string): void {
    const event: ProactiveNotifyEvent = {
      taskId: task.id,
      title: task.title,
      roomId: task.room_id,
      messageId,
      preview,
    }
    for (const listener of notifyListeners) {
      try {
        listener(event)
      } catch (error) {
        logger.warn('proactive notify listener failed', error)
      }
    }
    safeEmit(IPC_CHANNELS.proactiveNotify, event)
  }

  function historyFor(roomId: string): PromptHistoryMessage[] {
    return repos.messages
      .listByRoom(roomId)
      .filter((message) => message.role === 'user' || message.role === 'assistant')
      .filter((message) => message.status === 'done')
      .slice(-40)
      .map((message) => ({
        role: message.role as 'user' | 'assistant',
        content: message.content,
      }))
      .filter((message) => message.content.trim().length > 0)
  }

  /** Execute one proactive task as an independent `kind='proactive'` run. */
  async function execute(task: ProactiveTask, isMissedReplay = false): Promise<string> {
    const room = repos.rooms.get(task.room_id)
    const member = repos.members.get(task.owner_member_id)
    if (!room || !member) throw new AppError('NOT_FOUND', 'task target no longer exists')
    // Proactive messages only fire for conversations the user opted in to.
    if (room.proactive_enabled !== 1) throw new AppError('CONFLICT', 'proactive_disabled')

    const runId = newId()
    const assistantMessageId = newId()
    repos.runs.create({
      id: runId,
      room_id: room.id,
      kind: 'proactive',
      status: 'running',
      cursor_json: JSON.stringify({ assistantMessageId, taskId: task.id }),
    })
    const startedAt = Date.now()
    let content = ''
    let thinking = ''
    let tokensIn = 0
    let tokensOut = 0
    let ttftMs = 0
    let firstChunkAt: number | null = null
    let ok = true
    let errorCode: string | null = null
    let status: Run['status'] = 'done'
    let breakdown: Array<{ key: string; tokens: number; count: number }> = []
    const skillState: SkillStreamState = { tokens: 0, loaded: [], sawMarker: false }

    try {
      const model = repos.models.get(member.model_id)
      if (!model) throw new AppError('NOT_FOUND', 'model not found')
      const provider = repos.providers.get(model.provider_id)
      if (!provider || provider.enabled !== 1)
        throw new AppError('UNSUPPORTED', 'provider_disabled')
      if (model.enabled !== 1) throw new AppError('UNSUPPORTED', 'model_disabled')

      const history = historyFor(room.id)
      const locale = currentPromptLocale()
      const selected = memory ? memory.selectForPrompt(member.id, task.prompt) : []
      const runtimeParts = [
        isMissedReplay ? 'This is a replay of a missed scheduled task.' : '',
        task.prompt.trim(),
      ].filter(Boolean)
      const prompt = buildSystemPrompt(member, room, {
        locale,
        position: repos.positions.get(member.position_id),
        memories: selected,
        runtime: runtimeParts.join('\n'),
      })
      if (selected.length > 0 && memory) memory.markUsed(selected.map((item) => item.id))

      // The task prompt is delivered as a synthetic user turn so the model
      // sees a concrete instruction, not just a system note.
      const historyWithPrompt: PromptHistoryMessage[] = [
        ...history,
        { role: 'user', content: task.prompt.trim() || task.title },
      ]
      const built = buildDirectContext({
        system: prompt.system,
        history: historyWithPrompt,
        ctxWindow: model.ctx_window,
        memory: { tokens: prompt.memoryTokens, count: prompt.memoryCount },
      })
      breakdown = built.breakdown as Array<{ key: string; tokens: number; count: number }>

      const request: ChatWithModelRequest = {
        system: built.system,
        messages: built.messages,
        tools: skills ? [USE_SKILL_TOOL] : undefined,
      }
      const stream = streamWithSkills({
        llm,
        modelId: model.id,
        request,
        memberId: member.id,
        skills,
        state: skillState,
      })
      for await (const chunk of stream) {
        if (chunk.type === 'text') {
          if (firstChunkAt === null) {
            firstChunkAt = Date.now()
            ttftMs = Math.max(0, firstChunkAt - startedAt)
          }
          content += chunk.text
        } else if (chunk.type === 'thinking') {
          thinking += chunk.text
        } else if (chunk.type === 'usage') {
          tokensIn = Math.max(0, Math.round(chunk.inputTokens))
          tokensOut = Math.max(0, Math.round(chunk.outputTokens))
        } else if (chunk.type === 'finish' && chunk.reason === 'content_filter') {
          throw new AppError('UNSUPPORTED', 'content_filter')
        }
      }
    } catch (error) {
      ok = false
      status = 'failed'
      errorCode = error instanceof AppError ? error.message : 'unknown'
      logger.warn('proactive execution failed', {
        taskId: task.id,
        code: errorCode,
        error: error instanceof Error ? error.message : String(error),
      })
    }

    if (skillState.sawMarker) content = stripSkillMarkers(content)
    if (skillState.tokens > 0) {
      breakdown = breakdown.map((category) =>
        category.key === 'skills'
          ? { ...category, tokens: skillState.tokens, count: skillState.loaded.length }
          : category,
      )
    }

    const model = repos.models.get(member.model_id)
    const latencyMs = Math.max(0, Date.now() - startedAt)
    const usedIn = tokensIn || estimateTokens(task.prompt + content)
    const usedOut = tokensOut || estimateTokens(content)
    const cost = model ? computeCostUsd(usedIn, usedOut, model.price_in, model.price_out) : 0

    const message = repos.messages.create({
      id: assistantMessageId,
      room_id: room.id,
      member_id: member.id,
      role: 'assistant',
      content: content.trim(),
      thinking,
      status: ok ? 'done' : 'error',
      model_id: model?.id ?? null,
      tokens_in: usedIn,
      tokens_out: usedOut,
      ttft_ms: ttftMs,
      latency_ms: latencyMs,
      cost_usd: roundUsd(cost),
      run_id: runId,
      is_proactive: 1,
      error_code: errorCode,
    })
    repos.runs.update(runId, { status })

    try {
      usage.record({
        roomId: room.id,
        memberId: member.id,
        modelId: model?.id ?? null,
        providerId: model?.provider_id ?? null,
        messageId: assistantMessageId,
        kind: 'proactive',
        tokensIn: usedIn,
        tokensOut: usedOut,
        ttftMs: ttftMs,
        latencyMs,
        ok,
        errorCode,
        context: breakdown as never,
      })
    } catch (error) {
      logger.warn('failed to record proactive usage', { taskId: task.id, error })
    }

    const current = repos.proactiveTasks.get(task.id)
    if (current) {
      repos.proactiveTasks.update(task.id, {
        last_run_at: nowIso(),
        last_status: ok ? 'done' : 'failed',
        last_result_message_id: assistantMessageId,
      })
    }

    // Broadcast the message to the room using the same event shape as chat.
    const view: ChatMessageView = {
      id: message.id,
      roomId: message.room_id,
      memberId: message.member_id,
      role: message.role,
      content: message.content,
      thinking: message.thinking,
      status: message.status,
      modelId: message.model_id,
      modelName: model?.display_name ?? null,
      errorCode: message.error_code,
      tokensIn: message.tokens_in,
      tokensOut: message.tokens_out,
      ttftMs: message.ttft_ms,
      latencyMs: message.latency_ms,
      costUsd: message.cost_usd,
      runId: message.run_id,
      createdAt: message.created_at,
      replyTo: null,
      reply: null,
      replyExists: false,
      attachments: [],
      isOneAnswer: false,
      isProactive: true,
      artifacts: [],
    }
    safeEmit(IPC_CHANNELS.chatMessage, { roomId: room.id, message: view })
    safeEmit(IPC_CHANNELS.roomsChanged, null)

    if (ok) {
      const preview = message.content.slice(0, 120) || task.title
      broadcastNotify(task, assistantMessageId, preview)
      sendSystemNotice({
        kind: 'task-done',
        title: currentPromptLocale() === 'zh-CN' ? '任务已完成' : 'Task completed',
        body: `${task.title}：${preview}`,
      })
    } else {
      sendSystemNotice({
        kind: 'task-interrupted',
        title: currentPromptLocale() === 'zh-CN' ? '任务中断' : 'Task interrupted',
        body: `${task.title}：${message.error_code ?? 'failed'}`,
      })
    }
    broadcastChanged()
    return assistantMessageId
  }

  async function runNow(id: string): Promise<string> {
    const task = repos.proactiveTasks.get(id)
    if (!task) throw new AppError('NOT_FOUND', 'task not found')
    return execute(task)
  }

  function markSkipped(task: ProactiveTask, nextAt: string, reason: string): void {
    repos.proactiveTasks.update(task.id, {
      next_run_at: nextAt,
      last_run_at: nowIso(),
      last_status: reason,
    })
    if (reason === 'skipped_limit') broadcastLimitSkipped(task)
    broadcastChanged()
  }

  /** One scheduler scan. `bootingMissed` switches behaviour to missed replay. */
  async function tick(now: Date = new Date()): Promise<void> {
    const proactiveEnabled = getSetting('proactiveEnabled') !== '0'
    const tasks = repos.proactiveTasks
      .list()
      .filter(
        (task) => task.enabled === 1 && repos.rooms.get(task.room_id)?.proactive_enabled === 1,
      )

    if (bootingMissed) {
      bootingMissed = false
      const missed = tasks.filter((task) => {
        const at = Date.parse(task.next_run_at)
        return Number.isFinite(at) && at < now.getTime()
      })
      const policy = getSetting('proactiveMissedPolicy')
      if (missed.length > 0) {
        if (policy === 'skip') {
          for (const task of missed) {
            markSkipped(
              task,
              nextRunAt(task.schedule_kind, task.schedule_expr, now) ?? now.toISOString(),
              'skipped_missed',
            )
          }
        } else {
          const event: ProactiveMissedEvent = { tasks: missed.map(toView) }
          for (const listener of missedListeners) {
            try {
              listener(event)
            } catch (error) {
              logger.warn('proactive missed listener failed', error)
            }
          }
          safeEmit(IPC_CHANNELS.proactiveMissed, event)
        }
      }
      // Re-arm missed tasks so the normal tick does not immediately re-fire
      // them while the user decides. A 'prompt' policy keeps next_run_at
      // unchanged until ackMissed/runNow handles it; park it one minute out.
      if (policy !== 'skip') {
        for (const task of missed) {
          repos.proactiveTasks.update(task.id, {
            next_run_at: addMinutes(now, 1).toISOString(),
          })
        }
      }
    }

    if (!proactiveEnabled) return

    const due = repos.proactiveTasks
      .list()
      .filter((task) => task.enabled === 1)
      .filter((task) => repos.rooms.get(task.room_id)?.proactive_enabled === 1)
      .filter((task) => {
        const at = Date.parse(task.next_run_at)
        return Number.isFinite(at) && at <= now.getTime()
      })

    for (const task of due) {
      if (inFlight.has(task.id)) continue

      // Compute the next run BEFORE execution so a slow run can never double-fire.
      const at = nextRunAt(task.schedule_kind, task.schedule_expr, now)
      const nextAt = at ?? (task.schedule_kind === 'once' ? '' : addMinutes(now, 1).toISOString())
      if (!nextAt) {
        repos.proactiveTasks.update(task.id, { enabled: 0 })
        continue
      }

      if (roomBusy(task.room_id)) {
        const count = (deferrals.get(task.id) ?? 0) + 1
        deferrals.set(task.id, count)
        if (count > PROACTIVE_MAX_DEFERRALS) {
          markSkipped(task, nextAt, 'skipped_busy')
          deferrals.delete(task.id)
        } else {
          repos.proactiveTasks.update(task.id, {
            next_run_at: addMinutes(now, PROACTIVE_DEFER_MS / 60_000).toISOString(),
          })
          broadcastChanged()
        }
        continue
      }

      if (limitBlocked(task.room_id)) {
        markSkipped(task, nextAt, 'skipped_limit')
        continue
      }

      deferrals.delete(task.id)
      repos.proactiveTasks.update(task.id, { next_run_at: nextAt })
      inFlight.add(task.id)
      void execute(task).finally(() => {
        inFlight.delete(task.id)
        signalIdle()
      })
    }
  }

  function start(): void {
    if (timer) return
    void tick()
    timer = setInterval(() => void tick(), PROACTIVE_TICK_MS)
    timer.unref?.()
    logger.info('proactive scheduler started', { tickMs: PROACTIVE_TICK_MS })
  }

  function stop(): void {
    if (timer) {
      clearInterval(timer)
      timer = null
    }
  }

  return {
    list,
    get,
    create,
    update,
    remove,
    setEnabled,
    ackMissed,
    runNow,
    createFromAi,
    processToolRequests,
    onChanged(listener) {
      changedListeners.add(listener)
      return () => changedListeners.delete(listener)
    },
    onMissed(listener) {
      missedListeners.add(listener)
      return () => missedListeners.delete(listener)
    },
    onLimitSkipped(listener) {
      limitListeners.add(listener)
      return () => limitListeners.delete(listener)
    },
    onNotify(listener) {
      notifyListeners.add(listener)
      return () => notifyListeners.delete(listener)
    },
    start,
    stop,
    tick,
    awaitIdle() {
      if (inFlight.size === 0) return Promise.resolve()
      return new Promise<void>((resolve) => idleWaiters.add(resolve))
    },
  }
}

export function initProactiveService(
  db: MarlDatabase,
  llm: LlmService,
  usage: UsageService,
  memory: MemoryService | null,
  limits: DashboardService | null,
  skills: SkillService | null = null,
  autoStart = true,
): void {
  const service = createProactiveService({ db, llm, usage, memory, limits, skills })
  singleton = service
  if (autoStart) service.start()
}

export function getProactiveService(): ProactiveService {
  if (!singleton) throw new Error('proactive service not initialised')
  return singleton
}

export function getProactiveServiceOrNull(): ProactiveService | null {
  return singleton
}

/** Human-readable rule summary for confirmation cards and logs. */
export function describeSchedule(kind: ProactiveTask['schedule_kind'], expr: string): string {
  return scheduleSummary(kind, expr)
}
