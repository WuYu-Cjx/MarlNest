/**
 * LLM client service (S18–S20).
 *
 * - Resolves a model id to its provider endpoint and decrypts the API key in
 *   the main process only, at request time.
 * - `chatWithModel` streams normalised chunks for the chat engine (S22+).
 * - `testConnection` runs a tiny probe request and reports a classified
 *   result; the upstream error body and the key never leave the main process.
 */
import type { MarlDatabase } from './db'
import { createRepositories, type Repositories } from './db/repositories'
import type { Model, Provider } from '@shared/types'
import {
  isProviderKind,
  normalizeBaseUrl,
  providerKindRequiresKey,
  type ConnectionTestInput,
  type ConnectionTestResult,
  type ModelDiscoveryResult,
  type ProviderKind,
} from '@shared/providers'
import { createAdapter } from '../adapters'
import { LlmError } from '../adapters/errors'
import { listModels } from '../adapters/modelList'
import type { AdapterOptions, ChatRequest, Chunk } from '../adapters/types'
import { AppError } from './errors'
import { decryptSecret, isEncryptedSecret } from './secretVault'

export interface ModelEndpoint {
  provider: Provider
  model: Model
  baseUrl: string
  apiKey: string | undefined
}

export type ChatWithModelRequest = Omit<ChatRequest, 'model' | 'baseUrl' | 'apiKey'>

export interface ConnectionTestOptions extends AdapterOptions {
  /** Overall deadline for the probe, including the body. Default 15s. */
  overallTimeoutMs?: number
}

export type ModelDiscoveryOptions = ConnectionTestOptions

const DEFAULT_PROBE_TIMEOUT_MS = 15_000

function resolveBaseUrl(provider: Provider): string {
  return normalizeBaseUrl(provider.base_url, provider.kind)
}

function openKey(provider: Provider): string | undefined {
  const stored = provider.api_key_enc
  if (!stored) return undefined
  if (!isEncryptedSecret(stored))
    throw new LlmError('key_unreadable', 'stored key is not encrypted')
  try {
    return decryptSecret(stored)
  } catch {
    throw new LlmError('key_unreadable', 'stored key could not be decrypted')
  }
}

export interface LlmService {
  resolveModelEndpoint(modelId: string): ModelEndpoint
  chatWithModel(
    modelId: string,
    request: ChatWithModelRequest,
    options?: AdapterOptions,
  ): AsyncIterable<Chunk>
  testConnection(input: unknown, options?: ConnectionTestOptions): Promise<ConnectionTestResult>
  discoverModels(
    input: unknown,
    options?: ModelDiscoveryOptions,
  ): Promise<ModelDiscoveryResult>
}

export function createLlmService(repos: Repositories | null): LlmService {
  function resolveModelEndpoint(modelId: string): ModelEndpoint {
    if (!repos) throw new LlmError('no_model', 'model registry unavailable')
    const model = repos.models.get(modelId)
    if (!model) throw new LlmError('no_model', 'model not found')
    const provider = repos.providers.get(model.provider_id)
    if (!provider) throw new LlmError('no_model', 'provider not found')
    const baseUrl = resolveBaseUrl(provider)
    if (!baseUrl) throw new LlmError('bad_request', 'provider base URL is missing')
    const apiKey = openKey(provider)
    if (providerKindRequiresKey(provider.kind) && !apiKey) {
      throw new LlmError('missing_key', 'provider has no API key')
    }
    return { provider, model, baseUrl, apiKey }
  }

  async function* chatWithModel(
    modelId: string,
    request: ChatWithModelRequest,
    options: AdapterOptions = {},
  ): AsyncIterable<Chunk> {
    const endpoint = resolveModelEndpoint(modelId)
    const adapter = createAdapter(endpoint.provider.kind, options)
    yield* adapter.chat({
      ...request,
      model: endpoint.model.model_key,
      baseUrl: endpoint.baseUrl,
      apiKey: endpoint.apiKey,
    })
  }

  async function testConnection(
    input: unknown,
    options: ConnectionTestOptions = {},
  ): Promise<ConnectionTestResult> {
    if (!input || typeof input !== 'object') {
      throw new AppError('INVALID_ARGUMENT', 'input must be an object')
    }
    const raw = input as Partial<ConnectionTestInput>
    if (!isProviderKind(raw.kind)) throw new AppError('INVALID_ARGUMENT', 'unknown provider kind')
    const kind: ProviderKind = raw.kind
    const modelKey = typeof raw.modelKey === 'string' ? raw.modelKey.trim() : ''
    if (!modelKey) throw new AppError('INVALID_ARGUMENT', 'modelKey is required')
    const baseUrl = normalizeBaseUrl(typeof raw.baseUrl === 'string' ? raw.baseUrl : '', kind)

    const fail = (errorCode: ConnectionTestResult['errorCode']): ConnectionTestResult => ({
      ok: false,
      errorCode,
      latencyMs: 0,
      model: modelKey,
    })

    if (!baseUrl) return fail('bad_request')

    let apiKey: string | undefined
    if (typeof raw.apiKey === 'string' && raw.apiKey.trim()) {
      apiKey = raw.apiKey.trim()
    } else if (typeof raw.providerId === 'string' && raw.providerId && repos) {
      const provider = repos.providers.get(raw.providerId)
      if (provider) {
        try {
          apiKey = openKey(provider)
        } catch {
          return fail('key_unreadable')
        }
      }
    }
    if (providerKindRequiresKey(kind) && !apiKey) return fail('missing_key')

    const startedAt = Date.now()
    const controller = new AbortController()
    let timedOut = false
    const overallTimeoutMs = options.overallTimeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, overallTimeoutMs)

    try {
      const adapter = createAdapter(kind, {
        fetchImpl: options.fetchImpl,
        retryDelayMs: options.retryDelayMs,
        maxRetries: options.maxRetries,
        timeoutMs: options.timeoutMs ?? overallTimeoutMs,
      })
      let result: ConnectionTestResult = {
        ok: true,
        errorCode: null,
        latencyMs: 0,
        model: modelKey,
      }
      for await (const chunk of adapter.chat({
        model: modelKey,
        baseUrl,
        apiKey,
        system: 'You are a connectivity probe. Reply with a single word.',
        messages: [{ role: 'user', content: 'ping' }],
        maxTokens: 8,
        signal: controller.signal,
      })) {
        if (chunk.type === 'finish' && chunk.reason === 'content_filter') {
          result = { ok: false, errorCode: 'content_filter', latencyMs: 0, model: modelKey }
          break
        }
      }
      return { ...result, latencyMs: Date.now() - startedAt }
    } catch (error) {
      let code: ConnectionTestResult['errorCode'] = 'unknown'
      if (error instanceof LlmError) {
        code = timedOut && error.code === 'aborted' ? 'timeout' : error.code
      }
      return { ok: false, errorCode: code, latencyMs: Date.now() - startedAt, model: modelKey }
    } finally {
      clearTimeout(timer)
    }
  }

  async function discoverModels(
    input: unknown,
    options: ModelDiscoveryOptions = {},
  ): Promise<ModelDiscoveryResult> {
    if (!input || typeof input !== 'object') {
      throw new AppError('INVALID_ARGUMENT', 'input must be an object')
    }
    const raw = input as Record<string, unknown>
    if (!isProviderKind(raw.kind)) throw new AppError('INVALID_ARGUMENT', 'unknown provider kind')
    const kind: ProviderKind = raw.kind
    const baseUrl = normalizeBaseUrl(typeof raw.baseUrl === 'string' ? raw.baseUrl : '', kind)

    const fail = (errorCode: ModelDiscoveryResult['errorCode']): ModelDiscoveryResult => ({
      ok: false,
      errorCode,
      latencyMs: 0,
      models: [],
    })

    if (!baseUrl) return fail('bad_request')

    let apiKey: string | undefined
    if (typeof raw.apiKey === 'string' && raw.apiKey.trim()) {
      apiKey = raw.apiKey.trim()
    } else if (typeof raw.providerId === 'string' && raw.providerId && repos) {
      const provider = repos.providers.get(raw.providerId)
      if (provider) {
        try {
          apiKey = openKey(provider)
        } catch {
          return fail('key_unreadable')
        }
      }
    }
    if (providerKindRequiresKey(kind) && !apiKey) return fail('missing_key')

    const startedAt = Date.now()
    const controller = new AbortController()
    let timedOut = false
    const overallTimeoutMs = options.overallTimeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, overallTimeoutMs)

    try {
      const models = await listModels(
        { kind, baseUrl, apiKey, signal: controller.signal },
        {
          fetchImpl: options.fetchImpl,
          retryDelayMs: options.retryDelayMs,
          maxRetries: options.maxRetries,
          timeoutMs: options.timeoutMs ?? overallTimeoutMs,
        },
      )
      return { ok: true, errorCode: null, latencyMs: Date.now() - startedAt, models }
    } catch (error) {
      let code: ModelDiscoveryResult['errorCode'] = 'unknown'
      if (error instanceof LlmError) {
        code = timedOut && error.code === 'aborted' ? 'timeout' : error.code
      }
      return { ok: false, errorCode: code, latencyMs: Date.now() - startedAt, models: [] }
    } finally {
      clearTimeout(timer)
    }
  }

  return { resolveModelEndpoint, chatWithModel, testConnection, discoverModels }
}

let service: LlmService | null = null

export function initLlmService(db: MarlDatabase): void {
  service = createLlmService(createRepositories(db))
}

export function getLlmService(): LlmService {
  if (!service) throw new Error('llm service not initialised')
  return service
}
