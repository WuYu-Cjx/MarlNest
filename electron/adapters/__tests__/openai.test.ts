import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createOpenAiAdapter } from '../openai'
import { collectChunks, expectReject, startMock, writeSse } from './mockServer'

function sseData(payload: unknown): string {
  return `data: ${JSON.stringify(payload)}\n\n`
}

test('S18: OpenAI-compatible adapter streams thinking, text, usage and finish', async () => {
  const server = await startMock((_req, res) => {
    writeSse(res, [
      sseData({ choices: [{ delta: { reasoning_content: 'plan ' } }] }),
      sseData({ choices: [{ delta: { reasoning_content: 'first' } }] }),
      sseData({ choices: [{ delta: { content: 'Hel' } }] }),
      sseData({ choices: [{ delta: { content: 'lo' } }] }),
      sseData({ choices: [{ delta: {}, finish_reason: 'stop' }] }),
      sseData({ choices: [], usage: { prompt_tokens: 12, completion_tokens: 5 } }),
      'data: [DONE]\n\n',
    ])
  })
  try {
    const adapter = createOpenAiAdapter()
    const chunks = await collectChunks(
      adapter.chat({
        model: 'deepseek-reasoner',
        baseUrl: `${server.url}/v1`,
        apiKey: 'sk-unit-test-key',
        system: 'You are helpful.',
        maxTokens: 256,
        temperature: 0.2,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'What is in this image?' },
              { type: 'image', mime: 'image/png', dataBase64: 'QUJD' },
            ],
          },
        ],
      }),
    )
    assert.deepEqual(chunks.slice(0, 4), [
      { type: 'thinking', text: 'plan ' },
      { type: 'thinking', text: 'first' },
      { type: 'text', text: 'Hel' },
      { type: 'text', text: 'lo' },
    ])
    assert.deepEqual(chunks[4], {
      type: 'usage',
      inputTokens: 12,
      outputTokens: 5,
      estimated: false,
    })
    assert.deepEqual(chunks[5], { type: 'finish', reason: 'stop' })
    assert.equal(chunks.length, 6)

    assert.equal(server.requests.length, 1)
    const request = server.requests[0]!
    assert.equal(request.url, '/v1/chat/completions')
    assert.equal(request.headers.authorization, 'Bearer sk-unit-test-key')
    const body = request.json()
    assert.equal(body.model, 'deepseek-reasoner')
    assert.equal(body.stream, true)
    assert.deepEqual(body.stream_options, { include_usage: true })
    assert.equal(body.max_tokens, 256)
    assert.equal(body.temperature, 0.2)
    const messages = body.messages as Array<{ role: string; content: unknown }>
    assert.deepEqual(messages[0], { role: 'system', content: 'You are helpful.' })
    const parts = messages[1]!.content as Array<{ type: string; image_url?: { url: string } }>
    assert.equal(parts[1]!.type, 'image_url')
    assert.equal(parts[1]!.image_url?.url, 'data:image/png;base64,QUJD')
  } finally {
    await server.close()
  }
})

test('S18: missing usage falls back to estimation flagged estimated', async () => {
  const server = await startMock((_req, res) => {
    writeSse(res, [
      sseData({ choices: [{ delta: { content: 'hello world' } }] }),
      sseData({ choices: [{ delta: {}, finish_reason: 'stop' }] }),
      'data: [DONE]\n\n',
    ])
  })
  try {
    const adapter = createOpenAiAdapter()
    const chunks = await collectChunks(
      adapter.chat({
        model: 'm',
        baseUrl: `${server.url}/v1`,
        messages: [{ role: 'user', content: 'hi there' }],
      }),
    )
    const usage = chunks.find((chunk) => chunk.type === 'usage')
    assert.ok(usage && usage.type === 'usage')
    assert.equal(usage.estimated, true)
    assert.ok(usage.inputTokens > 0)
    assert.equal(usage.outputTokens, 3)
    const request = server.requests[0]!
    assert.equal(request.headers.authorization, undefined)
  } finally {
    await server.close()
  }
})

test('S20: 429 is retried twice with backoff and then succeeds', async () => {
  const server = await startMock((_req, res, attempt) => {
    if (attempt <= 2) {
      res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '0' })
      res.end('{"error":{"message":"rate limited"}}')
      return
    }
    writeSse(res, [
      sseData({ choices: [{ delta: { content: 'ok' } }] }),
      sseData({
        choices: [{ delta: {}, finish_reason: 'stop' }],
        usage: { prompt_tokens: 3, completion_tokens: 1 },
      }),
      'data: [DONE]\n\n',
    ])
  })
  try {
    const delays: number[] = []
    const adapter = createOpenAiAdapter({
      retryDelayMs: (attempt) => {
        delays.push(attempt)
        return 1
      },
    })
    const chunks = await collectChunks(
      adapter.chat({
        model: 'm',
        baseUrl: `${server.url}/v1`,
        apiKey: 'k',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    )
    assert.equal(server.requests.length, 3)
    assert.deepEqual(delays, [0, 1])
    assert.ok(chunks.some((chunk) => chunk.type === 'text' && chunk.text === 'ok'))
  } finally {
    await server.close()
  }
})

test('S20: three consecutive 429s surface rate_limit after three attempts', async () => {
  const server = await startMock((_req, res) => {
    res.writeHead(429, { 'content-type': 'application/json' })
    res.end('{"error":{"message":"rate limited"}}')
  })
  try {
    const adapter = createOpenAiAdapter({ retryDelayMs: () => 1 })
    const error = await expectReject(
      collectChunks(
        adapter.chat({
          model: 'm',
          baseUrl: `${server.url}/v1`,
          apiKey: 'sk-secret-key-should-not-leak',
          messages: [{ role: 'user', content: 'hi' }],
        }),
      ),
    )
    assert.equal(error.code, 'rate_limit')
    assert.equal(server.requests.length, 3)
    assert.ok(!String(error.message).includes('sk-secret-key-should-not-leak'))
  } finally {
    await server.close()
  }
})

test('S20: 401 maps to invalid_key', async () => {
  const server = await startMock((_req, res) => {
    res.writeHead(401, { 'content-type': 'application/json' })
    res.end('{"error":{"message":"Incorrect API key provided: sk-live-1234567890"}}')
  })
  try {
    const adapter = createOpenAiAdapter()
    const error = await expectReject(
      collectChunks(
        adapter.chat({
          model: 'm',
          baseUrl: `${server.url}/v1`,
          apiKey: 'sk-live-1234567890',
          messages: [{ role: 'user', content: 'hi' }],
        }),
      ),
    )
    assert.equal(error.code, 'invalid_key')
    assert.equal(server.requests.length, 1)
  } finally {
    await server.close()
  }
})

test('S18: gateways rejecting stream_options are retried without it', async () => {
  const server = await startMock((req, res, attempt) => {
    if (attempt === 1) {
      res.writeHead(400, { 'content-type': 'application/json' })
      res.end('{"error":{"message":"Unrecognized request argument supplied: stream_options"}}')
      return
    }
    assert.equal('stream_options' in req.json(), false)
    writeSse(res, [
      sseData({ choices: [{ delta: { content: 'ok' } }] }),
      sseData({
        choices: [{ delta: {}, finish_reason: 'stop' }],
        usage: { prompt_tokens: 2, completion_tokens: 1 },
      }),
      'data: [DONE]\n\n',
    ])
  })
  try {
    const adapter = createOpenAiAdapter()
    const chunks = await collectChunks(
      adapter.chat({
        model: 'm',
        baseUrl: `${server.url}/v1`,
        messages: [{ role: 'user', content: 'hi' }],
      }),
    )
    assert.equal(server.requests.length, 2)
    assert.ok(chunks.some((chunk) => chunk.type === 'text' && chunk.text === 'ok'))
  } finally {
    await server.close()
  }
})

test('S20: header timeout and user abort are classified separately', async () => {
  const stall = await startMock(() => {
    // Never respond: the socket stays open until closed.
  })
  try {
    const adapter = createOpenAiAdapter({ timeoutMs: 60 })
    const timedOut = await expectReject(
      collectChunks(
        adapter.chat({
          model: 'm',
          baseUrl: `${stall.url}/v1`,
          messages: [{ role: 'user', content: 'hi' }],
        }),
      ),
    )
    assert.equal(timedOut.code, 'timeout')

    const controller = new AbortController()
    const aborting = createOpenAiAdapter({ timeoutMs: 60_000 })
    const pending = collectChunks(
      aborting.chat({
        model: 'm',
        baseUrl: `${stall.url}/v1`,
        messages: [{ role: 'user', content: 'hi' }],
        signal: controller.signal,
      }),
    )
    setTimeout(() => controller.abort(), 30)
    const aborted = await expectReject(pending)
    assert.equal(aborted.code, 'aborted')
  } finally {
    await stall.close()
  }
})

test('S20: unreachable host maps to network error', async () => {
  const closed = await startMock((_req, res) => res.end())
  const url = `${closed.url}/v1`
  await closed.close()
  const adapter = createOpenAiAdapter({ timeoutMs: 2000 })
  const error = await expectReject(
    collectChunks(
      adapter.chat({
        model: 'm',
        baseUrl: url,
        messages: [{ role: 'user', content: 'hi' }],
      }),
    ),
  )
  assert.equal(error.code, 'network')
})

test('S18: plain JSON responses and streamed tool calls are normalised', async () => {
  const jsonServer = await startMock((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(
      JSON.stringify({
        choices: [
          {
            message: { content: 'plain answer', reasoning_content: 'because' },
            finish_reason: 'stop',
          },
        ],
        usage: { prompt_tokens: 4, completion_tokens: 2 },
      }),
    )
  })
  const toolServer = await startMock((_req, res) => {
    writeSse(res, [
      sseData({
        choices: [
          {
            delta: {
              tool_calls: [
                { index: 0, id: 'call_1', function: { name: 'lookup', arguments: '{"q":' } },
              ],
            },
          },
        ],
      }),
      sseData({
        choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"x"}' } }] } }],
      }),
      sseData({
        choices: [{ delta: {}, finish_reason: 'tool_calls' }],
        usage: { prompt_tokens: 5, completion_tokens: 3 },
      }),
      'data: [DONE]\n\n',
    ])
  })
  try {
    const adapter = createOpenAiAdapter()
    const plain = await collectChunks(
      adapter.chat({
        model: 'm',
        baseUrl: `${jsonServer.url}/v1`,
        messages: [{ role: 'user', content: 'hi' }],
      }),
    )
    assert.deepEqual(plain, [
      { type: 'thinking', text: 'because' },
      { type: 'text', text: 'plain answer' },
      { type: 'usage', inputTokens: 4, outputTokens: 2, estimated: false },
      { type: 'finish', reason: 'stop' },
    ])

    const tool = await collectChunks(
      adapter.chat({
        model: 'm',
        baseUrl: `${toolServer.url}/v1`,
        messages: [{ role: 'user', content: 'hi' }],
        tools: [{ name: 'lookup', description: 'find', parameters: { type: 'object' } }],
      }),
    )
    assert.deepEqual(tool[0], {
      type: 'tool_call',
      id: 'call_1',
      name: 'lookup',
      arguments: '{"q":"x"}',
    })
    assert.deepEqual(tool[tool.length - 1], { type: 'finish', reason: 'tool_call' })
  } finally {
    await jsonServer.close()
    await toolServer.close()
  }
})

test('S18: thinking effort maps to reasoning_effort and falls back when rejected', async () => {
  const accepting = await startMock((_req, res) => {
    writeSse(res, [
      sseData({ choices: [{ delta: { content: 'ok' } }] }),
      sseData({ choices: [{ delta: {}, finish_reason: 'stop' }] }),
      'data: [DONE]\n\n',
    ])
  })
  const rejecting = await startMock((req, res) => {
    if ('reasoning_effort' in req.json()) {
      res.writeHead(400, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { message: 'unknown reasoning_effort field' } }))
      return
    }
    writeSse(res, [
      sseData({ choices: [{ delta: { content: 'fallback' } }] }),
      sseData({ choices: [{ delta: {}, finish_reason: 'stop' }] }),
      'data: [DONE]\n\n',
    ])
  })
  try {
    const adapter = createOpenAiAdapter({ retryDelayMs: () => 1 })
    await collectChunks(
      adapter.chat({
        model: 'reasoner',
        baseUrl: `${accepting.url}/v1`,
        thinking: true,
        thinkingEffort: 3,
        messages: [{ role: 'user', content: 'hi' }],
      }),
    )
    assert.equal(accepting.requests[0]!.json().reasoning_effort, 'high')

    await collectChunks(
      adapter.chat({
        model: 'reasoner',
        baseUrl: `${rejecting.url}/v1`,
        thinking: true,
        thinkingEffort: 2,
        messages: [{ role: 'user', content: 'hi' }],
      }),
    )
    assert.equal(rejecting.requests.length, 3)
    assert.equal(rejecting.requests[0]!.json().reasoning_effort, 'medium')
    assert.equal(rejecting.requests[1]!.json().reasoning_effort, 'medium')
    assert.equal('reasoning_effort' in rejecting.requests[2]!.json(), false)
  } finally {
    await accepting.close()
    await rejecting.close()
  }
})
