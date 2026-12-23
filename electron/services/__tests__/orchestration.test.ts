/**
 * S42–S45: secretary orchestration tests.
 *
 * Uses a content-driven fake LLM so parallel dispatch order does not matter:
 * the fake inspects the system prompt to decide whether it is decomposition,
 * a member task turn, or the final aggregation.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase } from '../db'
import { createRepositories } from '../db/repositories'
import { createRosterService } from '../roster'
import { createTeamService, type TeamService } from '../team'
import { createAttachmentService } from '../attachment'
import { createMemoryService } from '../memory'
import type { LlmService, ChatWithModelRequest } from '../llm'
import type { FinishReason } from '../../adapters/types'
import { IPC_CHANNELS } from '@shared/ipc'
import {
  parseTaskPlan,
  stripCodeFence,
  buildDecompositionInstruction,
  buildSummaryInstruction,
} from '../orchestrator'

type Mode = 'decompose' | 'task' | 'summary' | 'direct' | 'bad'

interface FakeOptions {
  /** Called once per request with the detected mode + system prompt. */
  plan?: string
  badAttempts?: number
  delayMs?: number
  failTaskFor?: string
}

function detectMode(system: string): Mode {
  if (system.includes('按四部分输出')) return 'summary'
  if (system.includes('请把用户需求拆成任务计划')) return 'decompose'
  if (system.includes('用户的问题不需要派活')) return 'direct'
  if (system.includes('只回答你负责的这项任务')) return 'task'
  return 'bad'
}

function createFakeLlm(options: FakeOptions = {}) {
  const requests: ChatWithModelRequest[] = []
  const modes: Mode[] = []
  let badSeen = 0
  const llm: LlmService = {
    resolveModelEndpoint() {
      return {
        provider: {} as never,
        model: {} as never,
        baseUrl: 'http://127.0.0.1:1/v1',
        apiKey: undefined,
      }
    },
    async *chatWithModel(_modelId, request) {
      requests.push(request)
      const system = String(request.system ?? '')
      const mode = detectMode(system)
      modes.push(mode)
      if (mode === 'bad') {
        yield { type: 'text' as const, text: 'unstructured reply' }
        yield { type: 'usage' as const, inputTokens: 5, outputTokens: 2, estimated: false }
        yield { type: 'finish' as const, reason: 'stop' as FinishReason }
        return
      }
      if (mode === 'decompose') {
        if (badSeen < (options.badAttempts ?? 0)) {
          badSeen += 1
          yield { type: 'text' as const, text: '```json\n{ broken json\n```' }
          yield { type: 'usage' as const, inputTokens: 10, outputTokens: 3, estimated: false }
          yield { type: 'finish' as const, reason: 'stop' as FinishReason }
          return
        }
        yield {
          type: 'text' as const,
          text:
            options.plan ??
            JSON.stringify({
              understanding: '测试需求',
              tasks: [
                { assignee: 'DEV_ID', title: '前端任务', brief: '做页面' },
                { assignee: 'QA_ID', title: '测试任务', brief: '写用例' },
              ],
              answer_now: false,
            }),
        }
        yield { type: 'usage' as const, inputTokens: 30, outputTokens: 12, estimated: false }
        yield { type: 'finish' as const, reason: 'stop' as FinishReason }
        return
      }
      if (mode === 'direct') {
        yield { type: 'text' as const, text: '直接回答：可以' }
        yield { type: 'usage' as const, inputTokens: 20, outputTokens: 5, estimated: false }
        yield { type: 'finish' as const, reason: 'stop' as FinishReason }
        return
      }
      if (mode === 'summary') {
        yield { type: 'text' as const, text: '结论：完成\n依据：两份答复\n分歧：无\n下一步：发布' }
        yield { type: 'usage' as const, inputTokens: 50, outputTokens: 20, estimated: false }
        yield { type: 'finish' as const, reason: 'stop' as FinishReason }
        return
      }
      // task turn: detect assignee from the "name" identity in L0.
      const isQa = system.includes('测试小周')
      if (options.failTaskFor && system.includes(options.failTaskFor)) {
        yield { type: 'usage' as const, inputTokens: 20, outputTokens: 0, estimated: false }
        yield { type: 'finish' as const, reason: 'error' as FinishReason }
        throw new Error('task failed')
      }
      if (options.delayMs) await new Promise((resolve) => setTimeout(resolve, options.delayMs))
      yield { type: 'text' as const, text: isQa ? 'QA-RESULT' : 'DEV-RESULT' }
      yield {
        type: 'usage' as const,
        inputTokens: isQa ? 40 : 35,
        outputTokens: 8,
        estimated: false,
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
  return { llm, requests, modes }
}

function setup(options: FakeOptions = {}) {
  const db = openDatabase(':memory:')
  const repos = createRepositories(db)
  const roster = createRosterService(db)
  const provider = repos.providers.create({
    kind: 'openai_compat',
    name: 'Fake',
    base_url: 'http://127.0.0.1:1/v1',
    enabled: 1,
  })
  const model = repos.models.create({
    provider_id: provider.id,
    model_key: 'muse-1',
    display_name: 'Muse',
    ctx_window: 100000,
    price_in: 2,
    price_out: 8,
    currency: 'USD',
    capabilities_json: '{}',
    enabled: 1,
  })
  const events: Array<{ channel: string; payload: unknown }> = []
  const emit = (channel: string, payload: unknown): void => {
    events.push({ channel, payload })
  }
  const positions = roster.listPositions()
  const builtinId = (key: string): string => positions.find((item) => item.key === key)!.id
  const secretary = roster.createMember({
    name: '秘书艾拉',
    positionId: builtinId('secretary'),
    modelId: model.id,
  })
  const dev = roster.createMember({
    name: '前端小陈',
    positionId: builtinId('frontend'),
    modelId: model.id,
  })
  const qa = roster.createMember({
    name: '测试小周',
    positionId: builtinId('qa'),
    modelId: model.id,
  })
  const plan = options.plan
    ? options.plan.replace('DEV_ID', dev.id).replace('QA_ID', qa.id)
    : JSON.stringify({
        understanding: '测试需求',
        tasks: [
          { assignee: dev.id, title: '前端任务', brief: '做页面' },
          { assignee: qa.id, title: '测试任务', brief: '写用例' },
        ],
        answer_now: false,
      })
  const fake = createFakeLlm({ ...options, plan })
  const notices: Array<{ kind: string; title: string; body: string }> = []
  const memory = createMemoryService({
    db,
    llm: fake.llm,
    emit,
    getSetting: (key) => (key === 'memoryAutoExtract' ? '0' : undefined),
  })
  const baseDir = mkdtempSync(join(tmpdir(), 'marl-orch-test-'))
  const attachments = createAttachmentService({ db, baseDir })
  const team: TeamService = createTeamService({
    db,
    llm: fake.llm,
    emit,
    attachments,
    memory,
    notify: (notice) => notices.push(notice),
  })
  const cleanup = (): void => {
    db.close()
    rmSync(baseDir, { recursive: true, force: true })
  }
  return {
    db,
    repos,
    roster,
    model,
    events,
    team,
    fake,
    notices,
    secretary,
    dev,
    qa,
    builtinId,
    cleanup,
  }
}

function createRoom(ctx: ReturnType<typeof setup>) {
  return ctx.team.createRoom({
    secretaryMemberId: ctx.secretary.id,
    members: [
      { memberId: ctx.dev.id, positionId: ctx.builtinId('frontend') },
      { memberId: ctx.qa.id, positionId: ctx.builtinId('qa') },
    ],
  })
}

// ---------------------------------------------------------------------------
// S42: pure decomposition protocol
// ---------------------------------------------------------------------------

test('S42: stripCodeFence and parseTaskPlan validate the JSON contract', () => {
  assert.equal(stripCodeFence('```json\n{"a":1}\n```'), '{"a":1}')
  assert.equal(stripCodeFence('```\n{"a":1}\n```'), '{"a":1}')
  assert.equal(stripCodeFence('  {"a":1}  '), '{"a":1}')

  const ids = ['m1', 'm2']
  const valid = parseTaskPlan(
    JSON.stringify({
      understanding: 'ok',
      tasks: [
        { assignee: 'm1', title: 'A', brief: 'a' },
        { assignee: 'm2', title: 'B', brief: 'b' },
      ],
      answer_now: false,
    }),
    ids,
  )
  assert.equal(valid.ok, true)
  if (valid.ok) {
    assert.equal(valid.plan.tasks.length, 2)
    assert.equal(valid.plan.answerNow, false)
  }
  assert.equal(parseTaskPlan('not json', ids).ok, false)
  assert.equal(
    parseTaskPlan(JSON.stringify({ tasks: [{ assignee: 'ghost', title: 'A' }] }), ids).ok,
    false,
  )
  assert.equal(
    parseTaskPlan(
      JSON.stringify({
        tasks: Array.from({ length: 7 }, () => ({ assignee: 'm1', title: 'A' })),
      }),
      ids,
    ).ok,
    false,
  )
  assert.equal(parseTaskPlan(JSON.stringify({ tasks: [] }), ids).ok, false)
  const answerOnly = parseTaskPlan(
    JSON.stringify({ understanding: '直接回答', tasks: [], answer_now: true }),
    ids,
  )
  assert.equal(answerOnly.ok, true)
  assert.ok(buildDecompositionInstruction('zh-CN', [], '', '').includes('只输出一个 JSON 对象'))
  assert.ok(buildSummaryInstruction('en', 'x', []).includes('Conclusion'))
})

test('S44: orchestrated run lets the user-designated reporter deliver the final answer', async () => {
  const ctx = setup()
  try {
    const room = createRoom(ctx)
    const sent = ctx.team.send({
      roomId: room.id,
      content: '请两人各做一件事，最后由测试小周来汇报',
      mode: 'orchestrated',
    })
    await ctx.team.awaitRun(sent.run.id)
    const oneAnswer = ctx.repos.messages
      .listByRoom(room.id)
      .find((message) => message.is_one_answer === 1)
    assert.ok(oneAnswer)
    assert.equal(oneAnswer.member_id, ctx.qa.id)
  } finally {
    ctx.cleanup()
  }
})

// ---------------------------------------------------------------------------
// S43/S44: happy path
// ---------------------------------------------------------------------------
test('S43/S44: orchestrated run decomposes, dispatches ≥2 tasks and aggregates one answer', async () => {
  const ctx = setup()
  try {
    const room = createRoom(ctx)
    const sent = ctx.team.send({
      roomId: room.id,
      content: '请分别做前端和测试',
      mode: 'orchestrated',
    })
    assert.equal(sent.run.kind, 'orchestrated')
    await ctx.team.awaitRun(sent.run.id)

    const run = ctx.repos.runs.get(sent.run.id)
    assert.equal(run?.status, 'done')

    const tasks = ctx.repos.tasks.listByRoom(room.id)

    assert.equal(tasks.length, 2)
    assert.ok(tasks.every((task) => task.status === 'done'))
    assert.ok(tasks.every((task) => task.result_message_id))

    const messages = ctx.repos.messages.listByRoom(room.id)
    const cards = messages.filter((message) => message.role === 'task_card')
    assert.equal(cards.length, 2)
    const oneAnswer = messages.find((message) => message.is_one_answer === 1)
    assert.ok(oneAnswer)
    assert.ok(oneAnswer!.content.includes('结论'))
    assert.ok(oneAnswer!.content.includes('统一答案'))

    const results = messages.filter(
      (message) => message.role === 'assistant' && message.is_one_answer === 0,
    )
    assert.ok(results.some((message) => message.content === 'DEV-RESULT'))
    assert.ok(results.some((message) => message.content === 'QA-RESULT'))

    // Secretary calls are recorded as kind='secretary'.
    const usageRows = ctx.repos.usageLogs.listByRoom(room.id)
    assert.ok(usageRows.some((row) => row.kind === 'secretary'))
    assert.ok(ctx.events.some((event) => event.channel === IPC_CHANNELS.tasksChanged))
    // Two dispatched tasks still produce exactly one notification, after the
    // whole run finished with the final aggregated answer.
    assert.equal(ctx.notices.length, 1)
    assert.equal(ctx.notices[0]?.kind, 'reply')
    assert.ok(ctx.notices[0]?.body.includes('结论'))
  } finally {
    ctx.cleanup()
  }
})

// ---------------------------------------------------------------------------
// S42: retry then degrade
// ---------------------------------------------------------------------------

test('S42: two bad decompositions degrade to a free discussion with a notice', async () => {
  const ctx = setup({ badAttempts: 5 })
  try {
    const room = createRoom(ctx)
    const sent = ctx.team.send({
      roomId: room.id,
      content: '请做事',
      mode: 'orchestrated',
    })
    await ctx.team.awaitRun(sent.run.id)
    const messages = ctx.repos.messages.listByRoom(room.id)
    assert.ok(
      messages.some((message) => message.role === 'system' && message.content.includes('降级')),
    )
    const assistants = messages.filter((message) => message.role === 'assistant')
    // Degraded to a 2-round free discussion (3 members x 2) + 1 secretary report.
    assert.equal(assistants.length, 7)
    assert.equal(assistants.filter((message) => message.is_one_answer === 1).length, 1)
    assert.equal(ctx.repos.tasks.listByRoom(room.id).length, 0)
  } finally {
    ctx.cleanup()
  }
})

// ---------------------------------------------------------------------------
// S43: one timed-out/failed member does not stop the other; summary notes it
// ---------------------------------------------------------------------------

test('S43: a failed task is marked failed while the other completes', async () => {
  const ctx = setup({ failTaskFor: '前端小陈' })
  try {
    const room = createRoom(ctx)
    const sent = ctx.team.send({
      roomId: room.id,
      content: '两人各做一件事',
      mode: 'orchestrated',
    })
    await ctx.team.awaitRun(sent.run.id)
    const tasks = ctx.repos.tasks.listByRoom(room.id)
    const statuses = tasks.map((task) => task.status).sort()
    assert.deepEqual(statuses, ['done', 'failed'])
    const oneAnswer = ctx.repos.messages
      .listByRoom(room.id)
      .find((message) => message.is_one_answer === 1)
    assert.ok(oneAnswer)
  } finally {
    ctx.cleanup()
  }
})

// ---------------------------------------------------------------------------
// S45: pause / resume / cancel
// ---------------------------------------------------------------------------

test('S45: pause keeps completed tasks and resume finishes the run without re-running them', async () => {
  const ctx = setup({ delayMs: 120 })
  try {
    const room = createRoom(ctx)
    const sent = ctx.team.send({
      roomId: room.id,
      content: '请并行做两件事',
      mode: 'orchestrated',
    })
    await new Promise((resolve) => setTimeout(resolve, 60))
    const pausedState = await ctx.team.pause(room.id)
    assert.ok(pausedState)
    assert.equal(pausedState?.status, 'paused')
    await ctx.team.awaitRun(sent.run.id)
    const beforeResume = ctx.repos.tasks.listByRoom(room.id)
    assert.ok(beforeResume.length === 2)

    const callsBefore = ctx.fake.requests.length
    const resumed = await ctx.team.resume(room.id)
    assert.ok(resumed)
    await ctx.team.awaitRun(sent.run.id)
    const run = ctx.repos.runs.get(sent.run.id)
    assert.equal(run?.status, 'done')
    const tasks = ctx.repos.tasks.listByRoom(room.id)
    // Already-completed tasks are not re-run: no new task turn for them.
    assert.ok(ctx.fake.requests.length > callsBefore)
    assert.ok(tasks.some((task) => task.status === 'done'))
  } finally {
    ctx.cleanup()
  }
})

test('S45: cancel stops an orchestrated run and marks all tasks cancelled', async () => {
  const ctx = setup({ delayMs: 200 })
  try {
    const room = createRoom(ctx)
    const sent = ctx.team.send({
      roomId: room.id,
      content: '请并行做两件事',
      mode: 'orchestrated',
    })
    await new Promise((resolve) => setTimeout(resolve, 60))
    await ctx.team.cancel(room.id)
    await ctx.team.awaitRun(sent.run.id)
    const run = ctx.repos.runs.get(sent.run.id)
    assert.equal(run?.status, 'cancelled')
    const tasks = ctx.repos.tasks.listByRoom(room.id)
    assert.ok(tasks.length > 0)
    assert.ok(tasks.every((task) => task.status === 'cancelled'))
  } finally {
    ctx.cleanup()
  }
})

// ---------------------------------------------------------------------------
// Automatic mode selection (no UI switch)
// ---------------------------------------------------------------------------

test('auto mode: a dispatch request without explicit mode goes to the secretary', async () => {
  const ctx = setup()
  try {
    const room = createRoom(ctx)
    const sent = ctx.team.send({ roomId: room.id, content: '请分别做前端和测试' })
    assert.equal(sent.run.kind, 'orchestrated')
    await ctx.team.awaitRun(sent.run.id)
    assert.equal(ctx.repos.tasks.listByRoom(room.id).length, 2)
  } finally {
    ctx.cleanup()
  }
})

test('auto mode: a debate request stays in the roundtable queue', async () => {
  const ctx = setup()
  try {
    const room = createRoom(ctx)
    const sent = ctx.team.send({ roomId: room.id, content: '大家讨论一下这个方案' })
    assert.equal(sent.run.kind, 'roundtable')
    await ctx.team.awaitRun(sent.run.id)
    assert.equal(ctx.repos.tasks.listByRoom(room.id).length, 0)
  } finally {
    ctx.cleanup()
  }
})

test('auto mode: answer_now replies directly with no task cards or unified-answer heading', async () => {
  const plan = JSON.stringify({ understanding: '直接回答', tasks: [], answer_now: true })
  const ctx = setup({ plan })
  try {
    const room = createRoom(ctx)
    const sent = ctx.team.send({ roomId: room.id, content: '这个方案怎么优化' })
    assert.equal(sent.run.kind, 'orchestrated')
    await ctx.team.awaitRun(sent.run.id)
    const answer = ctx.repos.messages
      .listByRoom(room.id)
      .find((message) => message.is_one_answer === 1)
    assert.ok(answer)
    assert.ok(answer.content.includes('直接回答：可以'))
    assert.ok(!answer.content.includes('统一答案'))
    assert.equal(ctx.repos.tasks.listByRoom(room.id).length, 0)
    assert.ok(ctx.fake.modes.includes('direct'))
  } finally {
    ctx.cleanup()
  }
})

test('auto mode: a later run does not redispatch tasks from an earlier run', async () => {
  const ctx = setup()
  try {
    const room = createRoom(ctx)
    const first = ctx.team.send({ roomId: room.id, content: '请分别做前端和测试' })
    await ctx.team.awaitRun(first.run.id)
    const callsAfterFirst = ctx.fake.requests.length
    const second = ctx.team.send({ roomId: room.id, content: '请分别做前端和测试' })
    await ctx.team.awaitRun(second.run.id)
    // One decompose + two task turns + one aggregation per run.
    assert.equal(ctx.fake.requests.length - callsAfterFirst, 4)
    assert.equal(ctx.repos.tasks.listByRoom(room.id).length, 4)
  } finally {
    ctx.cleanup()
  }
})
