/**
 * Provider / model domain shared between main, preload and renderer (S16).
 *
 * Pure data + pure helpers only: no Electron or Node imports, so both the
 * main-process adapter layer and the renderer page can import it.
 */

export const PROVIDER_KINDS = [
  'openai',
  'openrouter',
  'openai_compat',
  'anthropic',
  'gemini',
  'ollama',
] as const
export type ProviderKind = (typeof PROVIDER_KINDS)[number]

export const MODEL_CAPABILITIES = ['text', 'image', 'thinking', 'tools'] as const
export type ModelCapability = (typeof MODEL_CAPABILITIES)[number]

/** Default endpoint per kind when the provider row leaves `base_url` empty. */
export const DEFAULT_BASE_URLS: Record<ProviderKind, string> = {
  openai: 'https://api.openai.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  openai_compat: '',
  anthropic: 'https://api.anthropic.com',
  gemini: 'https://generativelanguage.googleapis.com',
  ollama: 'http://localhost:11434/v1',
}

/** Kinds that can work without an API key (local Ollama). */
export function providerKindRequiresKey(kind: ProviderKind): boolean {
  return kind !== 'ollama'
}

export function isProviderKind(value: unknown): value is ProviderKind {
  return typeof value === 'string' && (PROVIDER_KINDS as readonly string[]).includes(value)
}

export function isModelCapability(value: unknown): value is ModelCapability {
  return typeof value === 'string' && (MODEL_CAPABILITIES as readonly string[]).includes(value)
}

/** Accepts absolute http(s) URLs only. */
export function isValidHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * Normalise a provider base URL: trim, drop trailing slashes, fall back to the
 * kind's default when empty. `openai_compat` has no default and returns ''.
 */
export function normalizeBaseUrl(value: string | null | undefined, kind: ProviderKind): string {
  const raw = (value ?? '').trim().replace(/\/+$/, '')
  if (!raw) return DEFAULT_BASE_URLS[kind] ?? ''
  return raw
}

// ---------------------------------------------------------------------------
// Presets shown on the "add provider" sheet (OpenRouter is the one-click one)
// ---------------------------------------------------------------------------

export interface ProviderPreset {
  id: string
  kind: ProviderKind
  /** Brand name; brand names are not translated. */
  name: string
  baseUrl: string
  requiresKey: boolean
  /** Optional starter model created together with the provider. */
  defaultModel?: {
    modelKey: string
    displayName: string
    ctxWindow: number
    priceIn: number
    priceOut: number
    capabilities: ModelCapability[]
  }
}

export const OPENROUTER_PRESET_ID = 'openrouter'

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'openrouter',
    kind: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    requiresKey: true,
    defaultModel: {
      modelKey: 'openrouter/auto',
      displayName: 'OpenRouter Auto',
      ctxWindow: 128000,
      priceIn: 0,
      priceOut: 0,
      capabilities: ['text'],
    },
  },
  {
    id: 'openai',
    kind: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    requiresKey: true,
  },
  {
    id: 'anthropic',
    kind: 'anthropic',
    name: 'Anthropic',
    baseUrl: 'https://api.anthropic.com',
    requiresKey: true,
  },
  {
    id: 'gemini',
    kind: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com',
    requiresKey: true,
  },
  {
    id: 'deepseek',
    kind: 'openai_compat',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    requiresKey: true,
  },
  {
    id: 'qwen',
    kind: 'openai_compat',
    name: '通义千问 Qwen',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    requiresKey: true,
  },
  {
    id: 'zhipu',
    kind: 'openai_compat',
    name: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    requiresKey: true,
  },
  {
    id: 'kimi',
    kind: 'openai_compat',
    name: 'Moonshot Kimi',
    baseUrl: 'https://api.moonshot.cn/v1',
    requiresKey: true,
  },
  {
    id: 'doubao',
    kind: 'openai_compat',
    name: '豆包 火山方舟',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    requiresKey: true,
  },
  {
    id: 'minimax',
    kind: 'openai_compat',
    name: 'MiniMax',
    baseUrl: 'https://api.minimaxi.com/v1',
    requiresKey: true,
  },
  {
    id: 'siliconflow',
    kind: 'openai_compat',
    name: 'SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    requiresKey: true,
  },
  {
    id: 'xai',
    kind: 'openai_compat',
    name: 'xAI Grok',
    baseUrl: 'https://api.x.ai/v1',
    requiresKey: true,
  },
  {
    id: 'ollama',
    kind: 'ollama',
    name: 'Ollama',
    baseUrl: 'http://localhost:11434/v1',
    requiresKey: false,
  },
  {
    id: 'custom',
    kind: 'openai_compat',
    name: '',
    baseUrl: '',
    requiresKey: true,
  },
]

// ---------------------------------------------------------------------------
// Views returned over IPC (never carry the plaintext key)
// ---------------------------------------------------------------------------

export interface ModelView {
  id: string
  providerId: string
  modelKey: string
  displayName: string
  ctxWindow: number
  priceIn: number
  priceOut: number
  currency: string
  capabilities: ModelCapability[]
  enabled: boolean
}

export interface ProviderView {
  id: string
  kind: ProviderKind
  name: string
  baseUrl: string
  enabled: boolean
  createdAt: string
  hasKey: boolean
  /** Masked tail such as `****4f2a`, or null when no key is stored. */
  keyHint: string | null
  models: ModelView[]
}

// ---------------------------------------------------------------------------
// IPC inputs
// ---------------------------------------------------------------------------

export interface ProviderCreateInput {
  kind: ProviderKind
  name: string
  baseUrl: string
  apiKey?: string
  enabled?: boolean
}

export interface ProviderUpdateInput {
  id: string
  kind: ProviderKind
  name: string
  baseUrl: string
  /** Non-empty replaces the stored key; omitted keeps it. */
  apiKey?: string
  /** Remove the stored key when no replacement is supplied. */
  clearKey?: boolean
  enabled?: boolean
}

export interface ModelCreateInput {
  providerId: string
  modelKey: string
  displayName?: string
  ctxWindow?: number
  priceIn?: number
  priceOut?: number
  capabilities?: ModelCapability[]
  enabled?: boolean
}

export interface ModelUpdateInput {
  id: string
  modelKey: string
  displayName?: string
  ctxWindow?: number
  priceIn?: number
  priceOut?: number
  capabilities?: ModelCapability[]
  enabled?: boolean
}

// ---------------------------------------------------------------------------
// Error classification (shared so the UI can map codes to i18n keys)
// ---------------------------------------------------------------------------

export type LlmErrorCode =
  | 'invalid_key'
  | 'missing_key'
  | 'key_unreadable'
  | 'rate_limit'
  | 'timeout'
  | 'content_filter'
  | 'network'
  | 'server'
  | 'bad_request'
  | 'model_not_found'
  | 'no_model'
  | 'aborted'
  | 'unknown'

export interface ConnectionTestInput {
  kind: ProviderKind
  baseUrl: string
  modelKey: string
  /** Plaintext key typed in the dialog. When blank, `providerId`'s stored key is used. */
  apiKey?: string
  providerId?: string
}

export interface ConnectionTestResult {
  ok: boolean
  errorCode: LlmErrorCode | null
  latencyMs: number
  model: string
}

// ---------------------------------------------------------------------------
// Model discovery: ask the provider which models the current key can use
// ---------------------------------------------------------------------------

/** One model reported by the provider's own model-list endpoint. */
export interface DiscoveredModel {
  modelKey: string
  displayName: string
  ctxWindow: number
  priceIn: number
  priceOut: number
  capabilities: ModelCapability[]
}

export interface ModelDiscoveryInput {
  kind: ProviderKind
  baseUrl: string
  /** Plaintext key typed in the dialog. When blank, `providerId`'s stored key is used. */
  apiKey?: string
  providerId?: string
}

export interface ModelDiscoveryResult {
  ok: boolean
  errorCode: LlmErrorCode | null
  latencyMs: number
  models: DiscoveredModel[]
}
