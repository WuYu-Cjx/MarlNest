/**
 * OpenAI-compatible adapter (S18).
 *
 * One implementation covers OpenAI, OpenRouter, DeepSeek, Qwen, GLM, Kimi,
 * Doubao, MiniMax, SiliconFlow, xAI, Ollama and any custom compatible gateway.
 * Normalises `reasoning_content` / `reasoning` into thinking chunks, parses
 * usage (falling back to estimation), accumulates streamed tool calls, and
 * tolerates gateways that answer with plain JSON instead of SSE.
 */
import { LlmError, classifyHttpStatus } from './errors'
import { estimateMessagesTokens, estimateTokens } from './estimate'
import { fetchWithRetry, resolveHttpContext } from './http'
import { parseSseJson, readSse } from './sse'
import {
  joinUrl,
  type AdapterOptions,
  type ChatMessage,
  type ChatRequest,
  type Chunk,
  type FinishReason,
  type LlmAdapter,
} from './types'

interface OpenAiContentPart {
  type: 'text' | 'image_url'
  text?: string
  image_url?: { url: string }
}

interface OpenAiMessage {
  role: 'system' | 'user' | 'assistant'
  content: string | OpenAiContentPart[]
}

interface OpenAiUsage {
  prompt_tokens?: number
  completion_tokens?: number
  input_tokens?: number
  output_tokens?: number
}

interface OpenAiChoiceDelta {
  content?: unknown
  reasoning_content?: unknown
  reasoning?: unknown
  tool_calls?: Array<{
    index?: number
    id?: string
    function?: { name?: string; arguments?: string }
  }>
}

interface OpenAiStreamChunk {
  choices?: Array<{
    delta?: OpenAiChoiceDelta
    finish_reason?: string | null
    message?: OpenAiChoiceDelta
  }>
  usage?: OpenAiUsage | null
  error?: { message?: string; code?: string | number; type?: string }
}

function mapMessages(system: string | undefined, messages: ChatMessage[]): OpenAiMessage[] {
  const out: OpenAiMessage[] = []
  if (system) out.push({ role: 'system', content: system })
  for (const message of messages) {
    if (typeof message.content === 'string') {
      out.push({ role: message.role, content: message.content })
      continue
    }
    const parts: OpenAiContentPart[] = []
    for (const part of message.content) {
      if (part.type === 'text') parts.push({ type: 'text', text: part.text })
      else {
        parts.push({
          type: 'image_url',
          image_url: { url: `data:${part.mime};base64,${part.dataBase64}` },
        })
      }
    }
    out.push({ role: message.role, content: parts })
  }
  return out
}

function extractText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  let text = ''
  for (const part of content) {
    if (part && typeof part === 'object') {
      const item = part as { type?: unknown; text?: unknown }
      if (typeof item.text === 'string' && (item.type === 'text' || item.type === 'output_text')) {
        text += item.text
      }
    }
  }
  return text
}

export function mapOpenAiFinish(reason: string | null | undefined): FinishReason {
  switch (reason) {
    case 'stop':
      return 'stop'
    case 'length':
      return 'length'
    case 'content_filter':
      return 'content_filter'
    case 'tool_calls':
    case 'function_call':
      return 'tool_call'
    default:
      return reason ? 'unknown' : 'stop'
  }
}

function usageNumbers(
  usage: OpenAiUsage | null | undefined,
): { input: number; output: number } | null {
  if (!usage || typeof usage !== 'object') return null
  const input = usage.prompt_tokens ?? usage.input_tokens
  const output = usage.completion_tokens ?? usage.output_tokens
  if (typeof input !== 'number' || typeof output !== 'number') return null
  if (!Number.isFinite(input) || !Number.isFinite(output)) return null
  return { input, output }
}

function upstreamError(payload: {
  error?: { message?: string; code?: string | number; type?: string }
}): LlmError {
  const described = `${payload.error?.code ?? ''} ${payload.error?.type ?? ''} ${payload.error?.message ?? ''}`
  const code = classifyHttpStatus(400, described)
  return new LlmError(code, `stream error: ${payload.error?.message ?? 'unknown'}`)
}

export function createOpenAiAdapter(options: AdapterOptions = {}): LlmAdapter {
  const ctx = resolveHttpContext(options)

  return {
    async *chat(request: ChatRequest): AsyncIterable<Chunk> {
      if (!request.baseUrl) throw new LlmError('bad_request', 'baseUrl is required')
      const endpoint = request.baseUrl.replace(/\/+$/, '').endsWith('/chat/completions')
        ? request.baseUrl
        : joinUrl(request.baseUrl, 'chat/completions')

      const headers: Record<string, string> = {
        'content-type': 'application/json',
        accept: 'text/event-stream',
      }
      if (request.apiKey) headers.authorization = `Bearer ${request.apiKey}`
      // OpenRouter attribution header (optional, harmless elsewhere is not assumed).
      if (request.baseUrl.includes('openrouter.ai')) headers['x-title'] = 'Marl'

      const baseBody: Record<string, unknown> = {
        model: request.model,
        messages: mapMessages(request.system, request.messages),
        stream: true,
      }
      if (request.maxTokens !== undefined) baseBody.max_tokens = request.maxTokens
      if (request.temperature !== undefined) baseBody.temperature = request.temperature
      if (request.tools && request.tools.length > 0) {
        baseBody.tools = request.tools.map((tool) => ({
          type: 'function',
          function: {
            name: tool.name,
            description: tool.description ?? '',
            parameters: tool.parameters,
          },
        }))
      }

      const reasoningEffort =
        request.thinking === true && request.thinkingEffort
          ? ({ 1: 'low', 2: 'medium', 3: 'high' } as const)[request.thinkingEffort]
          : undefined
      // Some gateways reject optional fields (`stream_options` or
      // `reasoning_effort`). Retry with the rejected field removed on 400.
      let response: Response | null = null
      const variants = reasoningEffort
        ? [
            { includeUsage: true, includeEffort: true },
            { includeUsage: false, includeEffort: true },
            { includeUsage: true, includeEffort: false },
            { includeUsage: false, includeEffort: false },
          ]
        : [
            { includeUsage: true, includeEffort: false },
            { includeUsage: false, includeEffort: false },
          ]
      for (const variant of variants) {
        const body: Record<string, unknown> = { ...baseBody }
        if (variant.includeUsage) body.stream_options = { include_usage: true }
        if (variant.includeEffort && reasoningEffort) body.reasoning_effort = reasoningEffort
        try {
          response = await fetchWithRetry(
            endpoint,
            { method: 'POST', headers, body: JSON.stringify(body) },
            ctx,
            request.signal,
          )
          break
        } catch (error) {
          const rejected =
            error instanceof LlmError && error.code === 'bad_request'
              ? (variant.includeUsage && /stream_options/i.test(error.message)) ||
                (variant.includeEffort && /reasoning_effort/i.test(error.message))
              : false
          if (!rejected) throw error
        }
      }
      if (!response) throw new LlmError('unknown', 'no response')

      const contentType = response.headers.get('content-type') ?? ''
      if (contentType.includes('application/json')) {
        const text = await response.text()
        let payload: OpenAiStreamChunk
        try {
          payload = JSON.parse(text) as OpenAiStreamChunk
        } catch {
          throw new LlmError('unknown', 'malformed JSON response')
        }
        if (payload.error) throw upstreamError(payload)
        const choice = payload.choices?.[0]
        const message = choice?.message
        if (message) {
          const reasoning = extractText(message.reasoning_content ?? message.reasoning)
          if (reasoning) yield { type: 'thinking', text: reasoning }
          const content = extractText(message.content)
          if (content) yield { type: 'text', text: content }
          for (const [index, tool] of (message.tool_calls ?? []).entries()) {
            yield {
              type: 'tool_call',
              id: tool.id ?? `call_${index}`,
              name: tool.function?.name ?? '',
              arguments: tool.function?.arguments ?? '',
            }
          }
        }
        const usage = usageNumbers(payload.usage)
        if (usage) {
          yield {
            type: 'usage',
            inputTokens: usage.input,
            outputTokens: usage.output,
            estimated: false,
          }
        } else {
          yield {
            type: 'usage',
            inputTokens: estimateMessagesTokens(request.messages, request.system),
            outputTokens: estimateTokens(
              `${extractText(choice?.message?.content)}${extractText(choice?.message?.reasoning_content ?? choice?.message?.reasoning)}`,
            ),
            estimated: true,
          }
        }
        yield { type: 'finish', reason: mapOpenAiFinish(choice?.finish_reason) }
        return
      }

      if (!response.body) throw new LlmError('network', 'empty response body')

      let finishReason: FinishReason = 'unknown'
      let sawChoice = false
      let reportedUsage: { input: number; output: number } | null = null
      let outputText = ''
      const toolCalls = new Map<number, { id: string; name: string; arguments: string }>()

      for await (const event of readSse(response.body)) {
        const data = event.data.trim()
        if (!data) continue
        if (data === '[DONE]') break
        const payload = parseSseJson(data) as OpenAiStreamChunk
        if (payload.error) throw upstreamError(payload)

        const usage = usageNumbers(payload.usage)
        if (usage) reportedUsage = usage

        const choice = payload.choices?.[0]
        if (!choice) continue
        sawChoice = true
        const delta = choice.delta
        if (delta) {
          const reasoning = extractText(delta.reasoning_content ?? delta.reasoning)
          if (reasoning) yield { type: 'thinking', text: reasoning }
          const content = extractText(delta.content)
          if (content) {
            outputText += content
            yield { type: 'text', text: content }
          }
          for (const tool of delta.tool_calls ?? []) {
            const index = typeof tool.index === 'number' ? tool.index : 0
            const acc = toolCalls.get(index) ?? { id: '', name: '', arguments: '' }
            if (tool.id) acc.id = tool.id
            if (tool.function?.name) acc.name += tool.function.name
            if (tool.function?.arguments) acc.arguments += tool.function.arguments
            toolCalls.set(index, acc)
          }
        }
        if (typeof choice.finish_reason === 'string' && choice.finish_reason) {
          finishReason = mapOpenAiFinish(choice.finish_reason)
        }
      }

      for (const [index, call] of [...toolCalls.entries()].sort((a, b) => a[0] - b[0])) {
        yield {
          type: 'tool_call',
          id: call.id || `call_${index}`,
          name: call.name,
          arguments: call.arguments,
        }
      }

      if (reportedUsage) {
        yield {
          type: 'usage',
          inputTokens: reportedUsage.input,
          outputTokens: reportedUsage.output,
          estimated: false,
        }
      } else {
        yield {
          type: 'usage',
          inputTokens: estimateMessagesTokens(request.messages, request.system),
          outputTokens: estimateTokens(outputText),
          estimated: true,
        }
      }

      if (!sawChoice) finishReason = 'error'
      yield { type: 'finish', reason: finishReason }
    },
  }
}
