/**
 * Pure redaction helpers used by the main-process logger. No Electron imports
 * so they can be unit-tested with plain Node.
 */
const SECRET_KEY_PATTERN =
  /^(api[_-]?key|apikey|authorization|token|secret|password|api[_-]?key[_-]?enc|x-api-key|x-goog-api-key)$/i
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi
const SECRET_ASSIGNMENT_PATTERN =
  /((?:api[_-]?key|authorization|token|secret|password|x-api-key|x-goog-api-key)\s*[:=]\s*["']?)([^\s"',}]+)/gi
const KNOWN_KEY_PATTERN = /\bsk-[A-Za-z0-9_-]{8,}\b/g
const GOOGLE_KEY_PATTERN = /\bAIza[0-9A-Za-z_-]{16,}\b/g

/** Mask anything that looks like a credential inside a plain string. */
export function redactText(text: string): string {
  return text
    .replace(BEARER_PATTERN, 'Bearer [REDACTED]')
    .replace(KNOWN_KEY_PATTERN, 'sk-[REDACTED]')
    .replace(GOOGLE_KEY_PATTERN, 'AIza[REDACTED]')
    .replace(SECRET_ASSIGNMENT_PATTERN, '$1[REDACTED]')
}

/** Recursively mask secret-looking object properties and inline credentials. */
export function redactValue(value: unknown, seen: WeakSet<object> = new WeakSet()): unknown {
  if (value === null || value === undefined) return value
  if (typeof value === 'string') return redactText(value)
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (typeof value === 'bigint') return value.toString()
  if (typeof value === 'function') return '[Function]'
  if (typeof value === 'symbol') return value.toString()
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactText(value.message),
      stack: redactText(value.stack ?? ''),
    }
  }
  if (typeof value === 'object') {
    if (seen.has(value)) return '[Circular]'
    seen.add(value)
    if (Array.isArray(value)) return value.map((item) => redactValue(item, seen))
    const output: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      output[key] = SECRET_KEY_PATTERN.test(key) ? '[REDACTED]' : redactValue(child, seen)
    }
    return output
  }
  return String(value)
}
