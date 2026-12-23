import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openDatabase } from '../db'
import { createRepositories } from '../db/repositories'
import { createLlmService } from '../llm'
import { AppError } from '../errors'
import { collectChunks, startMock, writeSse } from '../../adapters/__tests__/mockServer'

function okStream(res: Parameters<typeof writeSse>[0]): void {
  writeSse(res, [
    `data: ${JSON.stringify({ choices: [{ delta: { content: 'OK' } }] })}\n\n`,
    `data: ${JSON.stringify({
      choices: [{ delta: {}, finish_reason: 'stop' }],
      usage: { prompt_tokens: 3, completion_tokens: 1 },
    })}\n\n`,
    'data: [DONE]\n\n',
  ])
}

test('S20: testConnection succeeds and never returns the key', async () => {
  const server = await startMock((req, res) => {
    if (req.headers.authorization !== 'Bearer sk-probe-secret-1234') {
      res.writeHead(401, { 'content-type': 'application/json' })
      res.end('{"error":{"message":"bad key"}}')
      return
    }
    okStream(res)
  })
  try {
    const service = createLlmService(null)
    const result = await service.testConnection({
      kind: 'openai_compat',
      baseUrl: `${server.url}/v1`,
      modelKey: 'probe-model',
      apiKey: 'sk-probe-secret-1234',
    })
    assert.equal(result.ok, true)
    assert.equal(result.errorCode, null)
    assert.equal(result.model, 'probe-model')
    assert.ok(result.latencyMs >= 0)
    assert.ok(!JSON.stringify(result).includes('sk-probe-secret-1234'))
    const probe = server.requests[0]!
    assert.equal(probe.url, '/v1/chat/completions')
    assert.equal(probe.json().model, 'probe-model')
    assert.equal(probe.json().max_tokens, 8)
    assert.equal(probe.json().stream, true)
  } finally {
    await server.close()
  }
})

test('S20: 401 from a wrong key reports invalid_key without the key', async () => {
  const secret = 'sk-wrong-key-abcdef123456'
  const server = await startMock((_req, res) => {
    res.writeHead(401, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: { message: `Incorrect API key provided: ${secret}` } }))
  })
  try {
    const service = createLlmService(null)
    const result = await service.testConnection({
      kind: 'openai_compat',
      baseUrl: `${server.url}/v1`,
      modelKey: 'probe-model',
      apiKey: secret,
    })
    assert.equal(result.ok, false)
    assert.equal(result.errorCode, 'invalid_key')
    assert.ok(!JSON.stringify(result).includes(secret))
  } finally {
    await server.close()
  }
})

test('S20: missing key / bad base URL fail fast without touching the network', () => {
  const service = createLlmService(null)
  return Promise.all([
    service
      .testConnection({
        kind: 'openai_compat',
        baseUrl: 'http://127.0.0.1:1/v1',
        modelKey: 'm',
      })
      .then((result) => {
        assert.equal(result.ok, false)
        assert.equal(result.errorCode, 'missing_key')
      }),
    service
      .testConnection({ kind: 'openai_compat', baseUrl: '', modelKey: 'm', apiKey: 'k' })
      .then((result) => {
        assert.equal(result.ok, false)
        assert.equal(result.errorCode, 'bad_request')
      }),
  ]).then(async () => {
    await assert.rejects(
      () => service.testConnection({ kind: 'bogus', baseUrl: '', modelKey: 'm' }),
      (error: unknown) => error instanceof AppError && error.code === 'INVALID_ARGUMENT',
    )
    await assert.rejects(
      () => service.testConnection({ kind: 'openai', baseUrl: '', modelKey: '  ' }),
      (error: unknown) => error instanceof AppError && error.code === 'INVALID_ARGUMENT',
    )
  })
})

test('S20: ollama works without a key and probe timeout is classified', async () => {
  const server = await startMock((_req, res) => okStream(res))
  const stall = await startMock(() => {
    // never responds
  })
  try {
    const service = createLlmService(null)
    const ollama = await service.testConnection({
      kind: 'ollama',
      baseUrl: `${server.url}/v1`,
      modelKey: 'llama3',
    })
    assert.equal(ollama.ok, true)

    const timedOut = await service.testConnection(
      { kind: 'ollama', baseUrl: `${stall.url}/v1`, modelKey: 'llama3' },
      { overallTimeoutMs: 60 },
    )
    assert.equal(timedOut.ok, false)
    assert.equal(timedOut.errorCode, 'timeout')
  } finally {
    await server.close()
    await stall.close()
  }
})

test('S20: content filter finish is surfaced as content_filter', async () => {
  const server = await startMock((_req, res) => {
    writeSse(res, [
      `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'content_filter' }] })}\n\n`,
      'data: [DONE]\n\n',
    ])
  })
  try {
    const service = createLlmService(null)
    const result = await service.testConnection({
      kind: 'openai_compat',
      baseUrl: `${server.url}/v1`,
      modelKey: 'm',
      apiKey: 'k',
    })
    assert.equal(result.ok, false)
    assert.equal(result.errorCode, 'content_filter')
  } finally {
    await server.close()
  }
})

test('S18: chatWithModel resolves the stored provider and streams chunks', async () => {
  const db = openDatabase(':memory:')
  const repos = createRepositories(db)
  const server = await startMock((_req, res) => {
    writeSse(res, [
      `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: 'think' } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: { content: 'answer' } }] })}\n\n`,
      `data: ${JSON.stringify({
        choices: [{ delta: {}, finish_reason: 'stop' }],
        usage: { prompt_tokens: 6, completion_tokens: 2 },
      })}\n\n`,
      'data: [DONE]\n\n',
    ])
  })
  try {
    const provider = repos.providers.create({
      kind: 'ollama',
      name: 'Local',
      base_url: `${server.url}/v1`,
      api_key_enc: null,
      enabled: 1,
    })
    const model = repos.models.create({
      provider_id: provider.id,
      model_key: 'llama3',
      display_name: 'Llama 3',
      ctx_window: 8192,
      price_in: 0,
      price_out: 0,
      currency: 'USD',
      capabilities_json: '["text"]',
      enabled: 1,
    })
    const service = createLlmService(repos)
    const chunks = await collectChunks(
      service.chatWithModel(model.id, {
        system: 'sys',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    )
    assert.deepEqual(chunks, [
      { type: 'thinking', text: 'think' },
      { type: 'text', text: 'answer' },
      { type: 'usage', inputTokens: 6, outputTokens: 2, estimated: false },
      { type: 'finish', reason: 'stop' },
    ])
    const probe = server.requests[0]!
    assert.equal(probe.json().model, 'llama3')
    assert.equal(probe.headers.authorization, undefined)

    await assert.rejects(
      () =>
        collectChunks(
          service.chatWithModel('missing-model', { messages: [{ role: 'user', content: 'hi' }] }),
        ),
      (error: unknown) => (error as { code?: string }).code === 'no_model',
    )
  } finally {
    await server.close()
    db.close()
  }
})
