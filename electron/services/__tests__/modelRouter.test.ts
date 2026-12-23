/**
 * Model routing / escalation ladder: cheap-first for simple questions,
 * deep-thinking for complex ones, explicit composer deep-think override, and
 * answer-quality based escalation.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Model } from '@shared/types'
import {
  classifyComplexity,
  modelCapabilities,
  modelSupportsThinking,
  planModelAttempts,
  shouldEscalateAnswer,
} from '../modelRouter'

function makeModel(
  id: string,
  options: { priceIn?: number; priceOut?: number; thinking?: boolean } = {},
): Model {
  return {
    id,
    provider_id: 'p1',
    model_key: id,
    display_name: id,
    ctx_window: 100_000,
    price_in: options.priceIn ?? 1,
    price_out: options.priceOut ?? 2,
    currency: 'USD',
    capabilities_json: options.thinking ? JSON.stringify(['text', 'thinking']) : JSON.stringify(['text']),
    enabled: 1,
  }
}

const cheap = makeModel('cheap', { priceIn: 0.1, priceOut: 0.2 })
const bound = makeModel('bound', { priceIn: 1, priceOut: 2 })
const strong = makeModel('strong', { priceIn: 10, priceOut: 30, thinking: true })
const strongPlain = makeModel('strong-plain', { priceIn: 8, priceOut: 20 })
const all = [cheap, bound, strong, strongPlain]

test('model capabilities parse safely', () => {
  assert.deepEqual(modelCapabilities(strong), ['text', 'thinking'])
  assert.equal(modelSupportsThinking(strong), true)
  assert.equal(modelSupportsThinking(bound), false)
  assert.deepEqual(
    modelCapabilities({ ...bound, capabilities_json: '{bad json' }),
    [],
  )
})

test('classifyComplexity: short plain questions are simple, analysis/attachments/long text are complex', () => {
  assert.equal(classifyComplexity('你好', false), 'simple')
  assert.equal(classifyComplexity('今天适合发布吗', false), 'simple')
  assert.equal(classifyComplexity('帮我分析一下这个架构方案', false), 'complex')
  assert.equal(classifyComplexity('why does this deadlock happen', false), 'complex')
  assert.equal(classifyComplexity('看看这个附件', true), 'complex')
  assert.equal(classifyComplexity('好'.repeat(160), false), 'complex')
  assert.equal(classifyComplexity('', false), 'simple')
})

test('simple question starts on the cheapest model without thinking, then escalates', () => {
  const attempts = planModelAttempts({
    boundModel: bound,
    enabledModels: all,
    content: '你好',
    hasAttachments: false,
    deepThink: false,
  })
  assert.equal(attempts[0]?.model.id, 'cheap')
  assert.equal(attempts[0]?.thinking, false)
  assert.equal(attempts[0]?.stage, 'primary')
  assert.equal(attempts[1]?.model.id, 'bound')
  assert.equal(attempts[1]?.thinking, false)
  const strongAttempt = attempts.find((item) => item.model.id === 'strong')
  assert.ok(strongAttempt)
  assert.equal(strongAttempt?.thinking, true)
  // No duplicated (model, thinking) pairs.
  const keys = attempts.map((item) => `${item.model.id}:${item.thinking}`)
  assert.equal(new Set(keys).size, keys.length)
})

test('simple question with thinking-capable bound model escalates to bound+thinking before others', () => {
  const thinkingBound = makeModel('bound-t', { priceIn: 1, priceOut: 2, thinking: true })
  const attempts = planModelAttempts({
    boundModel: thinkingBound,
    enabledModels: [cheap, thinkingBound, strong],
    content: '在吗',
    hasAttachments: false,
    deepThink: false,
  })
  assert.deepEqual(
    attempts.map((item) => `${item.model.id}:${item.thinking}`),
    ['cheap:false', 'bound-t:true', 'strong:true'],
  )
})

test('complex question starts on the bound model with thinking when supported', () => {
  const thinkingBound = makeModel('bound-t', { priceIn: 1, priceOut: 2, thinking: true })
  const attempts = planModelAttempts({
    boundModel: thinkingBound,
    enabledModels: [cheap, thinkingBound, strong],
    content: '请分析并设计一个高并发架构',
    hasAttachments: false,
    deepThink: false,
  })
  assert.equal(attempts[0]?.model.id, 'bound-t')
  assert.equal(attempts[0]?.thinking, true)
  assert.equal(attempts[0]?.stage, 'primary')
  assert.ok(attempts.some((item) => item.model.id === 'strong' && item.thinking))
  assert.ok(!attempts.some((item) => item.model.id === 'cheap'))
})

test('composer deepThink forces thinking even on simple questions', () => {
  const attempts = planModelAttempts({
    boundModel: bound,
    enabledModels: all,
    content: '你好',
    hasAttachments: false,
    deepThink: true,
  })
  // Bound model cannot think: use the strongest thinking model first.
  assert.equal(attempts[0]?.model.id, 'strong')
  assert.equal(attempts[0]?.thinking, true)
  assert.equal(attempts[0]?.stage, 'primary')
  assert.ok(attempts.every((item) => item.thinking))

  const thinkingBound = makeModel('bound-t', { priceIn: 1, priceOut: 2, thinking: true })
  const withBound = planModelAttempts({
    boundModel: thinkingBound,
    enabledModels: [cheap, thinkingBound, strong],
    content: '你好',
    hasAttachments: false,
    deepThink: true,
  })
  assert.equal(withBound[0]?.model.id, 'bound-t')
  assert.equal(withBound[0]?.thinking, true)
  assert.equal(withBound[1]?.model.id, 'strong')
  assert.ok(withBound.every((item) => item.thinking))
})

test('no thinking model and deepThink still yields a single attempt', () => {
  const attempts = planModelAttempts({
    boundModel: bound,
    enabledModels: [bound, strongPlain],
    content: '你好',
    hasAttachments: false,
    deepThink: true,
  })
  assert.equal(attempts.length, 1)
  assert.equal(attempts[0]?.model.id, 'bound')
})

test('shouldEscalateAnswer flags errors, empty output and short refusals', () => {
  assert.equal(shouldEscalateAnswer('正常回答', 'stop'), false)
  assert.equal(shouldEscalateAnswer('', 'stop'), true)
  assert.equal(shouldEscalateAnswer('   ', 'stop'), true)
  assert.equal(shouldEscalateAnswer('正常回答', 'error'), true)
  assert.equal(shouldEscalateAnswer('抱歉，我无法回答这个问题', 'stop'), true)
  assert.equal(shouldEscalateAnswer('I am sorry, I cannot help with that.', 'stop'), true)
  assert.equal(shouldEscalateAnswer('作为一个人工智能，我不能给出投资建议', 'stop'), true)
  // Long answers mentioning these phrases are not treated as refusals.
  assert.equal(
    shouldEscalateAnswer(`抱歉，我无法直接回答，但可以分步说明：${'详细步骤。'.repeat(100)}`, 'stop'),
    false,
  )
})
