import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SseParser, parseSseJson } from '../sse'
import { estimateMessagesTokens, estimateTokens } from '../estimate'
import { classifyHttpStatus, parseRetryAfter } from '../errors'
import { joinUrl } from '../types'
import { anthropicMessagesEndpoint, mapAnthropicMessages, mapAnthropicStop } from '../anthropic'
import { geminiStreamEndpoint, mapGeminiContents, mapGeminiFinish } from '../gemini'
import { mapOpenAiFinish } from '../openai'

test('S18: SseParser dispatches events split across chunks and CRLF lines', () => {
  const parser = new SseParser()
  const first = parser.feed('event: message\r\ndata: {"a":')
  assert.equal(first.length, 0)
  const second = parser.feed('1}\r\n\r\ndata: second\n')
  assert.equal(second.length, 1)
  assert.deepEqual(second[0], { event: 'message', data: '{"a":1}' })
  const third = parser.feed('\n')
  assert.deepEqual(third, [{ data: 'second' }])
})

test('S18: SseParser ignores comments, joins multi-line data and flushes trailing events', () => {
  const parser = new SseParser()
  const events = parser.feed(': keepalive\ndata: line1\ndata: line2\n\nid: 7\ndata: tail')
  assert.deepEqual(events, [{ data: 'line1\nline2' }])
  const flushed = parser.flush()
  assert.deepEqual(flushed, [{ data: 'tail', id: '7' }])
})

test('S18: parseSseJson rejects invalid JSON with an LlmError', () => {
  assert.deepEqual(parseSseJson('{"ok":true}'), { ok: true })
  assert.throws(() => parseSseJson('{nope'), /malformed SSE json/)
})

test('S18: token estimation counts CJK per character and others per four', () => {
  assert.equal(estimateTokens(''), 0)
  assert.equal(estimateTokens('abcd'), 1)
  assert.equal(estimateTokens('abcdefgh'), 2)
  assert.equal(estimateTokens('你好世界'), 4)
  const tokens = estimateMessagesTokens(
    [
      { role: 'user', content: 'hello world!!' },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'hi' },
          { type: 'image', mime: 'image/png', dataBase64: 'AAAA' },
        ],
      },
    ],
    'system',
  )
  assert.ok(tokens > 256)
})

test('S20: classifyHttpStatus maps upstream failures to stable codes', () => {
  assert.equal(classifyHttpStatus(401, ''), 'invalid_key')
  assert.equal(classifyHttpStatus(403, ''), 'invalid_key')
  assert.equal(classifyHttpStatus(429, ''), 'rate_limit')
  assert.equal(classifyHttpStatus(404, ''), 'model_not_found')
  assert.equal(classifyHttpStatus(504, ''), 'timeout')
  assert.equal(classifyHttpStatus(500, ''), 'server')
  assert.equal(
    classifyHttpStatus(400, '{"error":{"message":"Incorrect API key provided"}}'),
    'invalid_key',
  )
  assert.equal(
    classifyHttpStatus(
      400,
      '{"error":{"message":"API key not valid. Please pass a valid API key."}}',
    ),
    'invalid_key',
  )
  assert.equal(
    classifyHttpStatus(400, '{"error":{"message":"Blocked by content filter policy"}}'),
    'content_filter',
  )
  assert.equal(classifyHttpStatus(400, '{"error":{"message":"bad json"}}'), 'bad_request')
  assert.equal(classifyHttpStatus(418, 'nope'), 'unknown')
})

test('S20: parseRetryAfter accepts seconds and HTTP dates', () => {
  assert.equal(parseRetryAfter('2'), 2000)
  assert.equal(parseRetryAfter(' 0 '), 0)
  assert.equal(parseRetryAfter(null), undefined)
  assert.equal(parseRetryAfter('garbage'), undefined)
  const now = Date.parse('2026-01-01T00:00:00.000Z')
  assert.equal(parseRetryAfter('Thu, 01 Jan 2026 00:00:05 GMT', now), 5000)
})

test('S18/S19: endpoint and mapping helpers', () => {
  assert.equal(
    joinUrl('https://api.test/v1/', '/chat/completions'),
    'https://api.test/v1/chat/completions',
  )
  assert.equal(
    anthropicMessagesEndpoint('https://api.anthropic.com'),
    'https://api.anthropic.com/v1/messages',
  )
  assert.equal(
    anthropicMessagesEndpoint('https://proxy.test/v1/'),
    'https://proxy.test/v1/messages',
  )
  assert.equal(
    geminiStreamEndpoint('https://generativelanguage.googleapis.com', 'models/gemini-2.5-flash'),
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse',
  )
  assert.equal(
    geminiStreamEndpoint('https://proxy.test/v1beta', 'gemini-2.5-pro'),
    'https://proxy.test/v1beta/models/gemini-2.5-pro:streamGenerateContent?alt=sse',
  )
  assert.equal(mapOpenAiFinish('stop'), 'stop')
  assert.equal(mapOpenAiFinish('length'), 'length')
  assert.equal(mapOpenAiFinish('content_filter'), 'content_filter')
  assert.equal(mapOpenAiFinish('tool_calls'), 'tool_call')
  assert.equal(mapAnthropicStop('end_turn'), 'stop')
  assert.equal(mapAnthropicStop('max_tokens'), 'length')
  assert.equal(mapAnthropicStop('tool_use'), 'tool_call')
  assert.equal(mapAnthropicStop('refusal'), 'content_filter')
  assert.equal(mapGeminiFinish('STOP'), 'stop')
  assert.equal(mapGeminiFinish('MAX_TOKENS'), 'length')
  assert.equal(mapGeminiFinish('SAFETY'), 'content_filter')
})

test('S19: message mapping merges consecutive roles and maps images', () => {
  const merged = mapAnthropicMessages([
    { role: 'user', content: 'one' },
    {
      role: 'user',
      content: [
        { type: 'text', text: 'two' },
        { type: 'image', mime: 'image/png', dataBase64: 'QUJD' },
      ],
    },
    { role: 'assistant', content: 'three' },
  ])
  assert.equal(merged.length, 2)
  assert.equal(merged[0]!.role, 'user')
  assert.equal(merged[0]!.content.length, 3)
  assert.equal(merged[0]!.content[2]!.source?.media_type, 'image/png')
  assert.equal(merged[1]!.role, 'assistant')

  const contents = mapGeminiContents([
    { role: 'user', content: 'look' },
    {
      role: 'user',
      content: [
        { type: 'text', text: 'at this' },
        { type: 'image', mime: 'image/jpeg', dataBase64: 'QUJD' },
      ],
    },
    { role: 'assistant', content: 'seen' },
  ])
  assert.equal(contents.length, 2)
  assert.equal(contents[0]!.role, 'user')
  assert.equal(contents[0]!.parts.length, 3)
  assert.equal(contents[0]!.parts[2]!.inlineData?.mimeType, 'image/jpeg')
  assert.equal(contents[1]!.role, 'model')
})
