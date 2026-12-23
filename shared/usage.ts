/**
 * Usage accounting helpers + shared view types (S21).
 *
 * Pure functions only so both the main-process usage service and renderer
 * formatting (chat footers, ContextMeter, dashboard) agree on the same maths:
 *   cost_usd = (tokens_in * price_in + tokens_out * price_out) / 1_000_000
 * Prices are stored in USD per 1M tokens. `fxRate` is "units of currency per
 * 1 USD" and only applies when the display currency is not USD.
 */
import type { UsageKind } from './types'

export const USAGE_KINDS: readonly UsageKind[] = ['chat', 'secretary', 'memory', 'proactive']

/** Round to 6 decimals so summed costs never drift on float noise. */
export function roundUsd(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.round(value * 1_000_000) / 1_000_000
}

export function computeCostUsd(
  tokensIn: number,
  tokensOut: number,
  priceIn: number,
  priceOut: number,
): number {
  const input = Number.isFinite(tokensIn) ? Math.max(0, tokensIn) : 0
  const output = Number.isFinite(tokensOut) ? Math.max(0, tokensOut) : 0
  const pin = Number.isFinite(priceIn) ? Math.max(0, priceIn) : 0
  const pout = Number.isFinite(priceOut) ? Math.max(0, priceOut) : 0
  return roundUsd((input * pin + output * pout) / 1_000_000)
}

export function convertUsd(
  amountUsd: number,
  currency: string | null | undefined,
  fxRate: number | null | undefined,
): number {
  if (!Number.isFinite(amountUsd)) return 0
  const code = (currency ?? 'USD').toUpperCase()
  if (code === 'USD') return amountUsd
  const rate = typeof fxRate === 'number' && Number.isFinite(fxRate) && fxRate > 0 ? fxRate : 1
  return amountUsd * rate
}

export interface CostFormatOptions {
  currency?: string | null
  fxRate?: number | null
  locale?: string
}

/** Display an amount stored in USD using the user's currency and locale. */
export function formatCost(amountUsd: number, options: CostFormatOptions = {}): string {
  const currency = (options.currency ?? 'USD').toUpperCase()
  const value = convertUsd(amountUsd, currency, options.fxRate)
  if (!Number.isFinite(value)) return formatCost(0, options)
  const abs = Math.abs(value)
  let digits = 2
  if (abs > 0 && abs < 0.01) digits = 6
  else if (abs > 0 && abs < 1) digits = 4
  try {
    return new Intl.NumberFormat(options.locale ?? 'en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value)
  } catch {
    return `${currency} ${value.toFixed(digits)}`
  }
}

/** `128000` -> `128K`, `42100` -> `42.1K`, `999` -> `999`. */
export function formatCompactTokens(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0'
  if (value >= 1_000_000_000) return `${trimZero(value / 1_000_000_000)}B`
  if (value >= 1_000_000) return `${trimZero(value / 1_000_000)}M`
  if (value >= 1_000) return `${trimZero(value / 1_000)}K`
  return String(Math.round(value))
}

function trimZero(value: number): string {
  return Number(value.toFixed(1)).toString()
}

export function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0ms'
  if (ms < 1000) return `${Math.round(ms)}ms`
  const seconds = ms / 1000
  if (seconds < 60) return `${Number(seconds.toFixed(2))}s`
  const minutes = Math.floor(seconds / 60)
  const rest = Math.round(seconds % 60)
  return `${minutes}m${String(rest).padStart(2, '0')}s`
}

/** camelCase record emitted on `usage:new` (never carries secrets). */
export interface UsageRecordView {
  id: string
  ts: string
  roomId: string
  memberId: string | null
  modelId: string | null
  providerId: string | null
  messageId: string | null
  kind: UsageKind
  tokensIn: number
  tokensOut: number
  costUsd: number
  ttftMs: number
  latencyMs: number
  ok: boolean
  errorCode: string | null
}
