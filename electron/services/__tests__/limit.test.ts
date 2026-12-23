/**
 * S51: limit engine wired into the direct-chat send path. Verifies that a
 * blocked send writes nothing, a confirmed pass transfers to the next run,
 * and a stream that crosses the hard stop is persisted as paused_limit.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase } from '../db'
import { createRepositories } from '../db/repositories'
import { initSettingsServiceWithRepo } from '../settings'
import { createDashboardService } from '../dashboard'
import { createChatService, type ChatService } from '../chat'
import type { LlmService, ChatWithModelRequest } from '../llm'
import type { FinishReason } from '../../adapters/types'
import { AppError } from '../errors'

function setup(chunks = 1) {
  const dir = mkdtempSync(join(tmpdir(), 'marl-limit-'))
  const db = openDatabase(join(dir, 'test.db'))
  const repos = createRepositories(db)
  initSettingsServiceWithRepo(repos.settings)
  const dashboard = createDashboardService({ db, repos })
  const provider = repos.providers.create({
    kind: 'openai_compat',
    name: 'Fake',
    base_url: 'http://127.0.0.1:1/v1',
    enabled: 1,
  })
  const model = repos.models.create({
    provider_id: provider.id,
    model_key: 'muse',
    display_name: 'Muse',
    ctx_window: 10000,
    price_in: 1,
    price_out: 2,
    currency: 'USD',
    capabilities_json: '{}',
    enabled: 1,
  })
  const room = repos.rooms.create({
    type: 'direct',
    name: 'Room',
    mode: null,
    secretary_member_id: null,
    max_rounds: 0,
    token_budget: 0,
    model_id: model.id,
  })
  const llm: LlmService = {
    resolveModelEndpoint() {
      return {
        provider: {} as never,
        model: {} as never,
        baseUrl: 'http://127.0.0.1:1/v1',
        apiKey: undefined,
      }
    },
    async *chatWithModel(_modelId: string, _request: ChatWithModelRequest) {
      yield { type: 'usage' as const, inputTokens: 6500, outputTokens: 2000, estimated: false }
      for (let i = 0; i < chunks; i += 1) {
        yield { type: 'text' as const, text: 'x' }
      }
      yield { type: 'finish' as const, reason: 'stop' as FinishReason }
    },
    async testConnection() {
      throw new Error('not used')
    },
    async discoverModels() {
      throw new Error('not used')
    },
  }
  const service: ChatService = createChatService({
    db,
    llm,
    limits: dashboard,
    skipRecovery: true,
  })
  return { db, dir, repos, dashboard, room, service }
}

function enableLimit(ctx: ReturnType<typeof setup>, value: number): void {
  ctx.repos.settings.set('tokenLimitEnabled', '1')
  ctx.repos.settings.set('tokenLimitPeriod', 'day')
  ctx.repos.settings.set('tokenLimitValue', String(value))
  initSettingsServiceWithRepo(ctx.repos.settings)
}

function seedUsage(ctx: ReturnType<typeof setup>, tokens: number): void {
  ctx.repos.usageLogs.create({
    room_id: ctx.room.id,
    member_id: null,
    model_id: null,
    provider_id: null,
    message_id: null,
    kind: 'chat',
    tokens_in: tokens,
    tokens_out: 0,
    cost_usd: 0,
    ttft_ms: 0,
    latency_ms: 0,
    ok: 1,
    error_code: null,
    context_json: '{}',
  })
}

function count(ctx: ReturnType<typeof setup>, table: string): number {
  return Number((ctx.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n)
}

test('S51: a hard-blocked send writes no run and no message', () => {
  const ctx = setup()
  try {
    enableLimit(ctx, 10000)
    seedUsage(ctx, 8000)
    assert.throws(
      () => ctx.service.send({ roomId: ctx.room.id, content: 'hello' }),
      (error: unknown) => error instanceof AppError && error.code === 'LIMIT_BLOCK',
    )
    assert.equal(count(ctx, 'runs'), 0)
    assert.equal(count(ctx, 'messages'), 0)
    assert.equal(ctx.repos.limitEvents.page(0, 10).items[0]?.kind, 'block')
  } finally {
    ctx.db.close()
    rmSync(ctx.dir, { recursive: true, force: true })
  }
})

test('S51: room confirmation lets the next send complete', async () => {
  const ctx = setup(4)
  try {
    enableLimit(ctx, 10000)
    seedUsage(ctx, 6500)
    assert.throws(
      () => ctx.service.send({ roomId: ctx.room.id, content: 'hello' }),
      (error: unknown) => error instanceof AppError && error.code === 'LIMIT_CONFIRM',
    )
    assert.equal(count(ctx, 'messages'), 0)
    const decision = ctx.dashboard.confirmLimit({
      roomId: ctx.room.id,
      estimatedTokens: 0,
      maxTokens: 0,
    })
    assert.ok(decision.grantedTokens > 0)
    const result = ctx.service.send({ roomId: ctx.room.id, content: 'hello' })
    await ctx.service.awaitRun(result.run.id)
    assert.equal(ctx.repos.messages.get(result.assistantMessage.id)?.status, 'done')
    assert.ok(ctx.repos.messages.get(result.assistantMessage.id)!.content.includes('x'))
  } finally {
    ctx.db.close()
    rmSync(ctx.dir, { recursive: true, force: true })
  }
})

test('S51: streaming past the grant pauses the run with paused_limit', async () => {
  const ctx = setup(80)
  try {
    enableLimit(ctx, 10000)
    seedUsage(ctx, 6500)
    assert.throws(() => ctx.service.send({ roomId: ctx.room.id, content: 'hello' }), AppError)
    ctx.dashboard.confirmLimit({ roomId: ctx.room.id, estimatedTokens: 0, maxTokens: 0 })
    const result = ctx.service.send({ roomId: ctx.room.id, content: 'hello' })
    await ctx.service.awaitRun(result.run.id)
    const message = ctx.repos.messages.get(result.assistantMessage.id)
    assert.equal(message?.status, 'paused_limit')
    assert.equal(ctx.repos.runs.get(result.run.id)?.status, 'paused_limit')
    assert.ok(
      ctx.repos.limitEvents.page(0, 20).items.some((item) => item.kind === 'block'),
      'hard stop must be recorded in limit_events',
    )
  } finally {
    ctx.db.close()
    rmSync(ctx.dir, { recursive: true, force: true })
  }
})
