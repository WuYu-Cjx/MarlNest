/**
 * Provider & model registry (S16/S17).
 *
 * - All validation lives here so IPC handlers stay thin.
 * - Keys enter through `create`/`update` as plaintext, are sealed with the
 *   secret vault immediately, and are never returned. Views expose only
 *   `hasKey` and a masked tail.
 * - Deleting a provider/model that a member still uses is refused with
 *   CONFLICT; historical usage rows are detached so FK constraints hold while
 *   aggregate token/cost numbers survive.
 */
import type { MarlDatabase } from './db'
import { createRepositories, type Repositories } from './db/repositories'
import type { Model, Provider } from '@shared/types'
import {
  MODEL_CAPABILITIES,
  isModelCapability,
  isProviderKind,
  isValidHttpUrl,
  normalizeBaseUrl,
  type ModelCapability,
  type ModelView,
  type ProviderView,
} from '@shared/providers'
import { AppError } from './errors'
import {
  decryptSecret,
  encryptSecret,
  isEncryptedSecret,
  maskSecret,
  safeStorageCodec,
  type SecretCodec,
} from './secretVault'

const MAX_NAME = 80
const MAX_BASE_URL = 500
const MAX_API_KEY = 500
const MAX_MODEL_KEY = 200
const MAX_DISPLAY_NAME = 120
const MAX_CTX_WINDOW = 100_000_000
const MAX_PRICE = 1_000_000

function hasControlChars(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new AppError('INVALID_ARGUMENT', `${label} must be an object`)
  }
  return value as Record<string, unknown>
}

function readText(value: unknown, label: string, max: number): string {
  if (typeof value !== 'string') throw new AppError('INVALID_ARGUMENT', `${label} must be a string`)
  const text = value.trim()
  if (text.length > max) throw new AppError('INVALID_ARGUMENT', `${label} is too long`)
  if (hasControlChars(text))
    throw new AppError('INVALID_ARGUMENT', `${label} has control characters`)
  return text
}

function readName(value: unknown, label: string, max: number): string {
  const text = readText(value, label, max)
  if (!text) throw new AppError('INVALID_ARGUMENT', `${label} is required`)
  return text
}

function readBoolean(value: unknown, label: string, fallback: boolean): boolean {
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'boolean')
    throw new AppError('INVALID_ARGUMENT', `${label} must be a boolean`)
  return value
}

function readInteger(
  value: unknown,
  label: string,
  min: number,
  max: number,
  fallback: number,
): number {
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value)) {
    throw new AppError('INVALID_ARGUMENT', `${label} must be an integer`)
  }
  if (value < min || value > max) throw new AppError('INVALID_ARGUMENT', `${label} is out of range`)
  return value
}

function readPrice(value: unknown, label: string, fallback: number): number {
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new AppError('INVALID_ARGUMENT', `${label} must be a number`)
  }
  if (value < 0 || value > MAX_PRICE)
    throw new AppError('INVALID_ARGUMENT', `${label} is out of range`)
  return value
}

function readApiKey(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') throw new AppError('INVALID_ARGUMENT', 'apiKey must be a string')
  const text = value.trim()
  if (!text) return undefined
  if (text.length > MAX_API_KEY) throw new AppError('INVALID_ARGUMENT', 'apiKey is too long')
  if (hasControlChars(text)) throw new AppError('INVALID_ARGUMENT', 'apiKey has control characters')
  return text
}

function readCapabilities(value: unknown, fallback: ModelCapability[]): ModelCapability[] {
  if (value === undefined || value === null) return fallback
  if (!Array.isArray(value)) throw new AppError('INVALID_ARGUMENT', 'capabilities must be an array')
  const picked = new Set<ModelCapability>()
  for (const item of value) {
    if (!isModelCapability(item)) {
      const allowed = MODEL_CAPABILITIES.join(', ')
      throw new AppError('INVALID_ARGUMENT', `capabilities must be among ${allowed}`)
    }
    picked.add(item)
  }
  // Text is always available: every member must be able to answer in words.
  picked.add('text')
  return MODEL_CAPABILITIES.filter((cap) => picked.has(cap))
}

function parseCapabilities(json: string): ModelCapability[] {
  try {
    const parsed: unknown = JSON.parse(json)
    if (!Array.isArray(parsed)) return ['text']
    const kept = parsed.filter(isModelCapability)
    return kept.length > 0 ? kept : ['text']
  } catch {
    return ['text']
  }
}

function toModelView(model: Model): ModelView {
  return {
    id: model.id,
    providerId: model.provider_id,
    modelKey: model.model_key,
    displayName: model.display_name,
    ctxWindow: model.ctx_window,
    priceIn: model.price_in,
    priceOut: model.price_out,
    currency: model.currency,
    capabilities: parseCapabilities(model.capabilities_json),
    enabled: model.enabled === 1,
  }
}

function validateBaseUrl(value: unknown, kind: Provider['kind']): string {
  const raw = readText(value ?? '', 'baseUrl', MAX_BASE_URL)
  if (raw && !isValidHttpUrl(raw)) {
    throw new AppError('INVALID_ARGUMENT', 'baseUrl must be an http(s) URL')
  }
  const normalized = normalizeBaseUrl(raw, kind)
  if (!normalized) throw new AppError('INVALID_ARGUMENT', 'baseUrl is required for this provider')
  if (!isValidHttpUrl(normalized)) {
    throw new AppError('INVALID_ARGUMENT', 'baseUrl must be an http(s) URL')
  }
  return normalized
}

export interface ProviderService {
  list(): ProviderView[]
  get(id: string): ProviderView
  create(input: unknown): ProviderView
  update(input: unknown): ProviderView
  remove(id: string): void
  createModel(input: unknown): ProviderView
  updateModel(input: unknown): ProviderView
  removeModel(id: string): ProviderView
  /** Decrypt the stored key for a provider (main-process only; never exposed over IPC). */
  revealKey(providerId: string): string | null
}

export function createProviderService(
  db: MarlDatabase,
  codec: SecretCodec = safeStorageCodec,
): ProviderService {
  const repos: Repositories = createRepositories(db)
  const membersOnModelStmt = db.prepare('SELECT COUNT(*) AS c FROM members WHERE model_id = ?')
  const membersOnProviderStmt = db.prepare(
    `SELECT COUNT(*) AS c FROM members m JOIN models mo ON m.model_id = mo.id WHERE mo.provider_id = ?`,
  )
  const detachUsageProvider = db.prepare(
    'UPDATE usage_logs SET provider_id = NULL WHERE provider_id = ?',
  )
  const detachUsageModel = db.prepare('UPDATE usage_logs SET model_id = NULL WHERE model_id = ?')
  const detachMessageModel = db.prepare('UPDATE messages SET model_id = NULL WHERE model_id = ?')

  function keyInfo(provider: Provider): { hasKey: boolean; keyHint: string | null } {
    const stored = provider.api_key_enc
    if (!stored) return { hasKey: false, keyHint: null }
    if (!isEncryptedSecret(stored)) return { hasKey: true, keyHint: null }
    try {
      return { hasKey: true, keyHint: maskSecret(decryptSecret(stored, codec)) }
    } catch {
      // Undecryptable ciphertext (e.g. copied DB from another machine): still
      // counts as configured so the user knows to re-enter it.
      return { hasKey: true, keyHint: null }
    }
  }

  function toProviderView(provider: Provider): ProviderView {
    const models = repos.models.listByProvider(provider.id).map(toModelView)
    const { hasKey, keyHint } = keyInfo(provider)
    return {
      id: provider.id,
      kind: provider.kind,
      name: provider.name,
      baseUrl: provider.base_url ?? '',
      enabled: provider.enabled === 1,
      createdAt: provider.created_at,
      hasKey,
      keyHint,
      models,
    }
  }

  function requireProvider(id: string): ProviderView {
    const provider = repos.providers.get(id)
    if (!provider) throw new AppError('NOT_FOUND', 'provider not found')
    return toProviderView(provider)
  }

  function readKind(value: unknown): Provider['kind'] {
    if (!isProviderKind(value)) throw new AppError('INVALID_ARGUMENT', 'unknown provider kind')
    return value
  }

  function validateModelFields(
    input: Record<string, unknown>,
    current?: Model,
  ): {
    model_key: string
    display_name: string
    ctx_window: number
    price_in: number
    price_out: number
    capabilities_json: string
    enabled: 0 | 1
  } {
    const modelKey = readName(input.modelKey, 'modelKey', MAX_MODEL_KEY)
    if (/\s/.test(modelKey)) {
      throw new AppError('INVALID_ARGUMENT', 'modelKey must not contain whitespace')
    }
    const displayNameInput =
      input.displayName === undefined
        ? (current?.display_name ?? '')
        : readText(input.displayName, 'displayName', MAX_DISPLAY_NAME)
    const displayName = displayNameInput || modelKey
    const ctxWindow = readInteger(
      input.ctxWindow,
      'ctxWindow',
      0,
      MAX_CTX_WINDOW,
      current?.ctx_window ?? 0,
    )
    const priceIn = readPrice(input.priceIn, 'priceIn', current?.price_in ?? 0)
    const priceOut = readPrice(input.priceOut, 'priceOut', current?.price_out ?? 0)
    const capabilities = readCapabilities(
      input.capabilities,
      current ? parseCapabilities(current.capabilities_json) : ['text'],
    )
    const enabled = readBoolean(input.enabled, 'enabled', current ? current.enabled === 1 : true)
    return {
      model_key: modelKey,
      display_name: displayName || modelKey,
      ctx_window: ctxWindow,
      price_in: priceIn,
      price_out: priceOut,
      capabilities_json: JSON.stringify(capabilities),
      enabled: enabled ? 1 : 0,
    }
  }

  return {
    list(): ProviderView[] {
      return repos.providers.list().map(toProviderView)
    },

    get(id: string): ProviderView {
      if (typeof id !== 'string' || !id) throw new AppError('INVALID_ARGUMENT', 'id is required')
      return requireProvider(id)
    },

    create(input: unknown): ProviderView {
      const raw = asRecord(input, 'provider')
      const kind = readKind(raw.kind)
      const name = readName(raw.name, 'name', MAX_NAME)
      const baseUrl = validateBaseUrl(raw.baseUrl, kind)
      const apiKey = readApiKey(raw.apiKey)
      const enabled = readBoolean(raw.enabled, 'enabled', true)
      let apiKeyEnc: string | null = null
      if (apiKey) apiKeyEnc = encryptSecret(apiKey, codec)
      const provider = repos.providers.create({
        kind,
        name,
        base_url: baseUrl,
        api_key_enc: apiKeyEnc,
        enabled: enabled ? 1 : 0,
      })
      return toProviderView(provider)
    },

    update(input: unknown): ProviderView {
      const raw = asRecord(input, 'provider')
      const id = readName(raw.id, 'id', 64)
      const current = repos.providers.get(id)
      if (!current) throw new AppError('NOT_FOUND', 'provider not found')
      const kind = readKind(raw.kind)
      const name = readName(raw.name, 'name', MAX_NAME)
      const baseUrl = validateBaseUrl(raw.baseUrl, kind)
      const enabled = readBoolean(raw.enabled, 'enabled', current.enabled === 1)
      const apiKey = readApiKey(raw.apiKey)
      const clearKey = raw.clearKey === true
      let apiKeyEnc = current.api_key_enc
      if (apiKey) apiKeyEnc = encryptSecret(apiKey, codec)
      else if (clearKey) apiKeyEnc = null
      // Guard: switching to a key-requiring kind without any key is allowed
      // (the user may fill it later), the UI will flag it as "Key 未配置".
      const updated = repos.providers.update(id, {
        kind,
        name,
        base_url: baseUrl,
        api_key_enc: apiKeyEnc,
        enabled: enabled ? 1 : 0,
      })
      if (!updated) throw new AppError('NOT_FOUND', 'provider not found')
      return toProviderView(updated)
    },

    remove(id: string): void {
      if (typeof id !== 'string' || !id) throw new AppError('INVALID_ARGUMENT', 'id is required')
      const current = repos.providers.get(id)
      if (!current) throw new AppError('NOT_FOUND', 'provider not found')
      const inUse = (membersOnProviderStmt.get(id) as { c: number }).c
      if (inUse > 0) {
        throw new AppError('CONFLICT', 'provider is used by members')
      }
      const models = repos.models.listByProvider(id)
      const run = db.transaction(() => {
        for (const model of models) {
          detachUsageModel.run(model.id)
          detachMessageModel.run(model.id)
        }
        detachUsageProvider.run(id)
        repos.providers.remove(id)
      })
      run()
    },

    createModel(input: unknown): ProviderView {
      const raw = asRecord(input, 'model')
      const providerId = readName(raw.providerId, 'providerId', 64)
      if (!repos.providers.get(providerId)) throw new AppError('NOT_FOUND', 'provider not found')
      const fields = validateModelFields(raw)
      repos.models.create({
        provider_id: providerId,
        model_key: fields.model_key,
        display_name: fields.display_name,
        ctx_window: fields.ctx_window,
        price_in: fields.price_in,
        price_out: fields.price_out,
        currency: 'USD',
        capabilities_json: fields.capabilities_json,
        enabled: fields.enabled,
      })
      return requireProvider(providerId)
    },

    updateModel(input: unknown): ProviderView {
      const raw = asRecord(input, 'model')
      const id = readName(raw.id, 'id', 64)
      const current = repos.models.get(id)
      if (!current) throw new AppError('NOT_FOUND', 'model not found')
      const fields = validateModelFields(raw, current)
      const updated = repos.models.update(id, {
        model_key: fields.model_key,
        display_name: fields.display_name,
        ctx_window: fields.ctx_window,
        price_in: fields.price_in,
        price_out: fields.price_out,
        capabilities_json: fields.capabilities_json,
        enabled: fields.enabled,
      })
      if (!updated) throw new AppError('NOT_FOUND', 'model not found')
      return requireProvider(current.provider_id)
    },

    removeModel(id: string): ProviderView {
      if (typeof id !== 'string' || !id) throw new AppError('INVALID_ARGUMENT', 'id is required')
      const current = repos.models.get(id)
      if (!current) throw new AppError('NOT_FOUND', 'model not found')
      const inUse = (membersOnModelStmt.get(id) as { c: number }).c
      if (inUse > 0) {
        throw new AppError('CONFLICT', 'model is used by members')
      }
      const run = db.transaction(() => {
        detachUsageModel.run(id)
        detachMessageModel.run(id)
        repos.models.remove(id)
      })
      run()
      return requireProvider(current.provider_id)
    },

    revealKey(providerId: string): string | null {
      const provider = repos.providers.get(providerId)
      if (!provider?.api_key_enc) return null
      if (!isEncryptedSecret(provider.api_key_enc)) return null
      return decryptSecret(provider.api_key_enc, codec)
    },
  }
}

// ---------------------------------------------------------------------------
// Process-wide singleton used by IPC handlers
// ---------------------------------------------------------------------------

let service: ProviderService | null = null

export function initProviderService(db: MarlDatabase): void {
  service = createProviderService(db)
}

export function getProviderService(): ProviderService {
  if (!service) throw new Error('provider service not initialised')
  return service
}
