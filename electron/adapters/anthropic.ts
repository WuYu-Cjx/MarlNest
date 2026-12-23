/**
 * Anthropic Messages API adapter (S19).
 *
 * - `system` is a top-level field, not a message.
 * - Images map to `image` content blocks with base64 sources.
 * - Extended thinking: `thinking_delta` -> thinking chunks; enabled only when
 *   the request asks for it and `max_tokens` leaves room for a budget.
 * - `tool_use` blocks stream their JSON arguments in `input_json_delta` and
 *   are emitted complete on `content_block_stop`.
 */
import { LlmError, classifyHttpStatus } from './errors'
import { estimateMessagesTokens, estimateTokens } from './estimate'
import { fetchWithRetry, resolveHttpContext } from './http'
import { parseSseJson, readSse } from './sse'
import type {
  AdapterOptions,
  ChatMessage,
  ChatRequest,
  Chunk,
  FinishReason,
  LlmAdapter,
} from './types'

const ANTHROPIC_VERSION = '2023-06-01'
const DEFAULT_MAX_TOKENS = 4096
const THINKING_BUDGET = 1024
const EFFORT_BUDGETS = { 1: 1024, 2: 2048, 3: 3072 } as const

interface AnthropicContentBlock {
  type: string
  text?: string
  source?: { type: 'base64'; media_type: string; data: string }
  id?: string
  name?: string
  input?: unknown
}

interface AnthropicMessage {
  role: 'user' | 'assistant'
  content: Array<AnthropicContentBlock>
}

export function anthropicMessagesEndpoint(baseUrl: string): string {
  const base = baseUrl.replace(/\/+$/, '')
  if (base.endsWith('/messages')) return base
  if (/\/v\d+(?:beta)?$/.test(base)) return `${base}/messages`
  return `${base}/v1/messages`
}

export function mapAnthropicStop(reason: string | null | undefined): FinishReason {
  switch (reason) {
    case 'end_turn':
    case 'stop_sequence':
      return 'stop'
    case 'max_tokens':
    case 'model_context_window_exceeded':
      return 'length'
    case 'tool_use':
      return 'tool_call'
    case 'refusal':
      return 'content_filter'
    default:
      return reason ? 'unknown' : 'stop'
  }
}

function toContentBlocks(message: ChatMessage): AnthropicContentBlock[] {
  if (typeof message.content === 'string') {
    return message.content ? [{ type: 'text', text: message.content }] : []
  }
  const blocks: AnthropicContentBlock[] = []
  for (const part of message.content) {
    if (part.type === 'text') {
      if (part.text) blocks.push({ type: 'text', text: part.text })
    } else {
      blocks.push({
        type: 'image',
        source: { type: 'base64', media_type: part.mime, data: part.dataBase64 },
      })
    }
  }
  return blocks
}

/** Anthropic expects alternating roles; merge consecutive turns of one role. */
export function mapAnthropicMessages(messages: ChatMessage[]): AnthropicMessage[] {
  const out: AnthropicMessage[] = []
  for (const message of messages) {
    const blocks = toContentBlocks(message)
    if (blocks.length === 0) continue
    const last = out[out.length - 1]
    if (last && last.role === message.role) {
      last.content.push(...blocks)
    } else {
      out.push({ role: message.role, content: blocks })
    }
  }
  return out
}

function errorFromEvent(type: string | undefined, message: string | undefined): LlmError {
  const described = `${type ?? ''} ${message ?? ''}`
  switch (type) {
    case 'authentication_error':
    case 'permission_error':
      return new LlmError('invalid_key', `anthropic error: ${described}`)
    case 'rate_limit_error':
      return new LlmError('rate_limit', `anthropic error: ${described}`)
    case 'not_found_error':
      return new LlmError('model_not_found', `anthropic error: ${described}`)
    case 'overloaded_error':
    case 'api_error':
      return new LlmError('server', `anthropic error: ${described}`)
    case 'invalid_request_error':
      return new LlmError(classifyHttpStatus(400, described), `anthropic error: ${described}`)
    default:
      return new LlmError('unknown', `anthropic error: ${described}`)
  }
}

interface AnthropicStreamEvent {
  type?: string
  index?: number
  message?: { usage?: { input_tokens?: number; output_tokens?: number } }
  content_block?: AnthropicContentBlock
  delta?: {
    type?: string
    text?: string
    thinking?: string
    partial_json?: string
    stop_reason?: string | null
  }
  usage?: { input_tokens?: number; output_tokens?: number }
  error?: { type?: string; message?: string }
}

export function createAnthropicAdapter(options: AdapterOptions = {}): LlmAdapter {
  const ctx = resolveHttpContext(options)

  return {
    async *chat(request: ChatRequest): AsyncIterable<Chunk> {
      if (!request.baseUrl) throw new LlmError('bad_request', 'baseUrl is required')
      if (!request.apiKey) throw new LlmError('missing_key', 'anthropic requires an API key')

      const maxTokens = request.maxTokens ?? DEFAULT_MAX_TOKENS
      const budget =
        request.thinking === true && request.thinkingEffort
          ? (EFFORT_BUDGETS[request.thinkingEffort] ?? THINKING_BUDGET)
          : THINKING_BUDGET
      const thinkingEnabled = request.thinking === true && maxTokens >= budget + 1024

      const body: Record<string, unknown> = {
        model: request.model,
        max_tokens: maxTokens,
        messages: mapAnthropicMessages(request.messages),
        stream: true,
      }
      if (request.system) body.system = request.system
      if (request.temperature !== undefined && !thinkingEnabled)
        body.temperature = request.temperature
      if (thinkingEnabled) body.thinking = { type: 'enabled', budget_tokens: budget }
      if (request.tools && request.tools.length > 0) {
        body.tools = request.tools.map((tool) => ({
          name: tool.name,
          description: tool.description ?? '',
          input_schema: tool.parameters,
        }))
      }

      const response = await fetchWithRetry(
        anthropicMessagesEndpoint(request.baseUrl),
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'text/event-stream',
            'x-api-key': request.apiKey,
            'anthropic-version': ANTHROPIC_VERSION,
          },
          body: JSON.stringify(body),
        },
        ctx,
        request.signal,
      )
      if (!response.body) throw new LlmError('network', 'empty response body')

      let finishReason: FinishReason = 'unknown'
      let inputTokens: number | undefined
      let outputTokens: number | undefined
      let outputText = ''
      let thinkingText = ''
      const toolBlocks = new Map<number, { id: string; name: string; json: string }>()

      for await (const event of readSse(response.body)) {
        const data = event.data.trim()
        if (!data) continue
        const payload = parseSseJson(data) as AnthropicStreamEvent
        const type = payload.type ?? event.event

        if (type === 'error') {
          throw errorFromEvent(payload.error?.type, payload.error?.message)
        }
        if (type === 'message_start') {
          if (typeof payload.message?.usage?.input_tokens === 'number') {
            inputTokens = payload.message.usage.input_tokens
          }
          continue
        }
        if (type === 'content_block_start') {
          const block = payload.content_block
          const index = payload.index ?? 0
          if (block?.type === 'tool_use') {
            toolBlocks.set(index, {
              id: block.id ?? `tool_${index}`,
              name: block.name ?? '',
              json: '',
            })
          } else if (block?.type === 'text' && typeof block.text === 'string' && block.text) {
            outputText += block.text
            yield { type: 'text', text: block.text }
          }
          continue
        }
        if (type === 'content_block_delta') {
          const delta = payload.delta
          if (delta?.type === 'text_delta' && delta.text) {
            outputText += delta.text
            yield { type: 'text', text: delta.text }
          } else if (delta?.type === 'thinking_delta' && delta.thinking) {
            thinkingText += delta.thinking
            yield { type: 'thinking', text: delta.thinking }
          } else if (delta?.type === 'input_json_delta' && delta.partial_json !== undefined) {
            const block = toolBlocks.get(payload.index ?? 0)
            if (block) block.json += delta.partial_json
          }
          continue
        }
        if (type === 'content_block_stop') {
          const block = toolBlocks.get(payload.index ?? 0)
          if (block) {
            yield {
              type: 'tool_call',
              id: block.id,
              name: block.name,
              arguments: block.json || '{}',
            }
            toolBlocks.delete(payload.index ?? 0)
          }
          continue
        }
        if (type === 'message_delta') {
          if (typeof payload.usage?.output_tokens === 'number')
            outputTokens = payload.usage.output_tokens
          if (typeof payload.usage?.input_tokens === 'number' && inputTokens === undefined) {
            inputTokens = payload.usage.input_tokens
          }
          if (typeof payload.delta?.stop_reason === 'string') {
            finishReason = mapAnthropicStop(payload.delta.stop_reason)
          }
          continue
        }
        if (type === 'message_stop') break
      }

      if (typeof inputTokens === 'number' && typeof outputTokens === 'number') {
        yield { type: 'usage', inputTokens, outputTokens, estimated: false }
      } else {
        yield {
          type: 'usage',
          inputTokens: inputTokens ?? estimateMessagesTokens(request.messages, request.system),
          outputTokens: outputTokens ?? estimateTokens(outputText + thinkingText),
          estimated: true,
        }
      }
      yield { type: 'finish', reason: finishReason }
    },
  }
}
