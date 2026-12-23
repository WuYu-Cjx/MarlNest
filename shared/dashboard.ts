/**
 * Dashboard aggregation + usage-limit view types (S46–S51). Pure types only.
 */
import type { UsageKind } from './types'

export type DashboardRange = 'today' | '7d' | '30d' | 'all'
export type DashboardDimension = 'model' | 'position' | 'room' | 'kind'

export interface DashboardKpi {
  tokensIn: number
  tokensOut: number
  tokensTotal: number
  costUsd: number
  requests: number
  messages: number
  tasks: number
  avgTtftMs: number
  activeModels: number
}

export interface DashboardBucket {
  label: string
  tokensIn: number
  tokensOut: number
  costUsd: number
  requests: number
}

export interface DashboardSlice {
  key: string
  label: string
  tokens: number
  costUsd: number
  requests: number
}

export interface DashboardBar {
  key: string
  label: string
  value: number
}

export interface DashboardAnomaly {
  id: string
  ts: string
  roomId: string
  kind: UsageKind
  code: string
  label: string
  latencyMs: number
}

export interface DashboardRecent {
  id: string
  roomId: string
  roomName: string
  roomType: 'direct' | 'team'
  preview: string
  ts: string
  tokens: number
  costUsd: number
}

export interface DashboardData {
  range: DashboardRange
  kpi: DashboardKpi
  daily: DashboardBucket[]
  byModel: DashboardSlice[]
  byPosition: DashboardSlice[]
  byRoom: DashboardSlice[]
  byKind: DashboardSlice[]
  ttftByModel: DashboardBar[]
  outputByModel: DashboardBar[]
  hourlyActivity: DashboardBar[]
  topCost: DashboardSlice[]
  recent: DashboardRecent[]
  anomalies: DashboardAnomaly[]
  updatedAt: string | null
}

export interface LimitState {
  enabled: boolean
  period: 'day' | 'month' | 'total'
  limitValue: number
  usedTokens: number
  remainingTokens: number | null
  percent: number
  status: 'off' | 'normal' | 'warn' | 'block'
  pendingConfirmation: boolean
}

export interface LimitCheckInput {
  roomId: string
  /** Run-scoped reservation key. Defaults to `roomId` when omitted. */
  reservationId?: string
  estimatedTokens: number
  maxTokens: number
}

export interface LimitProgressInput {
  roomId: string
  reservationId?: string
  /** Tokens emitted so far by the in-flight request. */
  actualTokens: number
}

export type LimitCheckResult =
  | { kind: 'allow'; state: LimitState }
  | { kind: 'warn'; state: LimitState }
  | { kind: 'block'; state: LimitState }
  | { kind: 'confirm'; state: LimitState }

export interface LimitDecision {
  roomId: string
  grantedTokens: number
  state: LimitState
}
