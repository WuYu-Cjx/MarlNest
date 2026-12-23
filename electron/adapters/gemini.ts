/**
 * Google Gemini adapter (S19).
 *
 * - `streamGenerateContent?alt=sse` returns SSE frames whose `data` is a
 *   partial GenerateContentResponse.
 * - The key goes in `x-goog-api-key`, never in the URL query string.
 * - Images map to `inlineData`; `thought: true` parts become thinking chunks;
 *   `usageMetadata` maps to the shared usage chunk.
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

interface GeminiPart {
  text?: string
  thought?: boolean
  inlineData?: { mimeType: string; data: string }
  functionCall?: { name?: string; args?: unknown }
}

interface GeminiContent {
  role: 'user' | 'model'
  parts: GeminiPart[]
}

export function geminiStreamEndpoint(baseUrl: string, model: string): string {
  const base = baseUrl.replace(/\/+$/, '')
  const versioned = /\/v\d+(?:alpha|beta)?\d*$/.test(base) ? base : `${base}/v1beta`
  const modelId = model.replace(/^models\//, '')
  return `${versioned}/models/${encodeURIComponent(modelId)}:streamGenerateContent?alt=sse`
}

export function mapGeminiFinish(reason: string | null | undefined): FinishReason {
  switch (reason) {
    case 'STOP':
      return 'stop'
    case 'MAX_TOKENS':
      return 'length'
    case 'SAFETY':
    case 'RECITATION':
    case 'BLOCKLIST':
    case 'PROHIBITED_CONTENT':
    case 'SPII':
    case 'IMAGE_SAFETY':
      return 'content_filter'
    default:
      return reason ? 'unknown' : 'stop'
  }
}

export function mapGeminiContents(messages: ChatMessage[]): GeminiContent[] {
  const out: GeminiContent[] = []
  for (const message of messages) {
    const role = message.role === 'assistant' ? 'model' : 'user'
    const parts: GeminiPart[] = []
    if (typeof message.content === 'string') {
      if (message.content) parts.push({ text: message.content })
    } else {
      for (const part of message.content) {
        if (part.type === 'text') {
          if (part.text) parts.push({ text: part.text })
        } else {
          parts.push({ inlineData: { mimeType: part.mime, data: part.dataBase64 } })
        }
      }
    }
    if (parts.length === 0) continue
    const last = out[out.length - 1]
    if (last && last.role === role) last.parts.push(...parts)
    else out.push({ role, parts })
  }
  return out
}

interface GeminiReply {
  candidates?: Array<{
    content?: { parts?: GeminiPart[] }
    finishReason?: string
    safetyRatings?: unknown
  }>
  promptFeedback?: { blockReason?: string }
  usageMetadata?: {
    promptTokenCount?: number
    candidatesTokenCount?: number
    thoughtsTokenCount?: number
  }
  error?: { code?: number; message?: string; status?: string }
}

function errorFromPayload(error: NonNullable<GeminiReply['error']>): LlmError {
  const status = error.status ?? ''
  if (status === 'UNAUTHENTICATED' || status === 'PERMISSION_DENIED') {
    return new LlmError('invalid_key', `gemini error: ${status}`)
  }
  if (status === 'RESOURCE_EXHAUSTED') return new LlmError('rate_limit', `gemini error: ${status}`)
  if (status === 'NOT_FOUND') return new LlmError('model_not_found', `gemini error: ${status}`)
  if (status === 'DEADLINE_EXCEEDED') return new LlmError('timeout', `gemini error: ${status}`)
  const code = classifyHttpStatus(error.code ?? 400, `${status} ${error.message ?? ''}`)
  return new LlmError(code, `gemini error: ${status} ${error.message ?? ''}`.trim())
}

export function createGeminiAdapter(options: AdapterOptions = {}): LlmAdapter {
  const ctx = resolveHttpContext(options)

  return {
    async *chat(request: ChatRequest): AsyncIterable<Chunk> {
      if (!request.baseUrl) throw new LlmError('bad_request', 'baseUrl is required')
      if (!request.apiKey) throw new LlmError('missing_key', 'gemini requires an API key')

      const body: Record<string, unknown> = {
        contents: mapGeminiContents(request.messages),
      }
      if (request.system) body.systemInstruction = { parts: [{ text: request.system }] }

      const generationConfig: Record<string, unknown> = {}
      if (request.maxTokens !== undefined) generationConfig.maxOutputTokens = request.maxTokens
      if (request.temperature !== undefined) generationConfig.temperature = request.temperature
      if (request.thinking) {
        const effortBudget = request.thinkingEffort
          ? ({ 1: 1024, 2: 4096, 3: 8192 } as const)[request.thinkingEffort]
          : undefined
        const thinkingBudget = effortBudget
          ? Math.max(1, Math.min(effortBudget, request.maxTokens ?? effortBudget))
          : undefined
        generationConfig.thinkingConfig = {
          includeThoughts: true,
          ...(thinkingBudget ? { thinkingBudget } : {}),
        }
      }
      if (Object.keys(generationConfig).length > 0) body.generationConfig = generationConfig

      if (request.tools && request.tools.length > 0) {
        body.tools = [
          {
            functionDeclarations: request.tools.map((tool) => ({
              name: tool.name,
              description: tool.description ?? '',
              parameters: tool.parameters,
            })),
          },
        ]
      }

      const response = await fetchWithRetry(
        geminiStreamEndpoint(request.baseUrl, request.model),
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'text/event-stream',
            'x-goog-api-key': request.apiKey,
          },
          body: JSON.stringify(body),
        },
        ctx,
        request.signal,
      )
      if (!response.body) throw new LlmError('network', 'empty response body')

      let finishReason: FinishReason | null = null
      let blocked = false
      let inputTokens: number | undefined
      let outputTokens: number | undefined
      let outputText = ''
      let thinkingText = ''
      let toolSeq = 0

      for await (const event of readSse(response.body)) {
        const data = event.data.trim()
        if (!data) continue
        const payload = parseSseJson(data) as GeminiReply
        if (payload.error) throw errorFromPayload(payload.error)

        if (payload.promptFeedback?.blockReason) {
          blocked = true
          finishReason = 'content_filter'
        }
        if (payload.usageMetadata) {
          const meta = payload.usageMetadata
          if (typeof meta.promptTokenCount === 'number') inputTokens = meta.promptTokenCount
          if (typeof meta.candidatesTokenCount === 'number') {
            outputTokens = meta.candidatesTokenCount + (meta.thoughtsTokenCount ?? 0)
          }
        }

        const candidate = payload.candidates?.[0]
        if (!candidate) continue
        for (const part of candidate.content?.parts ?? []) {
          if (typeof part.text === 'string' && part.text) {
            if (part.thought) {
              thinkingText += part.text
              yield { type: 'thinking', text: part.text }
            } else {
              outputText += part.text
              yield { type: 'text', text: part.text }
            }
          }
          if (part.functionCall) {
            toolSeq += 1
            yield {
              type: 'tool_call',
              id: `call_${toolSeq}`,
              name: part.functionCall.name ?? '',
              arguments: JSON.stringify(part.functionCall.args ?? {}),
            }
          }
        }
        if (typeof candidate.finishReason === 'string' && candidate.finishReason) {
          finishReason = mapGeminiFinish(candidate.finishReason)
        }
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
      yield {
        type: 'finish',
        reason: finishReason ?? (blocked ? 'content_filter' : 'unknown'),
      }
    },
  }
}
