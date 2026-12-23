import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openDatabase } from '../db'
import { createProviderService } from '../providers'
import { AppError } from '../errors'
import { SECRET_PREFIX, type SecretCodec } from '../secretVault'

const fakeCodec: SecretCodec = {
  isAvailable: () => true,
  encrypt: (plain) => Buffer.from([...plain].reverse().join(''), 'utf8'),
  decrypt: (payload) => [...payload.toString('utf8')].reverse().join(''),
}

function setup(): {
  db: ReturnType<typeof openDatabase>
  service: ReturnType<typeof createProviderService>
} {
  const db = openDatabase(':memory:')
  return { db, service: createProviderService(db, fakeCodec) }
}

function expectCode(fn: () => unknown, code: string): void {
  try {
    fn()
    assert.fail(`expected AppError ${code}`)
  } catch (error) {
    assert.ok(error instanceof AppError, `expected AppError, got ${String(error)}`)
    assert.equal(error.code, code)
  }
}

test('S16: create provider persists with default base URL and empty models', () => {
  const { db, service } = setup()
  const view = service.create({ kind: 'ollama', name: '  Local Ollama  ', baseUrl: '' })
  assert.equal(view.name, 'Local Ollama')
  assert.equal(view.baseUrl, 'http://localhost:11434/v1')
  assert.equal(view.enabled, true)
  assert.equal(view.hasKey, false)
  assert.equal(view.keyHint, null)
  assert.deepEqual(view.models, [])
  assert.equal(service.list().length, 1)
  db.close()
})

test('S16: provider and multiple models round-trip in order', () => {
  const { db, service } = setup()
  const provider = service.create({
    kind: 'openai_compat',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1/',
  })
  assert.equal(provider.baseUrl, 'https://api.deepseek.com/v1')
  service.createModel({
    providerId: provider.id,
    modelKey: 'deepseek-reasoner',
    ctxWindow: 64000,
    priceIn: 0.55,
    priceOut: 2.19,
  })
  const withChat = service.createModel({
    providerId: provider.id,
    modelKey: 'deepseek-chat',
    displayName: 'DeepSeek Chat',
    ctxWindow: 128000,
    priceIn: 0.27,
    priceOut: 1.1,
    capabilities: ['text', 'tools'],
  })
  assert.equal(withChat.models.length, 2)
  assert.deepEqual(
    withChat.models.map((model) => model.modelKey),
    ['deepseek-chat', 'deepseek-reasoner'],
  )
  const reasoner = withChat.models[1]!
  assert.equal(reasoner.displayName, 'deepseek-reasoner')
  assert.deepEqual(reasoner.capabilities, ['text'])
  assert.equal(reasoner.currency, 'USD')
  assert.equal(withChat.models[0]!.capabilities.join(','), 'text,tools')
  db.close()
})

test('S16: validation rejects malformed provider and model input', () => {
  const { db, service } = setup()
  expectCode(
    () => service.create({ kind: 'bogus', name: 'x', baseUrl: 'https://a.test' }),
    'INVALID_ARGUMENT',
  )
  expectCode(
    () => service.create({ kind: 'openai', name: '   ', baseUrl: 'https://a.test' }),
    'INVALID_ARGUMENT',
  )
  expectCode(
    () => service.create({ kind: 'openai', name: 'x', baseUrl: 'ftp://a.test' }),
    'INVALID_ARGUMENT',
  )
  expectCode(
    () => service.create({ kind: 'openai_compat', name: 'x', baseUrl: '' }),
    'INVALID_ARGUMENT',
  )

  const provider = service.create({ kind: 'openai', name: 'OpenAI', baseUrl: '' })
  assert.equal(provider.baseUrl, 'https://api.openai.com/v1')
  expectCode(
    () => service.createModel({ providerId: provider.id, modelKey: 'gpt 4' }),
    'INVALID_ARGUMENT',
  )
  expectCode(
    () => service.createModel({ providerId: provider.id, modelKey: 'gpt-4o', priceIn: -1 }),
    'INVALID_ARGUMENT',
  )
  expectCode(
    () => service.createModel({ providerId: provider.id, modelKey: 'gpt-4o', ctxWindow: 1.5 }),
    'INVALID_ARGUMENT',
  )
  expectCode(
    () =>
      service.createModel({ providerId: provider.id, modelKey: 'gpt-4o', capabilities: ['audio'] }),
    'INVALID_ARGUMENT',
  )
  expectCode(() => service.createModel({ providerId: 'missing', modelKey: 'gpt-4o' }), 'NOT_FOUND')
  db.close()
})

test('S17: API key is sealed in the database and only a masked hint reaches views', () => {
  const { db, service } = setup()
  const secret = 'sk-test-1234567890abcd'
  const created = service.create({
    kind: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: secret,
  })
  assert.equal(created.hasKey, true)
  assert.equal(created.keyHint, '****abcd')
  assert.ok(!JSON.stringify(created).includes(secret))

  const row = db.prepare('SELECT api_key_enc FROM providers WHERE id = ?').get(created.id) as {
    api_key_enc: string
  }
  assert.ok(row.api_key_enc.startsWith(SECRET_PREFIX))
  assert.ok(!row.api_key_enc.includes(secret))
  assert.equal(service.revealKey(created.id), secret)

  // Update without a new key keeps the stored one.
  const kept = service.update({
    id: created.id,
    kind: 'openai',
    name: 'OpenAI Renamed',
    baseUrl: 'https://api.openai.com/v1',
  })
  assert.equal(kept.hasKey, true)
  assert.equal(kept.keyHint, '****abcd')
  assert.equal(service.revealKey(created.id), secret)

  // A new key replaces it.
  const replaced = service.update({
    id: created.id,
    kind: 'openai',
    name: 'OpenAI Renamed',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'sk-other-key-0000wxyz',
  })
  assert.equal(replaced.keyHint, '****wxyz')
  assert.equal(service.revealKey(created.id), 'sk-other-key-0000wxyz')

  // clearKey removes it, an empty apiKey string is treated as omitted.
  const emptied = service.update({
    id: created.id,
    kind: 'openai',
    name: 'OpenAI Renamed',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '   ',
  })
  assert.equal(emptied.hasKey, true)
  const cleared = service.update({
    id: created.id,
    kind: 'openai',
    name: 'OpenAI Renamed',
    baseUrl: 'https://api.openai.com/v1',
    clearKey: true,
  })
  assert.equal(cleared.hasKey, false)
  assert.equal(cleared.keyHint, null)
  assert.equal(service.revealKey(created.id), null)
  db.close()
})

test('S16: deleting a model or provider in use fails with CONFLICT', () => {
  const { db, service } = setup()
  const provider = service.create({ kind: 'openai', name: 'OpenAI', baseUrl: '' })
  const withModel = service.createModel({ providerId: provider.id, modelKey: 'gpt-4o-mini' })
  const modelId = withModel.models[0]!.id

  db.prepare("INSERT INTO positions (id, key) VALUES ('pos1', 'engineer')").run()
  db.prepare(
    "INSERT INTO members (id, name, position_id, model_id, created_at) VALUES ('m1', 'Alice', 'pos1', ?, '2026-01-01T00:00:00.000Z')",
  ).run(modelId)

  expectCode(() => service.removeModel(modelId), 'CONFLICT')
  expectCode(() => service.remove(provider.id), 'CONFLICT')

  db.prepare("DELETE FROM members WHERE id = 'm1'").run()
  const afterModelDelete = service.removeModel(modelId)
  assert.deepEqual(afterModelDelete.models, [])

  service.remove(provider.id)
  assert.equal(service.list().length, 0)
  db.close()
})

test('S16: deleting models detaches historical usage rows instead of failing', () => {
  const { db, service } = setup()
  const provider = service.create({ kind: 'openai', name: 'OpenAI', baseUrl: '' })
  const modelId = service.createModel({ providerId: provider.id, modelKey: 'gpt-4o-mini' })
    .models[0]!.id
  db.prepare(
    "INSERT INTO rooms (id, type, name, created_at) VALUES ('r1', 'direct', 'chat', '2026-01-01T00:00:00.000Z')",
  ).run()
  db.prepare(
    "INSERT INTO usage_logs (id, ts, room_id, model_id, provider_id, kind, tokens_in, tokens_out) VALUES ('u1', '2026-01-01T00:00:00.000Z', 'r1', ?, ?, 'chat', 10, 20)",
  ).run(modelId, provider.id)

  service.removeModel(modelId)
  const row = db
    .prepare("SELECT model_id, provider_id, tokens_in, tokens_out FROM usage_logs WHERE id = 'u1'")
    .get() as {
    model_id: string | null
    provider_id: string | null
    tokens_in: number
    tokens_out: number
  }
  assert.equal(row.model_id, null)
  assert.equal(row.provider_id, provider.id)
  assert.equal(row.tokens_in, 10)
  assert.equal(row.tokens_out, 20)

  service.remove(provider.id)
  const detached = db.prepare("SELECT provider_id FROM usage_logs WHERE id = 'u1'").get() as {
    provider_id: string | null
  }
  assert.equal(detached.provider_id, null)
  db.close()
})
