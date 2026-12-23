/**
 * Usage aggregation service (S46) and the reserve-based limit engine (S51).
 *
 * Aggregation is read-only SQL over `usage_logs`, with pure helpers for range
 * filtering so the same maths can be unit-tested. The limit engine keeps an
 * in-process reserve ledger (serialised through a promise queue), writes
 * `limit_events` for warn/block/confirm/raise/deny, and broadcasts `limit:state`.
 */
import type { MarlDatabase } from './db'
import { createRepositories, type Repositories } from './db/repositories'
import { getSetting, setSetting } from './settings'
import { broadcastToAll } from '../main/window'
import { logger } from '../main/logger'
import { AppError } from './errors'
import { IPC_CHANNELS } from '@shared/ipc'
import type { UsageLog } from '@shared/types'
import type {
  DashboardAnomaly,
  DashboardBar,
  DashboardBucket,
  DashboardData,
  DashboardKpi,
  DashboardRange,
  DashboardRecent,
  DashboardSlice,
  LimitCheckInput,
  LimitCheckResult,
  LimitDecision,
  LimitProgressInput,
  LimitState,
} from '@shared/dashboard'

const RANGE_DAYS: Record<DashboardRange, number | null> = {
  today: 1,
  '7d': 7,
  '30d': 30,
  all: null,
}

export const LIMIT_WARN_PERCENT = 90
export const LIMIT_BLOCK_PERCENT = 95
/** One manually confirmed request may overshoot its estimate by 50%. */
export const LIMIT_SINGLE_PASS_MULTIPLIER = 1.5

export function resolveRange(raw: unknown): DashboardRange {
  return raw === '7d' || raw === '30d' || raw === 'all' || raw === 'today' ? raw : 'today'
}

/** Inclusive local-day start for a range, or '' for all-time. */
export function rangeStartIso(range: DashboardRange, now = new Date()): string {
  const days = RANGE_DAYS[range]
  if (days === null) return ''
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  if (days > 1) start.setDate(start.getDate() - (days - 1))
  return start.toISOString()
}

export function filterByRange(
  logs: UsageLog[],
  range: DashboardRange,
  now = new Date(),
): UsageLog[] {
  const start = rangeStartIso(range, now)
  if (!start) return logs.slice()
  return logs.filter((log) => log.ts >= start)
}

function emptyKpi(): DashboardKpi {
  return {
    tokensIn: 0,
    tokensOut: 0,
    tokensTotal: 0,
    costUsd: 0,
    requests: 0,
    messages: 0,
    tasks: 0,
    avgTtftMs: 0,
    activeModels: 0,
  }
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + (Number.isFinite(value) ? value : 0), 0)
}

function round(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000
}

function dayKey(ts: string): string {
  const date = new Date(ts)
  if (Number.isNaN(date.getTime())) return ts.slice(0, 10)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function hourKey(ts: string): number {
  const date = new Date(ts)
  return Number.isNaN(date.getTime()) ? 0 : date.getHours()
}

export interface DashboardService {
  getDashboard(rangeInput?: unknown): DashboardData
  getLimitState(): LimitState
  /** Reserve tokens before a request starts. Synchronous, so concurrent sends serialise. */
  checkLimit(input: LimitCheckInput): LimitCheckResult
  /** Re-check an in-flight stream without adding another reservation. */
  checkProgress(input: LimitProgressInput): LimitCheckResult
  /** Release a run's reservation once the request has settled. */
  settleLimit(reservationId: string, roomId?: string): LimitState
  confirmLimit(input: LimitCheckInput): LimitDecision
  raiseLimit(limitValue: number): LimitState
  cancelRequest(roomId: string, reservationId?: string): void
  onLimitChanged(listener: (state: LimitState) => void): () => void
}

export interface DashboardServiceOptions {
  db: MarlDatabase
  emit?: (channel: string, payload: unknown) => void
  repos?: Repositories
}

export function createDashboardService(options: DashboardServiceOptions): DashboardService {
  const repos = options.repos ?? createRepositories(options.db)
  const emit = options.emit ?? ((channel, payload) => broadcastToAll(channel, payload))
  const listeners = new Set<(state: LimitState) => void>()
  /** reservationId -> tokens reserved by an in-flight request. */
  const reserves = new Map<string, number>()
  /** reservationId -> granted tokens for a user-confirmed single pass. */
  const confirmed = new Map<string, number>()
  /** reservationIds already reported as hard-blocked (prevents event spam). */
  const blocked = new Set<string>()
  /** Rooms waiting on a confirmation dialog; drives the UI's paused badge. */
  const pendingRooms = new Set<string>()
  /** Last blocked estimate per room, so the renderer can confirm without runId. */
  const pendingRequests = new Map<string, { estimatedTokens: number; maxTokens: number }>()

  const reservationKey = (input: { roomId: string; reservationId?: string }): string =>
    input.reservationId || input.roomId

  const totalReserved = (): number => sum([...reserves.values()])

  function safeEmit(channel: string, payload: unknown): void {
    try {
      emit(channel, payload)
    } catch (error) {
      logger.warn('dashboard broadcast failed', { channel, error })
    }
  }

  function readNumber(key: string, fallback: number): number {
    const parsed = Number(getSetting(key))
    return Number.isFinite(parsed) ? parsed : fallback
  }

  function periodUsedTokens(period: LimitState['period'], now = new Date()): number {
    const logs = repos.usageLogs.listAll()
    let start = ''
    if (period === 'day') start = rangeStartIso('today', now)
    else if (period === 'month') {
      const monthStart = new Date(now)
      monthStart.setDate(1)
      monthStart.setHours(0, 0, 0, 0)
      start = monthStart.toISOString()
    }
    return sum(
      logs.filter((log) => !start || log.ts >= start).map((log) => log.tokens_in + log.tokens_out),
    )
  }

  function getLimitState(): LimitState {
    const enabled = readNumber('tokenLimitEnabled', 0) === 1
    const periodRaw = getSetting('tokenLimitPeriod')
    const period: LimitState['period'] =
      periodRaw === 'month' || periodRaw === 'total' ? periodRaw : 'day'
    const limitValue = Math.max(0, Math.floor(readNumber('tokenLimitValue', 0)))
    const usedTokens = periodUsedTokens(period)
    if (!enabled || limitValue <= 0) {
      return {
        enabled: false,
        period,
        limitValue,
        usedTokens,
        remainingTokens: null,
        percent: 0,
        status: 'off',
        pendingConfirmation: pendingRooms.size > 0,
      }
    }
    const percent = round((usedTokens / limitValue) * 100)
    const status: LimitState['status'] =
      pendingRooms.size > 0 || percent >= LIMIT_BLOCK_PERCENT
        ? 'block'
        : percent >= LIMIT_WARN_PERCENT
          ? 'warn'
          : 'normal'
    return {
      enabled: true,
      period,
      limitValue,
      usedTokens,
      remainingTokens: Math.max(0, limitValue - usedTokens),
      percent,
      status,
      pendingConfirmation: pendingRooms.size > 0,
    }
  }

  function publishState(state: LimitState): void {
    safeEmit(IPC_CHANNELS.limitState, state)
    for (const listener of listeners) listener(state)
  }

  function logEvent(
    kind: 'warn' | 'block' | 'confirm' | 'raise' | 'deny',
    roomId: string | null,
    state: LimitState,
    grantedTokens: number,
    note?: string,
  ): void {
    repos.limitEvents.create({
      kind,
      room_id: roomId,
      used_at_ts: state.usedTokens,
      limit_value: state.limitValue,
      granted_tokens: grantedTokens,
      note: note ?? null,
    })
  }

  /** Synchronous check-and-reserve: concurrent sends cannot both cross the balance. */
  function checkLimit(input: LimitCheckInput): LimitCheckResult {
    const state = getLimitState()
    if (!state.enabled) return { kind: 'allow', state }
    const key = reservationKey(input)
    // A room-level confirmation belongs to the next run in that room.
    const roomGrant = confirmed.get(input.roomId)
    if (roomGrant !== undefined && key !== input.roomId) {
      confirmed.delete(input.roomId)
      confirmed.set(key, roomGrant)
      reserves.delete(input.roomId)
      reserves.set(key, roomGrant)
    }
    if (confirmed.has(key)) return { kind: 'allow', state: getLimitState() }
    const estimate = Math.max(0, Math.floor(input.estimatedTokens + input.maxTokens))
    const projected = state.usedTokens + totalReserved() + estimate
    const percent = round((projected / state.limitValue) * 100)
    const next: LimitState = {
      ...state,
      percent,
      remainingTokens: Math.max(0, state.limitValue - projected),
      status: percent >= LIMIT_BLOCK_PERCENT ? 'block' : 'warn',
      pendingConfirmation: true,
    }
    if (percent >= LIMIT_BLOCK_PERCENT && !confirmed.has(key)) {
      if (!blocked.has(key)) {
        logEvent('block', input.roomId, next, estimate)
        blocked.add(key)
      }
      pendingRooms.add(input.roomId)
      pendingRequests.set(input.roomId, {
        estimatedTokens: input.estimatedTokens,
        maxTokens: input.maxTokens,
      })
      publishState(next)
      return { kind: 'block', state: next }
    }
    if (percent >= LIMIT_WARN_PERCENT && !confirmed.has(key)) {
      logEvent('warn', input.roomId, next, estimate)
      pendingRooms.add(input.roomId)
      pendingRequests.set(input.roomId, {
        estimatedTokens: input.estimatedTokens,
        maxTokens: input.maxTokens,
      })
      publishState(next)
      return { kind: 'confirm', state: next }
    }
    reserves.set(key, estimate)
    publishState(getLimitState())
    return { kind: 'allow', state: getLimitState() }
  }

  /** Re-evaluate an in-flight stream every N chunks without reserving again. */
  function checkProgress(input: LimitProgressInput): LimitCheckResult {
    const state = getLimitState()
    if (!state.enabled) return { kind: 'allow', state }
    const key = reservationKey(input)
    const granted = confirmed.get(key)
    const actual = Math.max(0, Math.floor(input.actualTokens))
    // A confirmed single pass is still bounded by its 1.5x grant.
    if (granted !== undefined && actual > granted) {
      if (!blocked.has(key)) {
        logEvent(
          'block',
          input.roomId,
          state,
          actual,
          'confirmed request exceeded single-pass grant',
        )
        blocked.add(key)
      }
      pendingRooms.add(input.roomId)
      publishState(getLimitState())
      return { kind: 'block', state: getLimitState() }
    }
    if (granted !== undefined) return { kind: 'allow', state }
    const projected = state.usedTokens + totalReserved() + actual
    const percent = round((projected / state.limitValue) * 100)
    if (percent >= LIMIT_BLOCK_PERCENT) {
      if (!blocked.has(key)) {
        logEvent('block', input.roomId, state, actual, 'streaming progress crossed hard stop')
        blocked.add(key)
      }
      pendingRooms.add(input.roomId)
      publishState(getLimitState())
      return { kind: 'block', state: getLimitState() }
    }
    if (percent >= LIMIT_WARN_PERCENT) return { kind: 'confirm', state }
    return { kind: 'allow', state }
  }

  function settleLimit(reservationId: string, roomId?: string): LimitState {
    reserves.delete(reservationId)
    confirmed.delete(reservationId)
    blocked.delete(reservationId)
    if (roomId) pendingRooms.delete(roomId)
    publishState(getLimitState())
    return getLimitState()
  }

  function confirmLimit(input: LimitCheckInput): LimitDecision {
    const key = reservationKey(input)
    const pending = pendingRequests.get(input.roomId)
    const estimate =
      input.estimatedTokens + input.maxTokens > 0
        ? input.estimatedTokens + input.maxTokens
        : (pending?.estimatedTokens ?? 0) + (pending?.maxTokens ?? 0)
    const grantedTokens = Math.max(0, Math.ceil(estimate * LIMIT_SINGLE_PASS_MULTIPLIER))
    confirmed.set(key, grantedTokens)
    blocked.delete(key)
    pendingRequests.delete(input.roomId)
    pendingRooms.delete(input.roomId)
    reserves.set(key, grantedTokens)
    const state = getLimitState()
    logEvent('confirm', input.roomId, state, grantedTokens, 'user confirmed one request')
    publishState(state)
    return { roomId: input.roomId, grantedTokens, state }
  }

  function raiseLimit(limitValue: number): LimitState {
    const value = Math.floor(Number(limitValue))
    if (!Number.isFinite(value) || value <= 0) {
      throw new AppError('INVALID_ARGUMENT', 'limit must be positive')
    }
    const current = getLimitState()
    const nextValue = Math.max(value, current.usedTokens + totalReserved())
    const next = { ...current, limitValue: nextValue }
    logEvent('raise', null, next, 0, `limit raised from ${current.limitValue} to ${nextValue}`)
    try {
      setSetting('tokenLimitValue', String(nextValue))
      setSetting('tokenLimitEnabled', '1')
    } catch (error) {
      logger.warn('failed to persist raised limit', { error })
    }
    pendingRooms.clear()
    pendingRequests.clear()
    publishState(getLimitState())
    return getLimitState()
  }

  function cancelRequest(roomId: string, reservationId?: string): void {
    if (reservationId) {
      reserves.delete(reservationId)
      confirmed.delete(reservationId)
      blocked.delete(reservationId)
    } else {
      for (const key of [...reserves.keys()]) {
        if (key === roomId) reserves.delete(key)
      }
    }
    pendingRooms.delete(roomId)
    pendingRequests.delete(roomId)
    confirmed.delete(roomId)
    publishState(getLimitState())
  }

  function getDashboard(rangeInput?: unknown): DashboardData {
    const range = resolveRange(rangeInput)
    const logs = filterByRange(repos.usageLogs.listAll(), range)
    const kpi = emptyKpi()
    const dailyMap = new Map<string, DashboardBucket>()
    const sliceMaps: Record<'model' | 'position' | 'room' | 'kind', Map<string, DashboardSlice>> = {
      model: new Map(),
      position: new Map(),
      room: new Map(),
      kind: new Map(),
    }
    const ttftMap = new Map<string, { total: number; count: number; label: string }>()
    const outputMap = new Map<string, { total: number; label: string }>()
    const hourly: DashboardBar[] = Array.from({ length: 24 }, (_, index) => ({
      key: String(index),
      label: String(index).padStart(2, '0'),
      value: 0,
    }))
    const anomalies: DashboardAnomaly[] = []
    const modelIds = new Set<string>()

    const labelFor = (kind: keyof typeof sliceMaps, key: string): string => {
      if (kind === 'model') return repos.models.get(key)?.display_name ?? key
      if (kind === 'room') return repos.rooms.get(key)?.name ?? key
      if (kind === 'position') {
        const member = repos.members.get(key)
        if (member) return repos.positions.get(member.position_id)?.name_raw ?? member.name
        return key
      }
      return key
    }

    function addSlice(
      kind: keyof typeof sliceMaps,
      key: string,
      tokens: number,
      cost: number,
    ): void {
      const map = sliceMaps[kind]
      const existing = map.get(key) ?? {
        key,
        label: labelFor(kind, key),
        tokens: 0,
        costUsd: 0,
        requests: 0,
      }
      existing.tokens += tokens
      existing.costUsd = round(existing.costUsd + cost)
      existing.requests += 1
      map.set(key, existing)
    }

    for (const log of logs) {
      const tokens = log.tokens_in + log.tokens_out
      kpi.tokensIn += log.tokens_in
      kpi.tokensOut += log.tokens_out
      kpi.costUsd = round(kpi.costUsd + log.cost_usd)
      kpi.requests += 1
      if (log.model_id) modelIds.add(log.model_id)

      const day = dayKey(log.ts)
      const bucket = dailyMap.get(day) ?? {
        label: day,
        tokensIn: 0,
        tokensOut: 0,
        costUsd: 0,
        requests: 0,
      }
      bucket.tokensIn += log.tokens_in
      bucket.tokensOut += log.tokens_out
      bucket.costUsd = round(bucket.costUsd + log.cost_usd)
      bucket.requests += 1
      dailyMap.set(day, bucket)

      const modelKey = log.model_id ?? 'unknown'
      addSlice('model', modelKey, tokens, log.cost_usd)
      addSlice('kind', log.kind, tokens, log.cost_usd)
      if (log.room_id) addSlice('room', log.room_id, tokens, log.cost_usd)
      if (log.member_id) {
        const member = repos.members.get(log.member_id)
        if (member) addSlice('position', member.position_id, tokens, log.cost_usd)
      }

      if (log.ok === 1 && log.ttft_ms > 0) {
        const ttft = ttftMap.get(modelKey) ?? {
          total: 0,
          count: 0,
          label: labelFor('model', modelKey),
        }
        ttft.total += log.ttft_ms
        ttft.count += 1
        ttftMap.set(modelKey, ttft)
      }
      const output = outputMap.get(modelKey) ?? { total: 0, label: labelFor('model', modelKey) }
      output.total += log.tokens_out
      outputMap.set(modelKey, output)
      hourly[hourKey(log.ts)]!.value += 1

      if (log.ok === 0 || log.error_code) {
        const roomId = log.room_id ?? ''
        anomalies.push({
          id: log.id,
          ts: log.ts,
          roomId,
          kind: log.kind,
          code: log.error_code ?? 'error',
          label: labelFor('room', roomId) || roomId,
          latencyMs: log.latency_ms,
        })
      }
    }
    kpi.tokensTotal = kpi.tokensIn + kpi.tokensOut
    kpi.activeModels = modelIds.size
    kpi.messages = logs.filter((log) => log.kind === 'chat' || log.kind === 'secretary').length
    kpi.tasks = logs.filter((log) => log.kind === 'proactive').length
    const ttftValues = [...ttftMap.values()]
    kpi.avgTtftMs = ttftValues.length
      ? Math.round(
          sum(ttftValues.map((item) => item.total)) / sum(ttftValues.map((item) => item.count)),
        )
      : 0

    const recentIds = new Map<string, UsageLog>()
    for (const log of logs) {
      if (log.room_id && !recentIds.has(log.room_id)) recentIds.set(log.room_id, log)
    }
    const recent: DashboardRecent[] = [...recentIds.values()]
      .sort((a, b) => (a.ts < b.ts ? 1 : -1))
      .slice(0, 12)
      .map((log) => {
        const logRoomId = log.room_id ?? ''
        const room = repos.rooms.get(logRoomId)
        const lastMessage = repos.messages
          .listByRoom(logRoomId)
          .filter((message) => message.content.trim())
          .at(-1)
        return {
          id: logRoomId,
          roomId: logRoomId,
          roomName: room?.name ?? logRoomId,
          roomType: room?.type === 'team' ? 'team' : 'direct',
          preview: lastMessage?.content.slice(0, 120) ?? '',
          ts: log.ts,
          tokens: log.tokens_in + log.tokens_out,
          costUsd: log.cost_usd,
        }
      })

    const toSlices = (map: Map<string, DashboardSlice>): DashboardSlice[] =>
      [...map.values()].sort((a, b) => b.tokens - a.tokens)

    return {
      range,
      kpi,
      daily: [...dailyMap.values()].sort((a, b) => (a.label < b.label ? -1 : 1)),
      byModel: toSlices(sliceMaps.model),
      byPosition: toSlices(sliceMaps.position),
      byRoom: toSlices(sliceMaps.room),
      byKind: toSlices(sliceMaps.kind),
      ttftByModel: [...ttftMap.values()]
        .map((item) => ({
          key: item.label,
          label: item.label,
          value: Math.round(item.total / Math.max(1, item.count)),
        }))
        .sort((a, b) => b.value - a.value),
      outputByModel: [...outputMap.values()]
        .map((item) => ({ key: item.label, label: item.label, value: item.total }))
        .sort((a, b) => b.value - a.value),
      hourlyActivity: hourly,
      topCost: toSlices(sliceMaps.model)
        .sort((a, b) => b.costUsd - a.costUsd)
        .slice(0, 8),
      recent,
      anomalies: anomalies.sort((a, b) => (a.ts < b.ts ? 1 : -1)).slice(0, 20),
      updatedAt: logs.at(-1)?.ts ?? null,
    }
  }

  return {
    getDashboard,
    getLimitState,
    checkLimit,
    checkProgress,
    settleLimit,
    confirmLimit,
    raiseLimit,
    cancelRequest,
    onLimitChanged(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

let singleton: DashboardService | null = null

export function initDashboardService(db: MarlDatabase): void {
  singleton = createDashboardService({ db })
}

export function getDashboardService(): DashboardService {
  if (!singleton) throw new Error('dashboard service not initialised')
  return singleton
}
