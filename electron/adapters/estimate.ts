/**
 * Token estimation fallback (S18).
 *
 * Only used when an upstream response omits usage. Approximate by design:
 * CJK characters count as one token each, everything else as one token per
 * four characters. Callers must flag the result as `estimated`.
 */
import type { ChatMessage } from './types'

const CJK_PATTERN = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/g

export function estimateTokens(text: string): number {
  if (!text) return 0
  const cjk = (text.match(CJK_PATTERN) ?? []).length
  const rest = text.length - cjk
  return Math.max(1, cjk + Math.ceil(rest / 4))
}

export function estimateMessagesTokens(messages: ChatMessage[], system?: string): number {
  let total = system ? estimateTokens(system) : 0
  for (const message of messages) {
    if (typeof message.content === 'string') {
      total += estimateTokens(message.content)
    } else {
      for (const part of message.content) {
        // Images are billed by the provider; a flat 256 tokens keeps the
        // fallback from pretending to know vision pricing.
        total += part.type === 'text' ? estimateTokens(part.text) : 256
      }
    }
  }
  return total
}
