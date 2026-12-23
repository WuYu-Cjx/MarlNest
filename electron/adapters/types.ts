/**
 * Adapter contracts (S18).
 *
 * Every provider is normalised to one streaming interface:
 * `chat(request) -> AsyncIterable<Chunk>` where a chunk is a text delta, a
 * thinking delta, a tool call, a usage report, or the terminal finish marker.
 * No provider-specific shapes leave this folder.
 */

import type { ThinkingEffort } from '@shared/chat'

export type ChatRole = 'user' | 'assistant'

export interface TextPart {
  type: 'text'
  text: string
}

export interface ImagePart {
  type: 'image'
  mime: string
  dataBase64: string
}

export type ContentPart = TextPart | ImagePart

export interface ChatMessage {
  role: ChatRole
  content: string | ContentPart[]
}

export interface ChatTool {
  name: string
  description?: string
  /** JSON Schema for the tool arguments. */
  parameters: Record<string, unknown>
}

export interface ChatRequest {
  model: string
  baseUrl: string
  apiKey?: string
  system?: string
  messages: ChatMessage[]
  tools?: ChatTool[]
  maxTokens?: number
  temperature?: number
  /** Ask providers that support explicit reasoning to surface it. */
  thinking?: boolean
  /** Provider-specific effort when reasoning is forced; 0 means default. */
  thinkingEffort?: ThinkingEffort
  signal?: AbortSignal
}

export type FinishReason = 'stop' | 'length' | 'content_filter' | 'tool_call' | 'error' | 'unknown'

export type Chunk =
  | { type: 'text'; text: string }
  | { type: 'thinking'; text: string }
  | { type: 'usage'; inputTokens: number; outputTokens: number; estimated: boolean }
  | { type: 'tool_call'; id: string; name: string; arguments: string }
  | { type: 'finish'; reason: FinishReason }

export interface LlmAdapter {
  chat(request: ChatRequest): AsyncIterable<Chunk>
}

/** Injectable collaborators so adapter tests can point at a local server. */
export interface AdapterOptions {
  fetchImpl?: typeof fetch
  /** Delay before retry `attempt` (0-based). Defaults to exponential backoff. */
  retryDelayMs?: (attempt: number, retryAfterMs: number | undefined) => number
  /** Maximum retries on HTTP 429 (total attempts = maxRetries + 1). */
  maxRetries?: number
  /** Abort if response headers do not arrive within this many ms. */
  timeoutMs?: number
}

export const DEFAULT_MAX_RETRIES = 2
export const DEFAULT_TIMEOUT_MS = 60_000

export function defaultRetryDelayMs(attempt: number, retryAfterMs: number | undefined): number {
  if (typeof retryAfterMs === 'number' && retryAfterMs >= 0) return Math.min(retryAfterMs, 10_000)
  return Math.min(800 * 2 ** attempt, 8_000)
}

/** Join a base URL and a path without doubling slashes. */
export function joinUrl(base: string, path: string): string {
  const trimmedBase = base.replace(/\/+$/, '')
  const trimmedPath = path.replace(/^\/+/, '')
  return `${trimmedBase}/${trimmedPath}`
}
