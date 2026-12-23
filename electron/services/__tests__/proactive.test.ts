/**
 * S60–S63: proactive task schedule helpers, CRUD, validation, scheduler and
 * AI task creation.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  PROACTIVE_MAX_DEFERRALS,
  extractProactiveTaskRequests,
  formatProactiveValidation,
  nextRunAt,
  parseNaturalSchedule,
  parseSchedule,
  scheduleSummary,
  stripProactiveMarkers,
} from '@shared/proactive'
import { openDatabase } from '../db'
import { createRepositories } from '../db/repositories'
import { createRosterService } from '../roster'
import { initSettingsService } from '../settings'
import { createUsageService } from '../usage'
import { createProactiveService } from '../proactive'
import type { LlmService } from '../llm'
import { AppError } from '../errors'

// Local 07:00 so a daily 09:00 is still in the future on the same local day.
const BASE = new Date(2026, 11, 20, 7, 0, 0, 0)

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'marl-proactive-'))
  const db = openDatabase(join(dir, 'test.db'))
  const repos = createRepositories(db)
  createRosterService(db)
  initSettingsService(db)
  const provider = repos.providers.create({
    kind: 'openai_compat',
    name: 'P',
    base_url: 'http://127.0.0.1:1/v1',
    enabled: 1,
  })
  const model = repos.models.create({
    provider_id: provider.id,
    model_key: 'm',
    display_name: 'M',
    ctx_window: 10000,
    price_in: 1,
    price_out: 1,
    currency: 'USD',
    capabilities_json: '{}',
    enabled: 1,
  })
  const position = repos.positions.list()[0]
  const member = repos.members.create({
    name: 'Alice',
    avatar: 'A',
    color: '#7C3AED',
    position_id: position.id,
    model_id: model.id,
    system_prompt_addon: '',
    can_be_secretary: 0,
  })
  const room = repos.rooms.create({
    type: 'direct',
    name: 'Chat',
    mode: null,
    secretary_member_id: null,
    max_rounds: 0,
    token_budget: 0,
    model_id: model.id,
    proactive_enabled: 1,
  })
  const usage = createUsageService(db, { emit: () => {} })
  const llm = {
    resolveModelEndpoint: () => ({
      provider,
      model,
      baseUrl: provider.base_url!,
      apiKey: undefined,
    }),
    chatWithModel: async function* () {},
    testConnection: async () => ({ ok: true, latencyMs: 0, model: '' }),
  } as unknown as LlmService
  return { dir, db, repos, member, model, room, usage, llm }
}

test('S60: schedule parser validates all five kinds', () => {
  assert.equal(parseSchedule('once', '2026-12-25T09:00')?.kind, 'once')
  assert.equal(parseSchedule('once', 'not-a-date'), null)
  assert.equal(parseSchedule('daily', '09:30')?.at, '09:30')
  assert.equal(parseSchedule('daily', '25:00'), null)
  assert.equal(parseSchedule('weekly', '1,3,5@09:00')?.weekdays?.join(','), '1,3,5')
  assert.equal(parseSchedule('weekly', '7@09:00'), null)
  assert.equal(parseSchedule('monthly', '15@08:00')?.day, 15)
  assert.equal(parseSchedule('monthly', '32@08:00'), null)
  assert.equal(parseSchedule('interval', '120')?.minutes, 120)
  assert.equal(parseSchedule('interval', '0'), null)
})

test('S60: nextRunAt is strictly after the base time', () => {
  // Schedules are interpreted in local time; assert on local fields rather
  // than fixed UTC strings so the test is timezone-independent.
  const daily = new Date(nextRunAt('daily', '09:00', BASE)!)
  assert.equal(daily.getHours(), 9)
  assert.equal(daily.getMinutes(), 0)
  assert.equal(daily.getDate(), BASE.getDate())

  const earlier = new Date(nextRunAt('daily', '07:00', BASE)!)
  assert.equal(earlier.getHours(), 7)
  assert.equal(earlier.getDate(), BASE.getDate() + 1)

  assert.equal(nextRunAt('once', '2026-01-01T00:00', BASE), null)
  assert.equal(
    nextRunAt('interval', '60', BASE),
    new Date(BASE.getTime() + 60 * 60_000).toISOString(),
  )
  const weekly = new Date(nextRunAt('weekly', '1@09:00', BASE)!)
  assert.equal(weekly.getDay(), 1)
})

test('S60: natural schedule and summary cover the marl-action fallback', () => {
  assert.equal(parseNaturalSchedule('每天 9 点提醒喝水', BASE)?.kind, 'daily')
  assert.equal(parseNaturalSchedule('每周一 8:30 开会', BASE)?.kind, 'weekly')
  assert.equal(parseNaturalSchedule('每 30 分钟检查', BASE)?.kind, 'interval')
  assert.equal(parseNaturalSchedule('每月 1 号 09:00', BASE)?.kind, 'monthly')
  assert.equal(parseNaturalSchedule('', BASE), null)
  assert.match(scheduleSummary('daily', '09:00'), /09:00/)
})

test('S60: task CRUD, enable flag and validation', () => {
  const ctx = setup()
  try {
    const service = createProactiveService({
      db: ctx.db,
      llm: ctx.llm,
      usage: ctx.usage,
      autoStart: false,
    })
    const created = service.create({
      title: 'Daily reminder',
      ownerMemberId: ctx.member.id,
      roomId: ctx.room.id,
      scheduleKind: 'daily',
      scheduleExpr: '09:00',
      prompt: 'Remind me',
    })
    assert.equal(created.enabled, 1)
    assert.equal(created.ownerName, 'Alice')
    assert.equal(created.roomName, 'Chat')
    assert.ok(created.nextRunAt)
    assert.equal(service.list().length, 1)
    assert.equal(service.get(created.id)?.title, 'Daily reminder')

    const disabled = service.setEnabled(created.id, false)
    assert.equal(disabled.enabled, 0)
    const enabled = service.setEnabled(created.id, true)
    assert.equal(enabled.enabled, 1)

    const updated = service.update(created.id, {
      title: 'Renamed',
      ownerMemberId: ctx.member.id,
      roomId: ctx.room.id,
      scheduleKind: 'interval',
      scheduleExpr: '30',
      prompt: 'New prompt',
    })
    assert.equal(updated.title, 'Renamed')
    assert.equal(updated.scheduleKind, 'interval')

    assert.throws(
      () =>
        service.create({
          title: 'Bad',
          ownerMemberId: ctx.member.id,
          roomId: ctx.room.id,
          scheduleKind: 'daily',
          scheduleExpr: '99:99',
          prompt: '',
        }),
      AppError,
    )
    assert.throws(
      () =>
        service.create({
          title: 'Bad room',
          ownerMemberId: ctx.member.id,
          roomId: 'missing',
          scheduleKind: 'daily',
          scheduleExpr: '09:00',
          prompt: '',
        }),
      AppError,
    )

    service.remove(created.id)
    assert.equal(service.list().length, 0)
  } finally {
    ctx.db.close()
    rmSync(ctx.dir, { recursive: true, force: true })
  }
})

test('S61: tick re-arms a due task before executing and never double-fires', async () => {
  const ctx = setup()
  try {
    const due = new Date(Date.now() - 60_000).toISOString()
    const service = createProactiveService({
      db: ctx.db,
      llm: ctx.llm,
      usage: ctx.usage,
      autoStart: false,
    })
    const created = service.create({
      title: 'Due task',
      ownerMemberId: ctx.member.id,
      roomId: ctx.room.id,
      scheduleKind: 'interval',
      scheduleExpr: '60',
      prompt: 'Go',
    })
    ctx.repos.proactiveTasks.update(created.id, { next_run_at: due })
    // First tick detects the past-due task as "missed" and parks it 1 minute
    // out; the next tick (with time advanced) actually fires it.
    await service.tick()
    await service.tick(new Date(Date.now() + 2 * 60_000))
    await service.awaitIdle()
    const task = ctx.repos.proactiveTasks.list()[0]
    assert.ok(Date.parse(task.next_run_at) > Date.now())
    assert.equal(task.last_status, 'done')
    assert.ok(task.last_result_message_id)
    const messages = ctx.repos.messages.listByRoom(ctx.room.id)
    assert.equal(messages.length, 1)
    assert.equal(messages[0].is_proactive, 1)
    assert.equal(messages[0].role, 'assistant')
    const run = ctx.repos.runs.get(messages[0].run_id!)
    assert.equal(run?.kind, 'proactive')
    assert.equal(PROACTIVE_MAX_DEFERRALS, 3)
  } finally {
    ctx.db.close()
    rmSync(ctx.dir, { recursive: true, force: true })
  }
})

test('S62: tool calls and marl-action JSON create tasks; validation is fed back', () => {
  const ctx = setup()
  try {
    const service = createProactiveService({
      db: ctx.db,
      llm: ctx.llm,
      usage: ctx.usage,
      autoStart: false,
    })
    const requests = extractProactiveTaskRequests(
      'sure ```marl-action\n{"action":"create_proactive_task","title":"Water","scheduleKind":"daily","scheduleExpr":"09:00","prompt":"Drink"}\n``` done',
      [
        {
          name: 'create_proactive_task',
          arguments: JSON.stringify({
            action: 'create_proactive_task',
            title: 'Standup',
            ownerMemberId: ctx.member.id,
            roomId: ctx.room.id,
            scheduleKind: 'daily',
            scheduleExpr: '08:30',
            prompt: 'Standup',
          }),
        },
      ],
    )
    assert.equal(requests.length, 2)
    const result = service.processToolRequests(
      'ok ```marl-action\n{"action":"create_proactive_task","title":"Water","scheduleKind":"daily","scheduleExpr":"09:00","prompt":"Drink"}\n```',
      [],
      ctx.room.id,
      ctx.member.id,
      null,
    )
    assert.equal(result.created.length, 1)
    assert.match(result.feedback, /成功/)
    assert.ok(!result.cleanText.includes('marl-action'))
    assert.match(stripProactiveMarkers('x```marl-action\n{}\n```'), /x/)

    const bad = service.processToolRequests(
      '',
      [
        {
          name: 'create_proactive_task',
          arguments: JSON.stringify({
            action: 'create_proactive_task',
            title: 'Bad',
            ownerMemberId: ctx.member.id,
            roomId: ctx.room.id,
            scheduleKind: 'daily',
            scheduleExpr: '99:99',
            prompt: '',
          }),
        },
      ],
      ctx.room.id,
      ctx.member.id,
      null,
    )
    assert.equal(bad.created.length, 0)
    assert.match(bad.feedback, /校验失败/)
    assert.match(formatProactiveValidation('bad'), /校验失败/)
  } finally {
    ctx.db.close()
    rmSync(ctx.dir, { recursive: true, force: true })
  }
})

test('S63: usage is recorded as proactive and last cost is reported', async () => {
  const ctx = setup()
  try {
    const service = createProactiveService({
      db: ctx.db,
      llm: ctx.llm,
      usage: ctx.usage,
      autoStart: false,
    })
    const task = service.create({
      title: 'Costed',
      ownerMemberId: ctx.member.id,
      roomId: ctx.room.id,
      scheduleKind: 'daily',
      scheduleExpr: '09:00',
      prompt: 'Go',
    })
    await service.runNow(task.id)
    const logs = ctx.repos.usageLogs.listByRoom(ctx.room.id)
    assert.ok(logs.length >= 1)
    assert.equal(logs[0].kind, 'proactive')
    const view = service.get(task.id)!
    assert.equal(view.lastStatus, 'done')
    assert.ok(view.lastCostUsd >= 0)
  } finally {
    ctx.db.close()
    rmSync(ctx.dir, { recursive: true, force: true })
  }
})
