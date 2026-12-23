import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createAnthropicAdapter } from '../anthropic'
import { collectChunks, expectReject, startMock, writeSse } from './mockServer'

function frame(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
}

test('S19: Anthropic adapter streams thinking, text, tool_use and usage', async () => {
  const server = await startMock((_req, res) => {
    writeSse(res, [
      frame('message_start', {
        type: 'message_start',
        message: { usage: { input_tokens: 15, output_tokens: 0 } },
      }),
      frame('content_block_start', {
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'thinking', thinking: '' },
      }),
      frame('content_block_delta', {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'thinking_delta', thinking: 'hmm' },
      }),
      frame('content_block_stop', { type: 'content_block_stop', index: 0 }),
      frame('content_block_start', {
        type: 'content_block_start',
        index: 1,
        content_block: { type: 'text', text: '' },
      }),
      frame('content_block_delta', {
        type: 'content_block_delta',
        index: 1,
        delta: { type: 'text_delta', text: 'Hi' },
      }),
      frame('content_block_delta', {
        type: 'content_block_delta',
        index: 1,
        delta: { type: 'text_delta', text: ' there' },
      }),
      frame('content_block_stop', { type: 'content_block_stop', index: 1 }),
      frame('content_block_start', {
        type: 'content_block_start',
        index: 2,
        content_block: { type: 'tool_use', id: 'toolu_1', name: 'lookup' },
      }),
      frame('content_block_delta', {
        type: 'content_block_delta',
        index: 2,
        delta: { type: 'input_json_delta', partial_json: '{"q":' },
      }),
      frame('content_block_delta', {
        type: 'content_block_delta',
        index: 2,
        delta: { type: 'input_json_delta', partial_json: '"x"}' },
      }),
      frame('content_block_stop', { type: 'content_block_stop', index: 2 }),
      frame('message_delta', {
        type: 'message_delta',
        delta: { stop_reason: 'tool_use' },
        usage: { output_tokens: 9 },
      }),
      frame('message_stop', { type: 'message_stop' }),
    ])
  })
  try {
    const adapter = createAnthropicAdapter()
    const chunks = await collectChunks(
      adapter.chat({
        model: 'claude-test',
        baseUrl: server.url,
        apiKey: 'sk-ant-test-key',
        system: 'Be brief.',
        messages: [
          { role: 'user', content: 'first' },
          {
            role: 'user',
            content: [
              { type: 'text', text: 'image' },
              { type: 'image', mime: 'image/jpeg', dataBase64: 'QUJD' },
            ],
          },
        ],
        tools: [{ name: 'lookup', description: 'find', parameters: { type: 'object' } }],
      }),
    )
    assert.deepEqual(chunks, [
      { type: 'thinking', text: 'hmm' },
      { type: 'text', text: 'Hi' },
      { type: 'text', text: ' there' },
      { type: 'tool_call', id: 'toolu_1', name: 'lookup', arguments: '{"q":"x"}' },
      { type: 'usage', inputTokens: 15, outputTokens: 9, estimated: false },
      { type: 'finish', reason: 'tool_call' },
    ])

    const request = server.requests[0]!
    assert.equal(request.url, '/v1/messages')
    assert.equal(request.headers['x-api-key'], 'sk-ant-test-key')
    assert.equal(request.headers['anthropic-version'], '2023-06-01')
    const body = request.json()
    assert.equal(body.model, 'claude-test')
    assert.equal(body.max_tokens, 4096)
    assert.equal(body.system, 'Be brief.')
    assert.equal(body.stream, true)
    const messages = body.messages as Array<{
      role: string
      content: Array<Record<string, unknown>>
    }>
    assert.equal(messages.length, 1)
    assert.equal(messages[0]!.content.length, 3)
    assert.deepEqual(messages[0]!.content[2], {
      type: 'image',
      source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' },
    })
    const tools = body.tools as Array<{ name: string; input_schema: unknown }>
    assert.equal(tools[0]!.name, 'lookup')
    assert.deepEqual(tools[0]!.input_schema, { type: 'object' })
  } finally {
    await server.close()
  }
})

test('S19: Anthropic requires a key before any network call', async () => {
  const adapter = createAnthropicAdapter()
  const error = await expectReject(
    collectChunks(
      adapter.chat({
        model: 'claude-test',
        baseUrl: 'http://127.0.0.1:1',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    ),
  )
  assert.equal(error.code, 'missing_key')
})

test('S19: Anthropic thinking is only enabled when max_tokens leaves budget', async () => {
  const server = await startMock((_req, res) => {
    writeSse(res, [
      frame('message_start', { type: 'message_start', message: { usage: { input_tokens: 2 } } }),
      frame('message_delta', {
        type: 'message_delta',
        delta: { stop_reason: 'end_turn' },
        usage: { output_tokens: 1 },
      }),
      frame('message_stop', { type: 'message_stop' }),
    ])
  })
  try {
    const adapter = createAnthropicAdapter()
    await collectChunks(
      adapter.chat({
        model: 'claude-test',
        baseUrl: server.url,
        apiKey: 'k',
        thinking: true,
        maxTokens: 4096,
        temperature: 0.4,
        messages: [{ role: 'user', content: 'hi' }],
      }),
    )
    const first = server.requests[0]!.json()
    assert.deepEqual(first.thinking, { type: 'enabled', budget_tokens: 1024 })
    assert.equal('temperature' in first, false)

    await collectChunks(
      adapter.chat({
        model: 'claude-test',
        baseUrl: server.url,
        apiKey: 'k',
        thinking: true,
        maxTokens: 2000,
        temperature: 0.4,
        messages: [{ role: 'user', content: 'hi' }],
      }),
    )
    const second = server.requests[1]!.json()
    assert.equal('thinking' in second, false)
    assert.equal(second.temperature, 0.4)
  } finally {
    await server.close()
  }
})

test('S19: Anthropic stream error events map to invalid_key', async () => {
  const server = await startMock((_req, res) => {
    writeSse(res, [
      frame('error', {
        type: 'error',
        error: { type: 'authentication_error', message: 'invalid x-api-key' },
      }),
    ])
  })
  try {
    const adapter = createAnthropicAdapter()
    const error = await expectReject(
      collectChunks(
        adapter.chat({
          model: 'claude-test',
          baseUrl: server.url,
          apiKey: 'sk-ant-wrong',
          messages: [{ role: 'user', content: 'hi' }],
        }),
      ),
    )
    assert.equal(error.code, 'invalid_key')
  } finally {
    await server.close()
  }
})

test('S19: Anthropic without usage falls back to estimated usage', async () => {
  const server = await startMock((_req, res) => {
    writeSse(res, [
      frame('content_block_start', {
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'text', text: '' },
      }),
      frame('content_block_delta', {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: 'hello' },
      }),
      frame('message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn' } }),
    ])
  })
  try {
    const adapter = createAnthropicAdapter()
    const chunks = await collectChunks(
      adapter.chat({
        model: 'claude-test',
        baseUrl: server.url,
        apiKey: 'k',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    )
    const usage = chunks.find((chunk) => chunk.type === 'usage')
    assert.ok(usage && usage.type === 'usage')
    assert.equal(usage.estimated, true)
    assert.ok(usage.inputTokens > 0)
    assert.ok(usage.outputTokens > 0)
    assert.deepEqual(chunks[chunks.length - 1], { type: 'finish', reason: 'stop' })
  } finally {
    await server.close()
  }
})

test('S19: thinking effort scales the Anthropic thinking budget', async () => {
  const server = await startMock((_req, res) => {
    writeSse(res, [
      frame('message_start', { type: 'message_start', message: { usage: { input_tokens: 2 } } }),
      frame('message_delta', {
        type: 'message_delta',
        delta: { stop_reason: 'end_turn' },
        usage: { output_tokens: 1 },
      }),
      frame('message_stop', { type: 'message_stop' }),
    ])
  })
  try {
    const adapter = createAnthropicAdapter()
    await collectChunks(
      adapter.chat({
        model: 'claude-test',
        baseUrl: server.url,
        apiKey: 'k',
        thinking: true,
        thinkingEffort: 3,
        maxTokens: 8192,
        messages: [{ role: 'user', content: 'hi' }],
      }),
    )
    assert.deepEqual(server.requests[0]!.json().thinking, {
      type: 'enabled',
      budget_tokens: 3072,
    })
  } finally {
    await server.close()
  }
})
