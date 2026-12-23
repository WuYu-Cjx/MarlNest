/**
 * S46/S51: dashboard aggregation and reserve-based limit engine.
 * Aggregation numbers are asserted against hand-computed values so the UI
 * charts can be trusted without a live model.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase } from '../db'
import { createRepositories } from '../db/repositories'
import { initSettingsServiceWithRepo } from '../settings'
import { createRosterService } from '../roster'
import {
  createDashboardService,
  filterByRange,
  LIMIT_BLOCK_PERCENT,
  LIMIT_SINGLE_PASS_MULTIPLIER,
  LIMIT_WARN_PERCENT,
  rangeStartIso,
  resolveRange,
} from '../dashboard'
import type { UsageLog } from '@shared/types'

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'marl-dashboard-'))
  const db = openDatabase(join(dir, 'test.db'))
  const repos = createRepositories(db)
  const roster = createRosterService(db)
  initSettingsServiceWithRepo(repos.settings)
  const events: Array<{ channel: string; payload: unknown }> = []
  const emit = (channel: string, payload: unknown): void => {
    events.push({ channel, payload })
  }
  const dashboard = createDashboardService({ db, repos, emit })
  const provider = repos.providers.create({
    kind: 'openai_compat',
    name: 'P',
    base_url: 'http://127.0.0.1:1/v1',
    enabled: 1,
  })
  const modelA = repos.models.create({
    provider_id: provider.id,
    model_key: 'a',
    display_name: 'Alpha',
    ctx_window: 100000,
    price_in: 1,
    price_out: 2,
    currency: 'USD',
    capabilities_json: '{}',
    enabled: 1,
  })
  const modelB = repos.models.create({
    provider_id: provider.id,
    model_key: 'b',
    display_name: 'Beta',
    ctx_window: 100000,
    price_in: 4,
    price_out: 8,
    currency: 'USD',
    capabilities_json: '{}',
    enabled: 1,
  })
  const position = repos.positions.list().find((item) => item.key === 'frontend')!
  const member = roster.createMember({
    name: '前端小陈',
    positionId: position.id,
    modelId: modelA.id,
  })
  const room = repos.rooms.create({
    type: 'direct',
    name: '会话 A',
    mode: null,
    secretary_member_id: null,
    max_rounds: 0,
    token_budget: 0,
    model_id: modelA.id,
  })
  return {
    db,
    dir,
    repos,
    dashboard,
    events,
    modelA,
    modelB,
    member,
    room,
  }
}

type Ctx = ReturnType<typeof setup>

function seedLog(
  ctx: Ctx,
  options: {
    modelId?: string
    tokensIn: number
    tokensOut: number
    cost?: number
    kind?: UsageLog['kind']
    ok?: 0 | 1
    errorCode?: string | null
    ageDays?: number
    hour?: number
  },
): UsageLog {
  const log = ctx.repos.usageLogs.create({
    room_id: ctx.room.id,
    member_id: ctx.member.id,
    model_id: options.modelId ?? ctx.modelA.id,
    provider_id: null,
    message_id: null,
    kind: options.kind ?? 'chat',
    tokens_in: options.tokensIn,
    tokens_out: options.tokensOut,
    cost_usd: options.cost ?? 0,
    ttft_ms: 100,
    latency_ms: 500,
    ok: options.ok ?? 1,
    error_code: options.errorCode ?? null,
    context_json: '{}',
  })
  if (options.ageDays || options.hour !== undefined) {
    const ts = new Date()
    if (options.ageDays) ts.setDate(ts.getDate() - options.ageDays)
    if (options.hour !== undefined) ts.setHours(options.hour, 0, 0, 0)
    ctx.db.prepare('UPDATE usage_logs SET ts = ? WHERE id = ?').run(ts.toISOString(), log.id)
  }
  return log
}

function configureLimit(ctx: Ctx, value: number, period = 'day'): void {
  ctx.repos.settings.set('tokenLimitEnabled', '1')
  ctx.repos.settings.set('tokenLimitValue', String(value))
  ctx.repos.settings.set('tokenLimitPeriod', period)
  // The settings service caches defaults on init; re-init to pick up direct writes.
  initSettingsServiceWithRepo(ctx.repos.settings)
}

test('S46: resolveRange / rangeStartIso / filterByRange are pure and inclusive', () => {
  assert.equal(resolveRange('7d'), '7d')
  assert.equal(resolveRange('bad'), 'today')
  assert.equal(rangeStartIso('all'), '')
  const now = new Date(2026, 11, 20, 15, 30)
  const localDay = (iso: string): string => {
    const date = new Date(iso)
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  }
  assert.equal(localDay(rangeStartIso('7d', now)), '2026-12-14')
  assert.equal(localDay(rangeStartIso('30d', now)), '2026-11-21')
  const logs = [
    { ts: '2026-12-20T01:00:00.000Z' },
    { ts: '2026-12-10T01:00:00.000Z' },
  ] as UsageLog[]
  assert.equal(filterByRange(logs, 'today', now).length, 1)
  assert.equal(filterByRange(logs, 'all', now).length, 2)
})

test('S46: aggregates 20 usage rows across every dimension', () => {
  const ctx = setup()
  try {
    for (let i = 0; i < 20; i += 1) {
      seedLog(ctx, {
        modelId: i < 12 ? ctx.modelA.id : ctx.modelB.id,
        tokensIn: 100,
        tokensOut: 20,
        cost: 0.01,
        kind: i === 19 ? ('memory' as UsageLog['kind']) : 'chat',
        hour: i % 24,
      })
    }
    const data = ctx.dashboard.getDashboard('today')
    assert.equal(data.kpi.requests, 20)
    assert.equal(data.kpi.tokensIn, 2000)
    assert.equal(data.kpi.tokensOut, 400)
    assert.equal(data.kpi.tokensTotal, 2400)
    assert.ok(Math.abs(data.kpi.costUsd - 0.2) < 1e-6)
    assert.equal(data.kpi.activeModels, 2)
    assert.equal(data.kpi.messages, 19)
    assert.equal(data.byModel.find((item) => item.key === ctx.modelA.id)?.tokens, 1440)
    assert.equal(data.byModel.find((item) => item.key === ctx.modelB.id)?.tokens, 960)
    assert.equal(data.byPosition[0]?.tokens, 2400)
    assert.equal(data.byRoom[0]?.tokens, 2400)
    assert.equal(data.byKind.find((item) => item.key === 'memory')?.tokens, 120)
    assert.equal(
      data.daily.reduce((total, item) => total + item.requests, 0),
      20,
    )
    assert.equal(
      data.hourlyActivity.reduce((total, item) => total + item.value, 0),
      20,
    )
    assert.equal(data.ttftByModel.length, 2)
    assert.equal(data.kpi.avgTtftMs, 100)
    assert.equal(data.topCost.length, 2)
    assert.equal(data.recent.length, 1)
  } finally {
    ctx.db.close()
    rmSync(ctx.dir, { recursive: true, force: true })
  }
})

test('S46: range switch includes only rows inside the window', () => {
  const ctx = setup()
  try {
    seedLog(ctx, { tokensIn: 10, tokensOut: 1 })
    seedLog(ctx, { tokensIn: 20, tokensOut: 2, ageDays: 5 })
    seedLog(ctx, { tokensIn: 40, tokensOut: 4, ageDays: 15 })
    seedLog(ctx, { tokensIn: 80, tokensOut: 8, ageDays: 45 })
    assert.equal(ctx.dashboard.getDashboard('today').kpi.requests, 1)
    assert.equal(ctx.dashboard.getDashboard('7d').kpi.requests, 2)
    assert.equal(ctx.dashboard.getDashboard('30d').kpi.requests, 3)
    assert.equal(ctx.dashboard.getDashboard('all').kpi.requests, 4)
  } finally {
    ctx.db.close()
    rmSync(ctx.dir, { recursive: true, force: true })
  }
})

test('S51: 90 percent asks for confirmation, confirm grants a 1.5x single pass', () => {
  const ctx = setup()
  try {
    configureLimit(ctx, 10000)
    seedLog(ctx, { tokensIn: 8000, tokensOut: 0 })
    const requested = { roomId: ctx.room.id, estimatedTokens: 1000, maxTokens: 0 }
    const confirmed = ctx.dashboard.checkLimit(requested)
    assert.equal(confirmed.kind, 'confirm')
    assert.equal(confirmed.state.pendingConfirmation, true)
    assert.equal(confirmed.state.status, 'warn')
    const decision = ctx.dashboard.confirmLimit(requested)
    assert.equal(decision.grantedTokens, Math.ceil(1000 * LIMIT_SINGLE_PASS_MULTIPLIER))
    assert.equal(decision.state.pendingConfirmation, false)
    ctx.dashboard.cancelRequest(ctx.room.id)
    const next = ctx.dashboard.checkLimit({
      roomId: ctx.room.id,
      reservationId: 'run-2',
      estimatedTokens: 2000,
      maxTokens: 0,
    })
    assert.equal(next.kind, 'block')
    assert.equal(next.state.status, 'block')
    const kinds = ctx.repos.limitEvents.page(0, 50).items.map((item) => item.kind)
    assert.ok(kinds.includes('warn'))
    assert.ok(kinds.includes('confirm'))
    assert.ok(kinds.includes('block'))
  } finally {
    ctx.db.close()
    rmSync(ctx.dir, { recursive: true, force: true })
  }
})

test('S51: concurrent reservations cannot overdraw, settle and raise release the hold', () => {
  const ctx = setup()
  try {
    configureLimit(ctx, 10000)
    seedLog(ctx, { tokensIn: 3000, tokensOut: 0 })
    const first = ctx.dashboard.checkLimit({
      roomId: ctx.room.id,
      reservationId: 'run-1',
      estimatedTokens: 4000,
      maxTokens: 0,
    })
    const second = ctx.dashboard.checkLimit({
      roomId: ctx.room.id,
      reservationId: 'run-2',
      estimatedTokens: 4000,
      maxTokens: 0,
    })
    assert.equal(first.kind, 'allow')
    assert.notEqual(second.kind, 'allow')
    ctx.dashboard.settleLimit('run-1', ctx.room.id)
    const third = ctx.dashboard.checkLimit({
      roomId: ctx.room.id,
      reservationId: 'run-2',
      estimatedTokens: 4000,
      maxTokens: 0,
    })
    assert.equal(third.kind, 'allow')
    const raised = ctx.dashboard.raiseLimit(20000)
    assert.equal(raised.limitValue, 20000)
    assert.equal(ctx.repos.settings.get('tokenLimitValue'), '20000')
    assert.equal(ctx.repos.settings.get('tokenLimitEnabled'), '1')
  } finally {
    ctx.db.close()
    rmSync(ctx.dir, { recursive: true, force: true })
  }
})

test('S51: streaming progress crosses the hard stop without leaking a reservation', () => {
  const ctx = setup()
  try {
    configureLimit(ctx, 10000)
    seedLog(ctx, { tokensIn: 8000, tokensOut: 0 })
    const start = ctx.dashboard.checkLimit({
      roomId: ctx.room.id,
      reservationId: 'run-stream',
      estimatedTokens: 1000,
      maxTokens: 0,
    })
    assert.equal(start.kind, 'confirm')
    ctx.dashboard.cancelRequest(ctx.room.id, 'run-stream')
    ctx.dashboard.confirmLimit({
      roomId: ctx.room.id,
      reservationId: 'run-stream',
      estimatedTokens: 1000,
      maxTokens: 0,
    })
    const progress = ctx.dashboard.checkProgress({
      roomId: ctx.room.id,
      reservationId: 'run-stream',
      actualTokens: 3000,
    })
    assert.equal(progress.kind, 'block')
    assert.equal(progress.state.pendingConfirmation, true)
    const state = ctx.dashboard.settleLimit('run-stream', ctx.room.id)
    assert.equal(state.pendingConfirmation, false)
    assert.equal(
      ctx.repos.limitEvents.page(0, 50).items.filter((item) => item.kind === 'block').length,
      1,
    )
  } finally {
    ctx.db.close()
    rmSync(ctx.dir, { recursive: true, force: true })
  }
})

test('S51: a room-level confirmation transfers to the next run without knowing its id', () => {
  const ctx = setup()
  try {
    configureLimit(ctx, 10000)
    seedLog(ctx, { tokensIn: 8000, tokensOut: 0 })
    const first = ctx.dashboard.checkLimit({
      roomId: ctx.room.id,
      reservationId: 'run-before',
      estimatedTokens: 1000,
      maxTokens: 0,
    })
    assert.equal(first.kind, 'confirm')
    const decision = ctx.dashboard.confirmLimit({
      roomId: ctx.room.id,
      estimatedTokens: 0,
      maxTokens: 0,
    })
    assert.equal(decision.grantedTokens, Math.ceil(1000 * LIMIT_SINGLE_PASS_MULTIPLIER))
    const next = ctx.dashboard.checkLimit({
      roomId: ctx.room.id,
      reservationId: 'run-after',
      estimatedTokens: 1000,
      maxTokens: 0,
    })
    assert.equal(next.kind, 'allow')
    ctx.dashboard.settleLimit('run-after', ctx.room.id)
  } finally {
    ctx.db.close()
    rmSync(ctx.dir, { recursive: true, force: true })
  }
})

test('S51: disabled limit never reserves or blocks', () => {
  const ctx = setup()
  try {
    const state = ctx.dashboard.getLimitState()
    assert.equal(state.enabled, false)
    assert.equal(state.status, 'off')
    assert.equal(state.remainingTokens, null)
    const result = ctx.dashboard.checkLimit({
      roomId: ctx.room.id,
      estimatedTokens: 1_000_000,
      maxTokens: 1_000_000,
    })
    assert.equal(result.kind, 'allow')
    assert.equal(LIMIT_WARN_PERCENT, 90)
    assert.equal(LIMIT_BLOCK_PERCENT, 95)
  } finally {
    ctx.db.close()
    rmSync(ctx.dir, { recursive: true, force: true })
  }
})
