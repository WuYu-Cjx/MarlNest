/**
 * S22/S24/S26: prompt assembly, context trimming, quote prefix and the
 * resume overlap filter.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildDirectContext,
  buildQuotePrefix,
  CONTINUE_PROMPT,
  formatPromptUserContent,
} from '../context'
import { ResumeOverlapFilter } from '../chat'
import { REPLY_CONTENT_MAX, truncateChars, type ReplySnapshot } from '@shared/chat'

const TEST_SYSTEM_PROMPT = 'You are Marl, a helpful AI assistant. Never use emoji.'

test('S22: context keeps the system prompt and trims old history to fit the window', () => {
  const history = []
  for (let index = 0; index < 12; index += 1) {
    history.push({
      role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
      content: `message number ${index} ${'lorem ipsum '.repeat(8)}`,
    })
  }
  const built = buildDirectContext({
    system: TEST_SYSTEM_PROMPT,
    history,
    ctxWindow: 260,
    reserveTokens: 40,
  })
  assert.ok(built.trimmedCount > 0, 'expected older messages to be trimmed')
  assert.equal(built.messages.length, history.length - built.trimmedCount)
  // The newest message must always survive.
  const lastHistory = built.messages[built.messages.length - 1]
  assert.ok(String(lastHistory?.content).includes('message number 11'))
  assert.equal(built.breakdown.find((item) => item.key === 'system')?.count, 1)
  assert.ok((built.breakdown.find((item) => item.key === 'history')?.tokens ?? 0) > 0)
})

test('S22: at least the latest user message is kept even when it exceeds the window', () => {
  const built = buildDirectContext({
    system: 'sys',
    history: [{ role: 'user', content: 'x'.repeat(4000) }],
    ctxWindow: 100,
  })
  assert.equal(built.messages.length, 1)
  assert.equal(built.trimmedCount, 0)
})

test('S24: continuation appends the assistant prefix and the continue instruction', () => {
  const built = buildDirectContext({
    system: 'sys',
    history: [{ role: 'user', content: 'Count to ten.' }],
    continuation: 'One, two, ',
    ctxWindow: 0,
  })
  assert.equal(built.messages.length, 3)
  assert.deepEqual(built.messages[1], { role: 'assistant', content: 'One, two, ' })
  assert.deepEqual(built.messages[2], { role: 'user', content: CONTINUE_PROMPT })
})

test('S26: quote prefix carries the snapshot, truncates at 1000 chars and counts as reference', () => {
  const long = 'a'.repeat(1500)
  const snapshot: ReplySnapshot = {
    messageId: 'm1',
    role: 'assistant',
    speaker: 'Demo Model',
    excerpt: 'short excerpt',
    content: truncateChars(long, REPLY_CONTENT_MAX),
  }
  assert.equal(snapshot.content.length, REPLY_CONTENT_MAX)
  const prefix = buildQuotePrefix(snapshot)
  assert.ok(prefix.startsWith('[Quoted message from Demo Model]\n'))
  assert.ok(prefix.includes('[End of quoted message]'))
  assert.equal(prefix.includes('a'.repeat(1001)), false)

  const prompt = formatPromptUserContent('What do you mean?', snapshot)
  assert.ok(prompt.includes('[Current message]\nWhat do you mean?'))
  assert.ok(prompt.startsWith('[Quoted message from Demo Model]'))

  const built = buildDirectContext({
    system: 'sys',
    history: [{ role: 'user', content: 'What do you mean?', reply: snapshot }],
    ctxWindow: 0,
  })
  const reference = built.breakdown.find((item) => item.key === 'reference')
  assert.equal(reference?.count, 1)
  assert.ok((reference?.tokens ?? 0) > 200)
  assert.ok(String(built.messages[0]?.content).startsWith('[Quoted message from Demo Model]'))
})

test('S24: ResumeOverlapFilter strips a repeated suffix of at least 8 chars', () => {
  const previous = 'The quick brown fox '
  const filter = new ResumeOverlapFilter(previous)
  const continuation =
    'The quick brown fox jumps over the lazy dog. Pack my box with five dozen liquor jugs.'
  const first = filter.push(continuation.slice(0, 30))
  assert.equal(first, '')
  const second = filter.push(continuation.slice(30))
  const rest = second + filter.flush()
  assert.equal(rest, 'jumps over the lazy dog. Pack my box with five dozen liquor jugs.')
  // Once resolved, later chunks pass straight through.
  assert.equal(filter.push(' tail'), ' tail')

  // Overlap shorter than the minimum is preserved.
  const shortFilter = new ResumeOverlapFilter(previous)
  assert.equal(shortFilter.push(' fox') + shortFilter.flush(), ' fox')

  // A normal continuation streams through untouched.
  const plainFilter = new ResumeOverlapFilter(previous)
  assert.equal(plainFilter.push('jumps') + plainFilter.flush(), 'jumps')
})
