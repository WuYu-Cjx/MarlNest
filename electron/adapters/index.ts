/**
 * Adapter factory (S18/S19).
 *
 * Anthropic and Gemini have dedicated adapters; every other kind speaks the
 * OpenAI chat-completions protocol.
 */
import type { ProviderKind } from '@shared/providers'
import { createAnthropicAdapter } from './anthropic'
import { createGeminiAdapter } from './gemini'
import { createOpenAiAdapter } from './openai'
import type { AdapterOptions, LlmAdapter } from './types'

export function createAdapter(kind: ProviderKind, options: AdapterOptions = {}): LlmAdapter {
  switch (kind) {
    case 'anthropic':
      return createAnthropicAdapter(options)
    case 'gemini':
      return createGeminiAdapter(options)
    default:
      return createOpenAiAdapter(options)
  }
}

export * from './types'
export { LlmError, classifyHttpStatus, parseRetryAfter } from './errors'
export { SseParser, readSse } from './sse'
export { estimateTokens, estimateMessagesTokens } from './estimate'
