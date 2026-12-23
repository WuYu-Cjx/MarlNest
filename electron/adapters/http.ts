/**
 * HTTP transport shared by every adapter (S18/S20).
 *
 * - 429 is retried with exponential backoff, twice by default; `Retry-After`
 *   wins when present.
 * - The timeout only covers waiting for response headers, so long streams are
 *   never cut off mid-answer; callers may still abort via their own signal.
 * - Every failure becomes an `LlmError` with a stable code; upstream bodies
 *   stay in the error message (logged after redaction) and never reach the UI.
 */
import { LlmError, classifyHttpStatus, parseRetryAfter } from './errors'
import {
  DEFAULT_MAX_RETRIES,
  DEFAULT_TIMEOUT_MS,
  defaultRetryDelayMs,
  type AdapterOptions,
} from './types'

export interface HttpContext {
  fetchImpl: typeof fetch
  maxRetries: number
  retryDelayMs: (attempt: number, retryAfterMs: number | undefined) => number
  timeoutMs: number
}

export function resolveHttpContext(options: AdapterOptions = {}): HttpContext {
  return {
    fetchImpl: options.fetchImpl ?? ((input, init) => fetch(input, init)),
    maxRetries: options.maxRetries ?? DEFAULT_MAX_RETRIES,
    retryDelayMs: options.retryDelayMs ?? defaultRetryDelayMs,
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new LlmError('aborted', 'request aborted'))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = (): void => {
      clearTimeout(timer)
      reject(new LlmError('aborted', 'request aborted'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  ctx: HttpContext,
  signal?: AbortSignal,
): Promise<Response> {
  const maxAttempts = Math.max(0, ctx.maxRetries) + 1
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (signal?.aborted) throw new LlmError('aborted', 'request aborted')
    const controller = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, ctx.timeoutMs)
    const onAbort = (): void => controller.abort()
    signal?.addEventListener('abort', onAbort, { once: true })

    let response: Response
    try {
      response = await ctx.fetchImpl(url, { ...init, signal: controller.signal })
    } catch (error) {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      if (error instanceof LlmError) throw error
      if (signal?.aborted) throw new LlmError('aborted', 'request aborted')
      if (timedOut) throw new LlmError('timeout', 'request timed out')
      const name = error instanceof Error ? error.name : ''
      if (name === 'AbortError') throw new LlmError('timeout', 'request timed out')
      throw new LlmError('network', error instanceof Error ? error.message : 'network error')
    }
    // Headers are in: stop the header timer, but keep abort wired to the
    // caller's signal so a stream can still be cancelled mid-body.
    clearTimeout(timer)

    if (response.ok) return response

    let body = ''
    try {
      body = await response.text()
    } catch {
      body = ''
    }
    const retryAfterMs = parseRetryAfter(response.headers.get('retry-after'))
    const code = classifyHttpStatus(response.status, body)

    if (response.status === 429 && attempt < maxAttempts - 1) {
      const delay = ctx.retryDelayMs(attempt, retryAfterMs)
      await sleep(delay, signal)
      continue
    }
    const suffix = code === 'rate_limit' ? ` after ${attempt + 1} attempts` : ''
    throw new LlmError(code, `HTTP ${response.status}${suffix}: ${body.slice(0, 400)}`, {
      status: response.status,
      retryAfterMs,
    })
  }
  throw new LlmError('rate_limit', 'rate limited')
}

/** Read an error body without throwing. */
export async function readBodySafely(response: Response): Promise<string> {
  try {
    return await response.text()
  } catch {
    return ''
  }
}
