import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGeminiAdapter } from '../gemini'
import { collectChunks, expectReject, startMock, writeSse } from './mockServer'

function sseData(payload: unknown): string {
  return `data: ${JSON.stringify(payload)}\n\n`
}

test('S19: Gemini adapter maps inlineData, thought parts, usage and finish', async () => {
  const server = await startMock((_req, res) => {
    writeSse(res, [
      sseData({
        candidates: [{ content: { parts: [{ text: 'pondering', thought: true }] } }],
      }),
      sseData({
        candidates: [{ content: { parts: [{ text: 'Hello' }] } }],
      }),
      sseData({
        candidates: [{ content: { parts: [{ text: ' world' }] }, finishReason: 'STOP' }],
        usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 3, thoughtsTokenCount: 2 },
      }),
    ])
  })
  try {
    const adapter = createGeminiAdapter()
    const chunks = await collectChunks(
      adapter.chat({
        model: 'models/gemini-2.5-flash',
        baseUrl: server.url,
        apiKey: 'AIza-test-key',
        system: 'Be brief.',
        maxTokens: 512,
        temperature: 0.3,
        thinking: true,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'describe' },
              { type: 'image', mime: 'image/png', dataBase64: 'QUJD' },
            ],
          },
        ],
        tools: [{ name: 'lookup', description: 'find', parameters: { type: 'object' } }],
      }),
    )
    assert.deepEqual(chunks, [
      { type: 'thinking', text: 'pondering' },
      { type: 'text', text: 'Hello' },
      { type: 'text', text: ' world' },
      { type: 'usage', inputTokens: 7, outputTokens: 5, estimated: false },
      { type: 'finish', reason: 'stop' },
    ])
    const request = server.requests[0]!
    assert.equal(request.url, '/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse')
    assert.equal(request.headers['x-goog-api-key'], 'AIza-test-key')
    assert.ok(!request.url.includes('AIza'))
    const body = request.json()
    assert.deepEqual(body.systemInstruction, { parts: [{ text: 'Be brief.' }] })
    assert.deepEqual(body.generationConfig, {
      maxOutputTokens: 512,
      temperature: 0.3,
      thinkingConfig: { includeThoughts: true },
    })
    const contents = body.contents as Array<{ role: string; parts: Array<Record<string, unknown>> }>
    assert.equal(contents[0]!.role, 'user')
    assert.deepEqual(contents[0]!.parts[1], {
      inlineData: { mimeType: 'image/png', data: 'QUJD' },
    })
    const tools = body.tools as Array<{ functionDeclarations: Array<{ name: string }> }>
    assert.equal(tools[0]!.functionDeclarations[0]!.name, 'lookup')
  } finally {
    await server.close()
  }
})

test('S19: Gemini requires a key before any network call', async () => {
  const adapter = createGeminiAdapter()
  const error = await expectReject(
    collectChunks(
      adapter.chat({
        model: 'gemini-2.5-flash',
        baseUrl: 'http://127.0.0.1:1',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    ),
  )
  assert.equal(error.code, 'missing_key')
})

test('S19: Gemini safety finish and prompt blocking report content_filter', async () => {
  const safety = await startMock((_req, res) => {
    writeSse(res, [
      sseData({
        candidates: [{ content: { parts: [{ text: 'partial' }] }, finishReason: 'SAFETY' }],
        usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 1 },
      }),
    ])
  })
  const blocked = await startMock((_req, res) => {
    writeSse(res, [sseData({ promptFeedback: { blockReason: 'SAFETY' } })])
  })
  try {
    const adapter = createGeminiAdapter()
    const safetyChunks = await collectChunks(
      adapter.chat({
        model: 'gemini-2.5-flash',
        baseUrl: safety.url,
        apiKey: 'k',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    )
    assert.deepEqual(safetyChunks[safetyChunks.length - 1], {
      type: 'finish',
      reason: 'content_filter',
    })

    const blockedChunks = await collectChunks(
      adapter.chat({
        model: 'gemini-2.5-flash',
        baseUrl: blocked.url,
        apiKey: 'k',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    )
    assert.deepEqual(blockedChunks[blockedChunks.length - 1], {
      type: 'finish',
      reason: 'content_filter',
    })
    const usage = blockedChunks.find((chunk) => chunk.type === 'usage')
    assert.ok(usage && usage.type === 'usage' && usage.estimated === true)
  } finally {
    await safety.close()
    await blocked.close()
  }
})

test('S19: Gemini functionCall parts become tool_call chunks', async () => {
  const server = await startMock((_req, res) => {
    writeSse(res, [
      sseData({
        candidates: [
          {
            content: { parts: [{ functionCall: { name: 'lookup', args: { q: 'x' } } }] },
            finishReason: 'STOP',
          },
        ],
        usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2 },
      }),
    ])
  })
  try {
    const adapter = createGeminiAdapter()
    const chunks = await collectChunks(
      adapter.chat({
        model: 'gemini-2.5-flash',
        baseUrl: server.url,
        apiKey: 'k',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    )
    assert.deepEqual(chunks[0], {
      type: 'tool_call',
      id: 'call_1',
      name: 'lookup',
      arguments: '{"q":"x"}',
    })
    assert.deepEqual(chunks[chunks.length - 1], { type: 'finish', reason: 'stop' })
  } finally {
    await server.close()
  }
})

test('S19: Gemini REST errors map to classified LlmError codes', async () => {
  const keyServer = await startMock((_req, res) => {
    res.writeHead(400, { 'content-type': 'application/json' })
    res.end(
      JSON.stringify({
        error: {
          code: 400,
          message: 'API key not valid. Please pass a valid API key.',
          status: 'INVALID_ARGUMENT',
        },
      }),
    )
  })
  const quota = await startMock((_req, res) => {
    res.writeHead(429, { 'content-type': 'application/json' })
    res.end(
      JSON.stringify({ error: { code: 429, message: 'quota', status: 'RESOURCE_EXHAUSTED' } }),
    )
  })
  try {
    const adapter = createGeminiAdapter({ retryDelayMs: () => 1 })
    const keyError = await expectReject(
      collectChunks(
        adapter.chat({
          model: 'gemini-2.5-flash',
          baseUrl: keyServer.url,
          apiKey: 'bad',
          messages: [{ role: 'user', content: 'hi' }],
        }),
      ),
    )
    assert.equal(keyError.code, 'invalid_key')

    const quotaError = await expectReject(
      collectChunks(
        adapter.chat({
          model: 'gemini-2.5-flash',
          baseUrl: quota.url,
          apiKey: 'k',
          messages: [{ role: 'user', content: 'hi' }],
        }),
      ),
    )
    assert.equal(quotaError.code, 'rate_limit')
    assert.equal(quota.requests.length, 3)
  } finally {
    await keyServer.close()
    await quota.close()
  }
})

test('S19: thinking effort maps to Gemini thinkingBudget', async () => {
  const server = await startMock((_req, res) => {
    writeSse(res, [sseData({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] })])
  })
  try {
    const adapter = createGeminiAdapter()
    await collectChunks(
      adapter.chat({
        model: 'gemini-2.5-flash',
        baseUrl: server.url,
        apiKey: 'k',
        thinking: true,
        thinkingEffort: 2,
        maxTokens: 8192,
        messages: [{ role: 'user', content: 'hi' }],
      }),
    )
    const body = server.requests[0]!.json() as {
      generationConfig: { thinkingConfig: Record<string, unknown> }
    }
    assert.deepEqual(body.generationConfig.thinkingConfig, {
      includeThoughts: true,
      thinkingBudget: 4096,
    })
  } finally {
    await server.close()
  }
})
