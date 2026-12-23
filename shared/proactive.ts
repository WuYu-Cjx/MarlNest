/**
 * Proactive task contracts and pure schedule helpers (S60–S63).
 *
 * A task is stored as `schedule_kind` + `schedule_expr`:
 * - once:      ISO timestamp
 * - daily:     HH:mm
 * - weekly:    0,1,2@HH:mm  (0 = Sunday)
 * - monthly:   1-31@HH:mm
 * - interval:  minutes as an integer
 */
import type { ProactiveCreatedBy, ScheduleKind } from './types'

export const PROACTIVE_TITLE_MAX = 120
export const PROACTIVE_PROMPT_MAX = 4000
export const PROACTIVE_MAX_DEFERRALS = 3
export const PROACTIVE_TICK_MS = 20_000
export const PROACTIVE_DEFER_MS = 60_000

export const SCHEDULE_KINDS: readonly ScheduleKind[] = [
  'once',
  'daily',
  'weekly',
  'monthly',
  'interval',
]

export interface ProactiveTaskCreateInput {
  title: string
  ownerMemberId: string
  roomId: string
  scheduleKind: ScheduleKind
  scheduleExpr: string
  prompt: string
  enabled?: boolean
  createdBy?: 'user' | 'ai'
  sourceMessageId?: string | null
}

/** Update reuses the same validated shape as create. */
export type ProactiveTaskUpdateInput = ProactiveTaskCreateInput

/** Renderer-facing view: camelCase to match every other *View contract. */
export interface ProactiveTaskView {
  id: string
  title: string
  ownerMemberId: string
  ownerName: string
  roomId: string
  roomName: string
  scheduleKind: ScheduleKind
  scheduleExpr: string
  prompt: string
  enabled: 0 | 1
  nextRunAt: string
  lastRunAt: string | null
  lastStatus: string | null
  lastResultMessageId: string | null
  createdBy: ProactiveCreatedBy
  sourceMessageId: string | null
  createdAt: string
  updatedAt: string
  lastCostUsd: number
  lastTokens: number
  deferrals: number
}

export interface ProactiveMissedEvent {
  tasks: ProactiveTaskView[]
}

export interface ProactiveLimitEvent {
  taskId: string
  title: string
  roomId: string
}

/** Main -> renderer notification payload (S63). */
export interface ProactiveNotifyEvent {
  taskId: string
  title: string
  roomId: string
  messageId: string
  preview: string
}

/** Last execution cost shown on each task row (S63). */
export interface ProactiveLastRun {
  costUsd: number
  tokens: number
}

export const CREATE_PROACTIVE_TASK_TOOL = 'create_proactive_task'
/** Inline JSON fallback marker for models without tool-calling support (S62). */
export const MARL_ACTION_MARKER = /```marl-action\s*([\s\S]*?)```/gi

export interface ParsedSchedule {
  kind: ScheduleKind
  expr: string
  at?: string
  weekdays?: number[]
  day?: number
  minutes?: number
  atDate?: Date
}

export interface ProactiveToolRequest {
  source: 'tool_call' | 'marker'
  raw: string
  payload: Record<string, unknown>
}

/** Collect `create_proactive_task` tool calls and `marl-action` JSON blocks. */
export function extractProactiveTaskRequests(
  text: string,
  toolCalls: Array<{ name: string; arguments: string }> = [],
): ProactiveToolRequest[] {
  const requests: ProactiveToolRequest[] = []
  for (const call of toolCalls) {
    if (call.name !== CREATE_PROACTIVE_TASK_TOOL) continue
    try {
      const parsed: unknown = JSON.parse(call.arguments)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const payload = parsed as Record<string, unknown>
        if (
          String(payload['action'] ?? CREATE_PROACTIVE_TASK_TOOL) === CREATE_PROACTIVE_TASK_TOOL
        ) {
          requests.push({ source: 'tool_call', raw: call.arguments, payload })
        }
      }
    } catch {
      // ignore malformed arguments; validation feedback will ask the model to retry
    }
  }
  for (const match of text.matchAll(MARL_ACTION_MARKER)) {
    const raw = match[1]?.trim() ?? ''
    if (!raw) continue
    try {
      const parsed: unknown = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const payload = parsed as Record<string, unknown>
        if (
          String(payload['action'] ?? CREATE_PROACTIVE_TASK_TOOL) === CREATE_PROACTIVE_TASK_TOOL
        ) {
          requests.push({ source: 'marker', raw: match[0], payload })
        }
      }
    } catch {
      // ignore malformed JSON blocks
    }
  }
  return requests
}

/** Remove rendered `marl-action` code fences from user-visible text. */
export function stripProactiveMarkers(text: string): string {
  return text.replace(MARL_ACTION_MARKER, '').trimEnd()
}

/** Format the validation-error feedback reinjected into a follow-up turn. */
export function formatProactiveValidation(reason: string): string {
  return `[工具结果: ${CREATE_PROACTIVE_TASK_TOOL} 校验失败]\n${reason}\n请根据以上原因修正参数后重试，或告知用户无法创建。`
}

/** Format the success confirmation card injected back into the conversation. */
export function formatProactiveCreated(name: string, schedule: string): string {
  return `[工具结果: ${CREATE_PROACTIVE_TASK_TOOL} 成功] 已创建主动消息任务「${name}」（${schedule}）。每次触发将消耗 tokens，计入当日用量与限额。任务卡片已附在会话中，可撤销。`
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function timeParts(value: string): { hour: number; minute: number } | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim())
  if (!match) return null
  return { hour: Number(match[1]), minute: Number(match[2]) }
}

function atDate(base: Date, hour: number, minute: number, addDays = 0): Date {
  const next = new Date(base.getTime())
  next.setDate(next.getDate() + addDays)
  next.setHours(hour, minute, 0, 0)
  return next
}

export function parseSchedule(kind: ScheduleKind, expr: string): ParsedSchedule | null {
  const raw = typeof expr === 'string' ? expr.trim() : ''
  if (kind === 'once') {
    const timestamp = Date.parse(raw)
    if (!Number.isFinite(timestamp)) return null
    return { kind, expr: new Date(timestamp).toISOString(), atDate: new Date(timestamp) }
  }
  if (kind === 'daily') {
    const parts = timeParts(raw)
    if (!parts) return null
    return { kind, expr: `${pad(parts.hour)}:${pad(parts.minute)}`, at: raw }
  }
  if (kind === 'weekly') {
    const match = /^((?:[0-6],?)+)@((?:[01]\d|2[0-3]):[0-5]\d)$/.exec(raw)
    if (!match) return null
    const days = (match[1] ?? '')
      .split(',')
      .map((item) => Number(item))
      .filter((item) => Number.isInteger(item) && item >= 0 && item <= 6)
    const time = timeParts(match[2] ?? '')
    if (days.length === 0 || !time) return null
    return {
      kind,
      expr: `${[...new Set(days)].sort((a, b) => a - b).join(',')}@${pad(time.hour)}:${pad(time.minute)}`,
      weekdays: [...new Set(days)].sort((a, b) => a - b),
      at: `${pad(time.hour)}:${pad(time.minute)}`,
    }
  }
  if (kind === 'monthly') {
    const match = /^([1-9]|[12]\d|3[01])@((?:[01]\d|2[0-3]):[0-5]\d)$/.exec(raw)
    if (!match) return null
    const time = timeParts(match[2] ?? '')
    if (!time) return null
    return {
      kind,
      expr: `${Number(match[1])}@${pad(time.hour)}:${pad(time.minute)}`,
      day: Number(match[1]),
      at: `${pad(time.hour)}:${pad(time.minute)}`,
    }
  }
  if (kind === 'interval') {
    if (!/^[1-9]\d*$/.test(raw)) return null
    const minutes = Number(raw)
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 525600) return null
    return { kind, expr: String(minutes), minutes }
  }
  return null
}

/** Compute the next fire time strictly after `from`. */
export function nextRunAt(
  kind: ScheduleKind,
  expr: string,
  from: Date = new Date(),
): string | null {
  const parsed = parseSchedule(kind, expr)
  if (!parsed) return null
  const base = new Date(from.getTime())
  if (kind === 'once') {
    const at = parsed.atDate!
    return at.getTime() > base.getTime() ? at.toISOString() : null
  }
  if (kind === 'daily') {
    const { hour, minute } = timeParts(parsed.at!)!
    let next = atDate(base, hour, minute)
    if (next.getTime() <= base.getTime()) next = atDate(base, hour, minute, 1)
    return next.toISOString()
  }
  if (kind === 'weekly') {
    const { hour, minute } = timeParts(parsed.at!)!
    const days = parsed.weekdays!
    for (let offset = 0; offset <= 7; offset += 1) {
      const candidate = atDate(base, hour, minute, offset)
      if (candidate.getTime() <= base.getTime()) continue
      if (days.includes(candidate.getDay())) return candidate.toISOString()
    }
    return null
  }
  if (kind === 'monthly') {
    const { hour, minute } = timeParts(parsed.at!)!
    for (let offset = 0; offset <= 2; offset += 1) {
      const month = new Date(base.getFullYear(), base.getMonth() + offset, 1, hour, minute, 0, 0)
      const lastDay = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
      const candidate = new Date(
        month.getFullYear(),
        month.getMonth(),
        Math.min(parsed.day!, lastDay),
        hour,
        minute,
        0,
        0,
      )
      if (candidate.getTime() > base.getTime()) return candidate.toISOString()
    }
    return null
  }
  if (kind === 'interval') {
    return new Date(base.getTime() + parsed.minutes! * 60_000).toISOString()
  }
  return null
}

function extractTime(text: string, fallback: string): string {
  const match = /(\d{1,2})(?::(\d{2}))?\s*(?:点|时|am|pm)?/i.exec(text)
  if (!match) return fallback
  let hour = Number(match[1])
  const minute = Number(match[2] ?? 0)
  if (/pm/i.test(text) && hour < 12) hour += 12
  if (/am/i.test(text) && hour === 12) hour = 0
  if (
    !Number.isInteger(hour) ||
    hour < 0 ||
    hour > 23 ||
    !Number.isInteger(minute) ||
    minute > 59
  ) {
    return fallback
  }
  return `${pad(hour)}:${pad(minute)}`
}

/** Best-effort natural-language schedule for `marl-action` fallback. */
export function parseNaturalSchedule(
  text: string,
  from: Date = new Date(),
): { kind: ScheduleKind; expr: string; nextRunAt: string } | null {
  const raw = typeof text === 'string' ? text.trim() : ''
  if (!raw) return null
  const interval = /每\s*(\d+)\s*(分钟|小时|minute|hour)/i.exec(raw)
  if (interval) {
    const amount = Number(interval[1])
    const minutes = /小时|hour/i.test(interval[2] ?? '') ? amount * 60 : amount
    const expr = String(minutes)
    const next = nextRunAt('interval', expr, from)
    return next ? { kind: 'interval', expr, nextRunAt: next } : null
  }
  if (/每周|weekly|every week/i.test(raw)) {
    const weekdays: number[] = []
    for (const [token, day] of [
      ['日', 0],
      ['一', 1],
      ['二', 2],
      ['三', 3],
      ['四', 4],
      ['五', 5],
      ['六', 6],
    ] as const) {
      if (raw.includes(`周${token}`)) weekdays.push(day)
    }
    if (weekdays.length === 0) weekdays.push(1)
    const expr = `${[...new Set(weekdays)].sort((a, b) => a - b).join(',')}@${extractTime(raw, '09:00')}`
    const next = nextRunAt('weekly', expr, from)
    return next ? { kind: 'weekly', expr, nextRunAt: next } : null
  }
  if (/每月|monthly|every month/i.test(raw)) {
    const dayMatch = /(\d{1,2})\s*[日号]/i.exec(raw)
    const day = dayMatch ? Number(dayMatch[1]) : 1
    const expr = `${Math.min(31, Math.max(1, day))}@${extractTime(raw, '09:00')}`
    const next = nextRunAt('monthly', expr, from)
    return next ? { kind: 'monthly', expr, nextRunAt: next } : null
  }
  if (/每天|daily|every day/i.test(raw)) {
    const expr = extractTime(raw, '09:00')
    const next = nextRunAt('daily', expr, from)
    return next ? { kind: 'daily', expr, nextRunAt: next } : null
  }
  const dateMatch = /(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/.exec(raw)
  if (dateMatch) {
    const expr = `${dateMatch[1]}T${dateMatch[2] ?? '09:00'}`
    const next = nextRunAt('once', expr, from)
    return next ? { kind: 'once', expr: next, nextRunAt: next } : null
  }
  return null
}

export function scheduleSummary(kind: ScheduleKind, expr: string): string {
  const parsed = parseSchedule(kind, expr)
  if (!parsed) return expr
  if (kind === 'once') return new Date(parsed.atDate!).toLocaleString()
  if (kind === 'interval') return `每 ${parsed.minutes} 分钟`
  if (kind === 'weekly') return `每周 ${parsed.weekdays!.join('、')} ${parsed.at}`
  if (kind === 'monthly') return `每月 ${parsed.day} 日 ${parsed.at}`
  return `每天 ${parsed.at}`
}
