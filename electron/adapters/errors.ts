/**
 * LLM error classification (S20).
 *
 * Adapters throw `LlmError` with a stable code; raw upstream bodies are only
 * logged after redaction and are never handed to the renderer.
 */
import type { LlmErrorCode } from '@shared/providers'

export class LlmError extends Error {
  readonly code: LlmErrorCode
  readonly status?: number
  readonly retryAfterMs?: number

  constructor(
    code: LlmErrorCode,
    message: string,
    options: { status?: number; retryAfterMs?: number } = {},
  ) {
    super(message)
    this.name = 'LlmError'
    this.code = code
    this.status = options.status
    this.retryAfterMs = options.retryAfterMs
  }
}

export function isLlmError(value: unknown): value is LlmError {
  return value instanceof LlmError
}

const KEY_PATTERN =
  /api[\s_-]?key[\s_-]?(invalid|not\s+valid|incorrect|expired)|invalid[\s_-]?api[\s_-]?key|incorrect\s+api\s+key|unauthori[sz]ed|authentication[\s_-]?(error|failed)/i
const CONTENT_FILTER_PATTERN =
  /content[\s_-]?filter|content[\s_-]?policy|safety|moderation|prohibited|violat(es|ed|ion)/i

/** Classify a non-2xx HTTP response into a stable error code. */
export function classifyHttpStatus(status: number, body: string): LlmErrorCode {
  if (status === 401 || status === 403) return 'invalid_key'
  if (status === 429) return 'rate_limit'
  if (status === 408 || status === 504) return 'timeout'
  if (status === 404) return 'model_not_found'
  if (status === 400 || status === 422) {
    if (KEY_PATTERN.test(body)) return 'invalid_key'
    if (CONTENT_FILTER_PATTERN.test(body)) return 'content_filter'
    return 'bad_request'
  }
  if (status >= 500) return 'server'
  if (KEY_PATTERN.test(body)) return 'invalid_key'
  return 'unknown'
}

/** Parse a Retry-After header (seconds or HTTP date) into milliseconds. */
export function parseRetryAfter(
  value: string | null | undefined,
  now = Date.now(),
): number | undefined {
  if (!value) return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000
  const date = Date.parse(trimmed)
  if (Number.isNaN(date)) return undefined
  return Math.max(0, date - now)
}
