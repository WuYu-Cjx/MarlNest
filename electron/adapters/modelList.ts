/**
 * Model discovery: ask a provider's own model-list endpoint which models the
 * current base URL + API key can actually use, instead of having the user type
 * model IDs from memory.
 *
 * - OpenAI-compatible kinds (OpenAI, OpenRouter, DeepSeek, Qwen, GLM, Ollama,
 *   custom gateways): `GET {baseUrl}/models` with `Authorization: Bearer`.
 *   OpenRouter's richer metadata (context length, per-token pricing, modality,
 *   supported parameters) is mapped into the registry fields.
 * - Anthropic: `GET {baseUrl}/v1/models` (`x-api-key` + `anthropic-version`),
 *   following `has_more` / `last_id` pagination.
 * - Gemini: `GET {baseUrl}/v1beta/models` (`x-goog-api-key`), keeping only
 *   models that support `generateContent`.
 *
 * Nothing returned here carries the API key; upstream error bodies stay in
 * `LlmError.message` for the main-process log only.
 */
import type { DiscoveredModel, ModelCapability, ProviderKind } from '@shared/providers'
import { LlmError } from './errors'
import { fetchWithRetry, resolveHttpContext, type HttpContext } from './http'
import { type AdapterOptions } from './types'

const MAX_PAGES = 10
const MAX_MODELS = 2000

const IMAGE_PATTERN =
  /gpt-4o|gpt-4\.1|gpt-4\.5|gpt-4-turbo|gpt-5|(^|[-_/])o[134](-|$)|claude-3|claude-(sonnet|opus|haiku)-4|claude-4|gemini|gemma-3|qwen.*vl|glm-4v|[-_]vl([-_.]|$)|vision|llava|pixtral|internvl|grok-(2-vision|4)|step-1v|kimi-latest|minicpm-v|phi-.*vision/i
const THINKING_PATTERN =
  /(^|[-_/])o[134](-|$)|think|reason|deepseek-r1|qwq|qvq|magistral|glm-z1|grok-3-mini|grok-4|claude-3[-.]7|claude-(sonnet|opus|haiku)?-?4|gemini-2\.5/i

export interface ModelListRequest {
  kind: ProviderKind
  baseUrl: string
  apiKey?: string
  signal?: AbortSignal
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function nonEmptyString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function positiveInt(value: unknown): number {
  const number = finiteNumber(value)
  if (number === null || number <= 0) return 0
  return Math.min(Math.round(number), 100_000_000)
}

/** USD per 1M tokens, rounded to avoid float noise; 0 when unknown. */
function perMillion(value: number | null): number {
  if (value === null || value < 0) return 0
  const scaled = Math.round(value * 1_000_000 * 1_000_000) / 1_000_000
  return scaled > 1_000_000 ? 0 : scaled
}

function inferCapabilities(modelKey: string): Set<ModelCapability> {
  const caps = new Set<ModelCapability>(['text'])
  if (IMAGE_PATTERN.test(modelKey)) caps.add('image')
  if (THINKING_PATTERN.test(modelKey)) caps.add('thinking')
  return caps
}

function finalizeCapabilities(caps: Set<ModelCapability>): ModelCapability[] {
  const order: ModelCapability[] = ['text', 'image', 'thinking', 'tools']
  return order.filter((cap) => caps.has(cap))
}

function stripTrailingSlashes(value: string): string {
  return value.trim().replace(/\/+$/, '')
}

// ---------------------------------------------------------------------------
// Endpoint builders (exported for tests)
// ---------------------------------------------------------------------------

export function openAiModelsEndpoint(baseUrl: string): string {
  let base = stripTrailingSlashes(baseUrl)
  base = base.replace(/\/chat\/completions$/i, '')
  if (/\/models$/i.test(base)) return base
  return `${base}/models`
}

export function anthropicModelsEndpoint(baseUrl: string): string {
  const base = stripTrailingSlashes(baseUrl)
  if (/\/models$/i.test(base)) return base
  if (/\/v1\/messages$/i.test(base)) return base.replace(/\/messages$/i, '/models')
  if (/\/v\d+(?:beta)?$/i.test(base)) return `${base}/models`
  return `${base}/v1/models`
}

export function geminiModelsEndpoint(baseUrl: string): string {
  const base = stripTrailingSlashes(baseUrl)
  if (/\/models$/i.test(base)) return base
  const versioned = /\/v\d+(?:alpha|beta)?\d*$/i.test(base) ? base : `${base}/v1beta`
  return `${versioned}/models`
}

function withQuery(url: string, params: Record<string, string>): string {
  const search = new URLSearchParams(params).toString()
  if (!search) return url
  return `${url}${url.includes('?') ? '&' : '?'}${search}`
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

async function fetchJson(
  url: string,
  headers: Record<string, string>,
  ctx: HttpContext,
  signal?: AbortSignal,
): Promise<unknown> {
  let response: Response
  try {
    response = await fetchWithRetry(url, { method: 'GET', headers }, ctx, signal)
  } catch (error) {
    // Some gateways do not implement a model-list endpoint at all: report it
    // as a request/support problem rather than "model not found".
    if (error instanceof LlmError && error.code === 'model_not_found') {
      throw new LlmError('bad_request', 'models endpoint not found on this server')
    }
    throw error
  }
  const text = await response.text()
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new LlmError('unknown', 'malformed JSON from models endpoint')
  }
}

// ---------------------------------------------------------------------------
// OpenAI-compatible (incl. OpenRouter, Ollama)
// ---------------------------------------------------------------------------

function parseOpenAiList(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload
  if (!isRecord(payload)) return []
  if (Array.isArray(payload.data)) return payload.data
  if (Array.isArray(payload.models)) return payload.models
  return []
}

function mapOpenAiModel(item: unknown, kind: ProviderKind): DiscoveredModel | null {
  if (!isRecord(item)) return null
  if (nonEmptyString(item.type) === 'embedding') return null
  const idField = nonEmptyString(item.id)
  const nameField = nonEmptyString(item.name)
  const modelKey = idField || nameField
  if (!modelKey) return null

  const explicitName =
    nonEmptyString(item.display_name) ||
    nonEmptyString(item.displayName) ||
    (idField && nameField && nameField !== idField ? nameField : '')
  const caps = inferCapabilities(modelKey)

  const architecture = isRecord(item.architecture) ? item.architecture : null
  if (architecture) {
    const modalities = [
      ...(Array.isArray(architecture.input_modalities) ? architecture.input_modalities : []),
      nonEmptyString(architecture.modality),
    ]
      .join(' ')
      .toLowerCase()
    if (modalities.includes('image')) caps.add('image')
  }
  if (Array.isArray(item.supported_parameters)) {
    const params = item.supported_parameters
      .filter((entry): entry is string => typeof entry === 'string')
      .map((entry) => entry.toLowerCase())
    if (params.includes('tools')) caps.add('tools')
    if (params.includes('reasoning') || params.includes('include_reasoning')) caps.add('thinking')
  }

  const pricing = isRecord(item.pricing) ? item.pricing : null
  const perTokenPrompt =
    pricing && (kind === 'openrouter' || 'prompt' in pricing) ? finiteNumber(pricing.prompt) : null
  const perTokenCompletion =
    pricing && (kind === 'openrouter' || 'completion' in pricing)
      ? finiteNumber(pricing.completion)
      : null
  // OpenRouter (and compatible resellers) quote USD per token; tiny values are
  // the tell-tale sign. Larger numbers are presumably already per-1M.
  const priceIn =
    perTokenPrompt !== null && perTokenPrompt >= 0 && perTokenPrompt < 0.01
      ? perMillion(perTokenPrompt)
      : (perTokenPrompt ?? 0)
  const priceOut =
    perTokenCompletion !== null && perTokenCompletion >= 0 && perTokenCompletion < 0.01
      ? perMillion(perTokenCompletion)
      : (perTokenCompletion ?? 0)

  const topProvider = isRecord(item.top_provider) ? item.top_provider : null
  const ctxWindow =
    positiveInt(item.context_length) ||
    positiveInt(item.context_window) ||
    positiveInt(item.max_context_length) ||
    positiveInt(item.max_input_tokens) ||
    positiveInt(item.input_token_limit) ||
    positiveInt(item.max_model_len) ||
    positiveInt(topProvider?.context_length) ||
    0

  return {
    modelKey,
    displayName: explicitName || modelKey,
    ctxWindow,
    priceIn: Math.min(priceIn, 1_000_000),
    priceOut: Math.min(priceOut, 1_000_000),
    capabilities: finalizeCapabilities(caps),
  }
}

async function listOpenAiCompatible(
  request: ModelListRequest,
  ctx: HttpContext,
): Promise<DiscoveredModel[]> {
  const headers: Record<string, string> = { accept: 'application/json' }
  if (request.apiKey) headers.authorization = `Bearer ${request.apiKey}`
  const payload = await fetchJson(
    openAiModelsEndpoint(request.baseUrl),
    headers,
    ctx,
    request.signal,
  )
  const out: DiscoveredModel[] = []
  const seen = new Set<string>()
  for (const item of parseOpenAiList(payload)) {
    const model = mapOpenAiModel(item, request.kind)
    if (!model || seen.has(model.modelKey)) continue
    seen.add(model.modelKey)
    out.push(model)
    if (out.length >= MAX_MODELS) break
  }
  return out
}

// ---------------------------------------------------------------------------
// Anthropic
// ---------------------------------------------------------------------------

function mapAnthropicModel(item: unknown): DiscoveredModel | null {
  if (!isRecord(item)) return null
  const modelKey = nonEmptyString(item.id)
  if (!modelKey) return null
  const caps = inferCapabilities(modelKey)
  // The Messages API models support image input and tool use.
  caps.add('image')
  caps.add('tools')
  return {
    modelKey,
    displayName: nonEmptyString(item.display_name) || modelKey,
    // Every Claude model exposed by the Models API accepts a 200K context.
    ctxWindow: 200_000,
    priceIn: 0,
    priceOut: 0,
    capabilities: finalizeCapabilities(caps),
  }
}

async function listAnthropic(request: ModelListRequest, ctx: HttpContext): Promise<DiscoveredModel[]> {
  const endpoint = anthropicModelsEndpoint(request.baseUrl)
  const headers: Record<string, string> = {
    accept: 'application/json',
    'anthropic-version': '2023-06-01',
  }
  if (request.apiKey) headers['x-api-key'] = request.apiKey

  const out: DiscoveredModel[] = []
  const seen = new Set<string>()
  let afterId = ''
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const params: Record<string, string> = { limit: '1000' }
    if (afterId) params.after_id = afterId
    const payload = await fetchJson(withQuery(endpoint, params), headers, ctx, request.signal)
    if (!isRecord(payload) || !Array.isArray(payload.data)) break
    for (const item of payload.data) {
      const model = mapAnthropicModel(item)
      if (!model || seen.has(model.modelKey)) continue
      seen.add(model.modelKey)
      out.push(model)
      if (out.length >= MAX_MODELS) return out
    }
    const lastId = nonEmptyString(payload.last_id)
    if (payload.has_more !== true || !lastId || lastId === afterId) break
    afterId = lastId
  }
  return out
}

// ---------------------------------------------------------------------------
// Google Gemini
// ---------------------------------------------------------------------------

const GEMINI_SKIP_PATTERN = /embedding|aqa|imagen|veo|tts|audio|native-audio-only/i

function mapGeminiModel(item: unknown): DiscoveredModel | null {
  if (!isRecord(item)) return null
  const rawName = nonEmptyString(item.name)
  if (!rawName) return null
  const modelKey = rawName.replace(/^models\//, '')
  if (!modelKey || GEMINI_SKIP_PATTERN.test(modelKey)) return null
  if (Array.isArray(item.supportedGenerationMethods)) {
    const methods = item.supportedGenerationMethods.filter(
      (entry): entry is string => typeof entry === 'string',
    )
    if (!methods.includes('generateContent')) return null
  }
  const caps = inferCapabilities(modelKey)
  if (/gemini|gemma-3/i.test(modelKey)) {
    caps.add('image')
    caps.add('tools')
  }
  return {
    modelKey,
    displayName: nonEmptyString(item.displayName) || modelKey,
    ctxWindow: positiveInt(item.inputTokenLimit),
    priceIn: 0,
    priceOut: 0,
    capabilities: finalizeCapabilities(caps),
  }
}

async function listGemini(request: ModelListRequest, ctx: HttpContext): Promise<DiscoveredModel[]> {
  const endpoint = geminiModelsEndpoint(request.baseUrl)
  const headers: Record<string, string> = { accept: 'application/json' }
  if (request.apiKey) headers['x-goog-api-key'] = request.apiKey

  const out: DiscoveredModel[] = []
  const seen = new Set<string>()
  let pageToken = ''
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const params: Record<string, string> = { pageSize: '1000' }
    if (pageToken) params.pageToken = pageToken
    const payload = await fetchJson(withQuery(endpoint, params), headers, ctx, request.signal)
    if (!isRecord(payload) || !Array.isArray(payload.models)) break
    for (const item of payload.models) {
      const model = mapGeminiModel(item)
      if (!model || seen.has(model.modelKey)) continue
      seen.add(model.modelKey)
      out.push(model)
      if (out.length >= MAX_MODELS) return out
    }
    const next = nonEmptyString(payload.nextPageToken)
    if (!next || next === pageToken) break
    pageToken = next
  }
  return out
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/** List the models a provider exposes for the given credentials. */
export async function listModels(
  request: ModelListRequest,
  options: AdapterOptions = {},
): Promise<DiscoveredModel[]> {
  if (!request.baseUrl || !request.baseUrl.trim()) {
    throw new LlmError('bad_request', 'baseUrl is required')
  }
  const ctx = resolveHttpContext({
    ...options,
    timeoutMs: options.timeoutMs ?? 15_000,
  })
  switch (request.kind) {
    case 'anthropic':
      return listAnthropic(request, ctx)
    case 'gemini':
      return listGemini(request, ctx)
    default:
      return listOpenAiCompatible(request, ctx)
  }
}
