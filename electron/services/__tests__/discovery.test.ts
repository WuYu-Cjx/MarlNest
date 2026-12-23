import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createLlmService } from '../llm'
import { startMock } from '../../adapters/__tests__/mockServer'
import {
  anthropicModelsEndpoint,
  geminiModelsEndpoint,
  openAiModelsEndpoint,
} from '../../adapters/modelList'

test('discovery: endpoint builders tolerate trailing slashes and versioned paths', () => {
  assert.equal(openAiModelsEndpoint('https://api.deepseek.com/v1/'), 'https://api.deepseek.com/v1/models')
  assert.equal(
    openAiModelsEndpoint('https://api.openai.com/v1/chat/completions'),
    'https://api.openai.com/v1/models',
  )
  assert.equal(
    openAiModelsEndpoint('https://openrouter.ai/api/v1'),
    'https://openrouter.ai/api/v1/models',
  )
  assert.equal(anthropicModelsEndpoint('https://api.anthropic.com'), 'https://api.anthropic.com/v1/models')
  assert.equal(anthropicModelsEndpoint('https://api.anthropic.com/v1/'), 'https://api.anthropic.com/v1/models')
  assert.equal(
    geminiModelsEndpoint('https://generativelanguage.googleapis.com'),
    'https://generativelanguage.googleapis.com/v1beta/models',
  )
  assert.equal(
    geminiModelsEndpoint('https://generativelanguage.googleapis.com/v1beta'),
    'https://generativelanguage.googleapis.com/v1beta/models',
  )
})

test('discovery: OpenAI-compatible /models lists ids with the Bearer key', async () => {
  const secret = 'sk-discovery-secret-1234'
  const server = await startMock((req, res) => {
    if (req.headers.authorization !== `Bearer ${secret}`) {
      res.writeHead(401, { 'content-type': 'application/json' })
      res.end('{"error":{"message":"bad key"}}')
      return
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(
      JSON.stringify({
        object: 'list',
        data: [
          { id: 'deepseek-chat', object: 'model', owned_by: 'deepseek' },
          { id: 'deepseek-reasoner', object: 'model', owned_by: 'deepseek' },
          { id: 'deepseek-chat', object: 'model' },
        ],
      }),
    )
  })
  try {
    const service = createLlmService(null)
    const result = await service.discoverModels({
      kind: 'openai_compat',
      baseUrl: `${server.url}/v1`,
      apiKey: secret,
    })
    assert.equal(result.ok, true)
    assert.equal(result.errorCode, null)
    assert.deepEqual(
      result.models.map((model) => model.modelKey),
      ['deepseek-chat', 'deepseek-reasoner'],
    )
    assert.equal(result.models[0]?.displayName, 'deepseek-chat')
    assert.deepEqual(result.models[0]?.capabilities, ['text'])
    assert.ok(result.models[1]?.capabilities.includes('thinking'))
    assert.equal(server.requests[0]?.method, 'GET')
    assert.equal(server.requests[0]?.url, '/v1/models')
    assert.ok(!JSON.stringify(result).includes(secret))
  } finally {
    await server.close()
  }
})

test('discovery: OpenRouter metadata maps context, pricing and capabilities', async () => {
  const server = await startMock((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(
      JSON.stringify({
        data: [
          {
            id: 'openai/gpt-4o',
            name: 'OpenAI: GPT-4o',
            context_length: 128000,
            architecture: { input_modalities: ['text', 'image'], modality: 'text+image->text' },
            pricing: { prompt: '0.0000025', completion: '0.00001' },
            supported_parameters: ['tools', 'temperature'],
          },
          {
            id: 'deepseek/deepseek-r1',
            name: 'DeepSeek: R1',
            context_length: 64000,
            pricing: { prompt: '0.0000004', completion: '0.0000016' },
            supported_parameters: ['reasoning'],
          },
        ],
      }),
    )
  })
  try {
    const service = createLlmService(null)
    const result = await service.discoverModels({
      kind: 'openrouter',
      baseUrl: `${server.url}/v1`,
      apiKey: 'sk-or-test',
    })
    assert.equal(result.ok, true)
    assert.equal(result.models.length, 2)
    const gpt = result.models[0]!
    assert.equal(gpt.modelKey, 'openai/gpt-4o')
    assert.equal(gpt.displayName, 'OpenAI: GPT-4o')
    assert.equal(gpt.ctxWindow, 128000)
    assert.equal(gpt.priceIn, 2.5)
    assert.equal(gpt.priceOut, 10)
    assert.ok(gpt.capabilities.includes('image'))
    assert.ok(gpt.capabilities.includes('tools'))
    const r1 = result.models[1]!
    assert.equal(r1.priceIn, 0.4)
    assert.equal(r1.priceOut, 1.6)
    assert.ok(r1.capabilities.includes('thinking'))
    assert.ok(!r1.capabilities.includes('image'))
  } finally {
    await server.close()
  }
})

test('discovery: Anthropic /v1/models uses x-api-key and follows pagination', async () => {
  const server = await startMock((req, res) => {
    assert.equal(req.headers['x-api-key'], 'sk-ant-test')
    assert.equal(req.headers['anthropic-version'], '2023-06-01')
    res.writeHead(200, { 'content-type': 'application/json' })
    if (req.url.includes('after_id=')) {
      res.end(
        JSON.stringify({
          data: [{ id: 'claude-haiku-4-5', display_name: 'Claude Haiku 4.5' }],
          has_more: false,
        }),
      )
      return
    }
    res.end(
      JSON.stringify({
        data: [{ id: 'claude-sonnet-4-5', display_name: 'Claude Sonnet 4.5' }],
        has_more: true,
        last_id: 'claude-sonnet-4-5',
      }),
    )
  })
  try {
    const service = createLlmService(null)
    const result = await service.discoverModels({
      kind: 'anthropic',
      baseUrl: server.url,
      apiKey: 'sk-ant-test',
    })
    assert.equal(result.ok, true)
    assert.deepEqual(
      result.models.map((model) => model.modelKey),
      ['claude-sonnet-4-5', 'claude-haiku-4-5'],
    )
    assert.equal(result.models[0]?.displayName, 'Claude Sonnet 4.5')
    assert.equal(result.models[0]?.ctxWindow, 200000)
    assert.ok(result.models[0]?.capabilities.includes('tools'))
    assert.equal(server.requests.length, 2)
    assert.ok(server.requests[0]?.url.startsWith('/v1/models'))
    assert.ok(server.requests[1]?.url.includes('after_id=claude-sonnet-4-5'))
  } finally {
    await server.close()
  }
})

test('discovery: Gemini lists generateContent models and filters embeddings', async () => {
  const server = await startMock((req, res) => {
    assert.equal(req.headers['x-goog-api-key'], 'gemini-key')
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(
      JSON.stringify({
        models: [
          {
            name: 'models/gemini-2.5-pro',
            displayName: 'Gemini 2.5 Pro',
            inputTokenLimit: 1048576,
            supportedGenerationMethods: ['generateContent', 'countTokens'],
          },
          {
            name: 'models/text-embedding-004',
            displayName: 'Text Embedding 004',
            supportedGenerationMethods: ['embedContent'],
          },
          {
            name: 'models/gemini-2.0-flash',
            displayName: 'Gemini 2.0 Flash',
            inputTokenLimit: 1048576,
            supportedGenerationMethods: ['generateContent'],
          },
        ],
      }),
    )
  })
  try {
    const service = createLlmService(null)
    const result = await service.discoverModels({
      kind: 'gemini',
      baseUrl: server.url,
      apiKey: 'gemini-key',
    })
    assert.equal(result.ok, true)
    assert.deepEqual(
      result.models.map((model) => model.modelKey),
      ['gemini-2.5-pro', 'gemini-2.0-flash'],
    )
    assert.equal(result.models[0]?.displayName, 'Gemini 2.5 Pro')
    assert.equal(result.models[0]?.ctxWindow, 1048576)
    assert.ok(result.models[0]?.capabilities.includes('image'))
    assert.ok(result.models[0]?.capabilities.includes('thinking'))
    assert.equal(server.requests[0]?.url.startsWith('/v1beta/models'), true)
  } finally {
    await server.close()
  }
})

test('discovery: failures classify without leaking the key', async () => {
  const secret = 'sk-wrong-discovery-key-9999'
  const server = await startMock((_req, res) => {
    res.writeHead(401, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: { message: `Incorrect API key provided: ${secret}` } }))
  })
  try {
    const service = createLlmService(null)
    const denied = await service.discoverModels({
      kind: 'openai',
      baseUrl: `${server.url}/v1`,
      apiKey: secret,
    })
    assert.equal(denied.ok, false)
    assert.equal(denied.errorCode, 'invalid_key')
    assert.deepEqual(denied.models, [])
    assert.ok(!JSON.stringify(denied).includes(secret))

    const missing = await service.discoverModels({
      kind: 'openai_compat',
      baseUrl: 'http://127.0.0.1:1/v1',
    })
    assert.equal(missing.ok, false)
    assert.equal(missing.errorCode, 'missing_key')

    const badUrl = await service.discoverModels({
      kind: 'openai_compat',
      baseUrl: '',
      apiKey: 'k',
    })
    assert.equal(badUrl.ok, false)
    assert.equal(badUrl.errorCode, 'bad_request')
  } finally {
    await server.close()
  }
})

test('discovery: a server without a model list endpoint reports bad_request', async () => {
  const server = await startMock((_req, res) => {
    res.writeHead(404, { 'content-type': 'text/plain' })
    res.end('not found')
  })
  try {
    const service = createLlmService(null)
    const result = await service.discoverModels({
      kind: 'openai_compat',
      baseUrl: `${server.url}/v1`,
      apiKey: 'sk-test',
    })
    assert.equal(result.ok, false)
    assert.equal(result.errorCode, 'bad_request')
  } finally {
    await server.close()
  }
})
