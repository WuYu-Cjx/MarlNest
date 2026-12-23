/**
 * Usage accounting service (S21).
 *
 * Every model request (chat, secretary, memory extraction, proactive task)
 * ends here: the cost is derived from the model's USD-per-1M-token prices,
 * the row is written to `usage_logs`, and `usage:new` is broadcast so the
 * dashboard and floating window can refresh live.
 */
import { IPC_CHANNELS } from '@shared/ipc'
import type { UsageLog, UsageKind } from '@shared/types'
import { computeCostUsd, type UsageRecordView } from '@shared/usage'
import { normalizeBreakdown, type ContextCategory } from '@shared/chat'
import { broadcastToAll } from '../main/window'
import { logger } from '../main/logger'
import type { MarlDatabase } from './db'
import { createRepositories, type Repositories } from './db/repositories'

export type UsageEmitter = (channel: string, payload: unknown) => void

export interface UsageRecordInput {
  roomId: string
  memberId?: string | null
  modelId?: string | null
  providerId?: string | null
  messageId?: string | null
  kind: UsageKind
  tokensIn: number
  tokensOut: number
  ttftMs: number
  latencyMs: number
  ok: boolean
  errorCode?: string | null
  /** Context composition captured with this request (S25). */
  context?: ContextCategory[] | null
}

export interface UsageService {
  /** Compute cost, persist a usage row and broadcast `usage:new`. */
  record(input: UsageRecordInput): UsageRecordView
}

export function toUsageRecordView(log: UsageLog): UsageRecordView {
  return {
    id: log.id,
    ts: log.ts,
    roomId: log.room_id ?? '',
    memberId: log.member_id,
    modelId: log.model_id,
    providerId: log.provider_id,
    messageId: log.message_id,
    kind: log.kind,
    tokensIn: log.tokens_in,
    tokensOut: log.tokens_out,
    costUsd: log.cost_usd,
    ttftMs: log.ttft_ms,
    latencyMs: log.latency_ms,
    ok: log.ok === 1,
    errorCode: log.error_code,
  }
}

function sanitizeCount(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.round(value))
}

export function createUsageService(
  db: MarlDatabase,
  options: { emit?: UsageEmitter; repos?: Repositories } = {},
): UsageService {
  const repos = options.repos ?? createRepositories(db)
  const emit: UsageEmitter =
    options.emit ?? ((channel, payload) => broadcastToAll(channel, payload))

  return {
    record(input: UsageRecordInput): UsageRecordView {
      const model = input.modelId ? repos.models.get(input.modelId) : undefined
      const tokensIn = sanitizeCount(input.tokensIn)
      const tokensOut = sanitizeCount(input.tokensOut)
      const costUsd = model
        ? computeCostUsd(tokensIn, tokensOut, model.price_in, model.price_out)
        : 0
      const contextJson = input.context
        ? JSON.stringify({ categories: normalizeBreakdown(categoryMap(input.context)) })
        : '{}'
      const log = repos.usageLogs.create({
        room_id: input.roomId,
        member_id: input.memberId ?? null,
        model_id: input.modelId ?? null,
        provider_id: input.providerId ?? model?.provider_id ?? null,
        message_id: input.messageId ?? null,
        kind: input.kind,
        tokens_in: tokensIn,
        tokens_out: tokensOut,
        cost_usd: costUsd,
        ttft_ms: sanitizeCount(input.ttftMs),
        latency_ms: sanitizeCount(input.latencyMs),
        ok: input.ok ? 1 : 0,
        error_code: input.errorCode ?? null,
        context_json: contextJson,
      })
      const view = toUsageRecordView(log)
      logger.debug('usage recorded', {
        id: view.id,
        kind: view.kind,
        tokensIn: view.tokensIn,
        tokensOut: view.tokensOut,
        costUsd: view.costUsd,
        ok: view.ok,
      })
      try {
        emit(IPC_CHANNELS.usageNew, view)
      } catch (error) {
        logger.warn('failed to broadcast usage:new', error)
      }
      return view
    },
  }
}

function categoryMap(
  categories: ContextCategory[],
): Partial<Record<ContextCategory['key'], { tokens: number; count: number }>> {
  const map: Partial<Record<ContextCategory['key'], { tokens: number; count: number }>> = {}
  for (const item of categories) {
    map[item.key] = { tokens: item.tokens, count: item.count }
  }
  return map
}

let singleton: UsageService | null = null

export function initUsageService(db: MarlDatabase): void {
  singleton = createUsageService(db)
}

export function getUsageService(): UsageService {
  if (!singleton) throw new Error('usage service not initialised')
  return singleton
}
