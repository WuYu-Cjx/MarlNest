/**
 * S21: usage accounting (cost maths, formatting, service persistence + broadcast).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openDatabase } from '../db'
import { createRepositories } from '../db/repositories'
import { createUsageService } from '../usage'
import {
  computeCostUsd,
  convertUsd,
  formatCompactTokens,
  formatCost,
  formatDurationMs,
  roundUsd,
} from '@shared/usage'
import { IPC_CHANNELS } from '@shared/ipc'

test('S21: computeCostUsd matches manual arithmetic within 0.01', () => {
  // 1,200 input @ $3 / 1M + 800 output @ $15 / 1M = 0.0036 + 0.012 = 0.0156
  assert.equal(computeCostUsd(1200, 800, 3, 15), 0.0156)
  // 1M in / 1M out
  assert.equal(computeCostUsd(1_000_000, 0, 2.5, 10), 2.5)
  assert.equal(computeCostUsd(0, 1_000_000, 2.5, 10), 10)
  // Guards: negatives / NaN collapse to zero
  assert.equal(computeCostUsd(-5, 100, 1, 1), computeCostUsd(0, 100, 1, 1))
  assert.equal(computeCostUsd(Number.NaN, Number.NaN, 1, 1), 0)
  assert.equal(roundUsd(0.1 + 0.2), 0.3)
})

test('S21: currency conversion and cost formatting', () => {
  assert.equal(convertUsd(1, 'USD', 7.2), 1)
  assert.equal(convertUsd(1, 'CNY', 7.2), 7.2)
  assert.equal(convertUsd(1, 'CNY', 0), 1)
  assert.equal(convertUsd(2, 'usd', 7), 2)

  assert.equal(formatCost(0.0156, { currency: 'USD', locale: 'en-US' }), '$0.0156')
  assert.equal(formatCost(0.000123, { currency: 'USD', locale: 'en-US' }), '$0.000123')
  assert.equal(formatCost(12.345, { currency: 'USD', locale: 'en-US' }), '$12.35')
  assert.equal(formatCost(0, { currency: 'USD', locale: 'en-US' }), '$0.00')
  const cny = formatCost(1, { currency: 'CNY', fxRate: 7.2, locale: 'zh-CN' })
  assert.ok(cny.includes('7.20'), `expected 7.20 in ${cny}`)
})

test('S21: compact token and duration formatting', () => {
  assert.equal(formatCompactTokens(0), '0')
  assert.equal(formatCompactTokens(999), '999')
  assert.equal(formatCompactTokens(42100), '42.1K')
  assert.equal(formatCompactTokens(128000), '128K')
  assert.equal(formatCompactTokens(1_000_000), '1M')
  assert.equal(formatCompactTokens(2_500_000), '2.5M')
  assert.equal(formatDurationMs(250), '250ms')
  assert.equal(formatDurationMs(1500), '1.5s')
  assert.equal(formatDurationMs(61_000), '1m01s')
})

test('S21: usage service records cost, stores context and broadcasts usage:new', () => {
  const db = openDatabase(':memory:')
  const repos = createRepositories(db)
  const provider = repos.providers.create({
    kind: 'openai_compat',
    name: 'Fake',
    base_url: 'http://127.0.0.1:1/v1',
    enabled: 1,
  })
  const model = repos.models.create({
    provider_id: provider.id,
    model_key: 'fake-model',
    display_name: 'Fake Model',
    ctx_window: 128000,
    price_in: 2.5,
    price_out: 10,
    currency: 'USD',
    capabilities_json: '{}',
    enabled: 1,
  })
  const room = repos.rooms.create({
    type: 'direct',
    name: 'room',
    mode: null,
    secretary_member_id: null,
    max_rounds: 0,
    token_budget: 0,
    model_id: model.id,
  })
  const message = repos.messages.create({
    room_id: room.id,
    role: 'assistant',
    content: 'hi',
    thinking: '',
    status: 'done',
    model_id: model.id,
    tokens_in: 1000,
    tokens_out: 500,
    ttft_ms: 320,
    latency_ms: 900,
    cost_usd: 0,
  })
  const events: Array<{ channel: string; payload: unknown }> = []
  const service = createUsageService(db, {
    repos,
    emit: (channel, payload) => events.push({ channel, payload }),
  })
  const view = service.record({
    roomId: room.id,
    modelId: model.id,
    providerId: provider.id,
    messageId: message.id,
    kind: 'chat',
    tokensIn: 1000,
    tokensOut: 500,
    ttftMs: 320,
    latencyMs: 900,
    ok: true,
    context: [
      { key: 'system', tokens: 40, count: 1 },
      { key: 'history', tokens: 960, count: 2 },
    ],
  })
  // (1000 * 2.5 + 500 * 10) / 1e6 = 0.0075
  assert.equal(view.costUsd, 0.0075)
  assert.equal(view.messageId, message.id)
  assert.equal(view.providerId, provider.id)

  const stored = repos.usageLogs.get(view.id)
  assert.ok(stored)
  assert.equal(stored.tokens_in, 1000)
  assert.equal(stored.tokens_out, 500)
  assert.equal(stored.cost_usd, 0.0075)
  assert.equal(stored.kind, 'chat')
  const context = JSON.parse(stored.context_json) as {
    categories: Array<{ key: string; tokens: number; count: number }>
  }
  assert.equal(context.categories.length, 7)
  assert.equal(context.categories.find((item) => item.key === 'history')?.tokens, 960)
  assert.equal(context.categories.find((item) => item.key === 'system')?.count, 1)

  assert.equal(events.length, 1)
  assert.equal(events[0]?.channel, IPC_CHANNELS.usageNew)
  assert.equal((events[0]?.payload as { id: string }).id, view.id)

  // Failed request with no model still records a row with zero cost.
  const failed = service.record({
    roomId: room.id,
    kind: 'memory',
    tokensIn: 12,
    tokensOut: 0,
    ttftMs: 0,
    latencyMs: 5,
    ok: false,
    errorCode: 'rate_limit',
  })
  assert.equal(failed.costUsd, 0)
  assert.equal(failed.ok, false)
  assert.equal(failed.errorCode, 'rate_limit')
  assert.equal(repos.usageLogs.listByRoom(room.id).length, 2)
  db.close()
})
