/**
 * S35–S38: team room service tests.
 *
 * Covers room creation validation + defaults, custom positions in the wizard,
 * free-discussion sequencing (later members see earlier replies), per-member
 * context isolation and usage/context rows, @ mention targeting, attachments
 * reaching the selected member's context, pause/resume/cancel, room settings
 * (rename/secretary swap/member add-remove/delete), and the task board API.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { openDatabase } from '../db'
import { createRepositories } from '../db/repositories'
import { createRosterService } from '../roster'
import { createTeamService, type TeamService } from '../team'
import { createAttachmentService } from '../attachment'
import { createMemoryService } from '../memory'
import type { LlmService } from '../llm'
import type { ChatWithModelRequest } from '../llm'
import { LlmError } from '../../adapters/errors'
import type { FinishReason } from '../../adapters/types'
import { IPC_CHANNELS } from '@shared/ipc'

interface Step {
  text?: string
  thinking?: string
  usage?: { input: number; output: number }
  finish?: FinishReason
  delayMs?: number
  fail?: LlmError
}

interface CapturedEvent {
  channel: string
  payload: unknown
}

function createEmitter() {
  const events: CapturedEvent[] = []
  const emit = (channel: string, payload: unknown): void => {
    events.push({ channel, payload })
  }
  const waitFor = (check: (event: CapturedEvent) => boolean, timeoutMs = 4000) =>
    new Promise<CapturedEvent>((resolve, reject) => {
      const existing = events.find(check)
      if (existing) {
        resolve(existing)
        return
      }
      const started = Date.now()
      const timer = setInterval(() => {
        const match = events.find(check)
        if (match) {
          clearInterval(timer)
          resolve(match)
        } else if (Date.now() - started > timeoutMs) {
          clearInterval(timer)
          reject(new Error('timed out waiting for event'))
        }
      }, 5)
    })
  return { events, emit, waitFor }
}

function abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new LlmError('aborted', 'aborted'))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = (): void => {
      clearTimeout(timer)
      reject(new LlmError('aborted', 'aborted'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function createFakeLlm(scripts: Step[][]) {
  const requests: ChatWithModelRequest[] = []
  let call = 0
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
      const script = scripts[call] ?? []
      call += 1
      requests.push(request)
      for (const step of script) {
        if (step.delayMs) await abortableDelay(step.delayMs, request.signal)
        if (request.signal?.aborted) throw new LlmError('aborted', 'aborted')
        if (step.fail) throw step.fail
        if (step.thinking) yield { type: 'thinking' as const, text: step.thinking }
        if (step.text) yield { type: 'text' as const, text: step.text }
        if (step.usage) {
          yield {
            type: 'usage' as const,
            inputTokens: step.usage.input,
            outputTokens: step.usage.output,
            estimated: false,
          }
        }
        if (step.finish) yield { type: 'finish' as const, reason: step.finish }
      }
    },
    async testConnection() {
      throw new Error('not used in team tests')
    },
    async discoverModels() {
      throw new Error('not used')
    },
  }
  return { llm, requests, calls: () => call }
}

function setup(scripts: Step[][]) {
  const db = openDatabase(':memory:')
  const repos = createRepositories(db)
  const roster = createRosterService(db)
  const provider = repos.providers.create({
    kind: 'openai_compat',
    name: 'Fake Provider',
    base_url: 'http://127.0.0.1:1/v1',
    enabled: 1,
  })
  const model = repos.models.create({
    provider_id: provider.id,
    model_key: 'muse-1',
    display_name: 'Muse One',
    ctx_window: 100000,
    price_in: 2,
    price_out: 8,
    currency: 'USD',
    capabilities_json: '{}',
    enabled: 1,
  })
  const positions = roster.listPositions()
  const builtinId = (key: string): string => positions.find((item) => item.key === key)!.id
  const emitter = createEmitter()
  const notices: Array<{ kind: string; title: string; body: string }> = []
  const fake = createFakeLlm(scripts)
  const baseDir = mkdtempSync(join(tmpdir(), 'marl-team-test-'))
  const attachments = createAttachmentService({ db, baseDir })
  // S39–S41: team turns now run through buildSystemPrompt + memory; disable
  // auto extraction here so the S35–S38 scripts stay call-for-call identical.
  const memory = createMemoryService({
    db,
    llm: fake.llm,
    emit: emitter.emit,
    getSetting: (key) => (key === 'memoryAutoExtract' ? '0' : undefined),
  })
  const team: TeamService = createTeamService({
    db,
    llm: fake.llm,
    emit: emitter.emit,
    attachments,
    memory,
    notify: (notice) => notices.push(notice),
  })
  const alice = roster.createMember({
    name: '秘书艾拉',
    positionId: builtinId('secretary'),
    modelId: model.id,
    systemPromptAddon: 'SEC-ADDON',
  })
  const dev = roster.createMember({
    name: '前端小陈',
    positionId: builtinId('frontend'),
    modelId: model.id,
    systemPromptAddon: 'DEV-ADDON',
  })
  const qa = roster.createMember({
    name: '测试小周',
    positionId: builtinId('backend'),
    modelId: model.id,
    systemPromptAddon: 'QA-ADDON',
  })
  const outsider = roster.createMember({
    name: '外部成员',
    positionId: builtinId('qa'),
    modelId: model.id,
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
    emitter,
    fake,
    notices,
    attachments,
    memory,
    baseDir,
    team,
    alice,
    dev,
    qa,
    outsider,
    builtinId,
    cleanup,
  }
}

test('S35: createRoom validates choices, applies defaults and persists custom positions', () => {
  const ctx = setup([])
  const { team, alice, dev, qa, roster, repos, builtinId } = ctx

  assert.throws(
    () => team.createRoom({ secretaryMemberId: alice.id, members: [] }),
    /members_required/,
  )
  assert.throws(
    () =>
      team.createRoom({
        secretaryMemberId: 'missing-member',
        members: [{ memberId: dev.id, positionId: builtinId('frontend') }],
      }),
    /secretary member not found/,
  )
  assert.throws(
    () =>
      team.createRoom({
        secretaryMemberId: alice.id,
        members: [{ memberId: dev.id, positionId: 'missing-position' }],
      }),
    /position not found/,
  )
  assert.throws(
    () =>
      team.createRoom({
        secretaryMemberId: alice.id,
        members: [
          { memberId: dev.id, positionId: builtinId('frontend') },
          { memberId: dev.id, positionId: builtinId('qa') },
        ],
      }),
    /duplicate room member/,
  )
  assert.throws(
    () =>
      team.createRoom({
        secretaryMemberId: alice.id,
        members: [{ memberId: dev.id, customPosition: { name: '   ' } }],
      }),
    /required/,
  )
  assert.throws(
    () =>
      team.createRoom({
        secretaryMemberId: alice.id,
        members: [{ memberId: dev.id, customPosition: { name: 'bad\u0001' } }],
      }),
    /control/,
  )

  const room = team.createRoom({
    secretaryMemberId: alice.id,
    members: [
      { memberId: dev.id, customPosition: { name: '3D-前端@组#1' } },
      { memberId: qa.id, positionId: builtinId('qa') },
    ],
  })
  assert.equal(room.mode, 'orchestrated')
  assert.equal(room.secretaryMemberId, alice.id)
  assert.equal(room.members.length, 3)
  assert.equal(room.run, null)
  assert.equal(repos.rooms.get(room.id)?.type, 'team')
  assert.equal(repos.rooms.get(room.id)?.mode, 'orchestrated')
  const secretaryView = room.members.find((member) => member.id === alice.id)
  assert.equal(secretaryView?.isSecretary, true)
  assert.equal(room.members.filter((member) => member.isSecretary).length, 1)
  assert.equal(room.members.find((member) => member.id === dev.id)?.isSecretary, false)

  // Custom position was created verbatim and assigned to the member.
  const devMember = roster.getMember(dev.id)
  assert.equal(devMember.position.nameRaw, '3D-前端@组#1')
  assert.equal(devMember.position.isBuiltin, false)
  assert.ok(roster.listPositions().some((item) => item.nameRaw === '3D-前端@组#1'))
  assert.equal(team.listRooms().length, 1)

  // Room rename validates and persists.
  const renamed = team.updateRoom({ roomId: room.id, name: '发布小组' })
  assert.equal(renamed.name, '发布小组')
  assert.throws(() => team.updateRoom({ roomId: room.id, name: '   ' }), /required/)
  assert.throws(
    () => team.updateRoom({ roomId: room.id, secretaryMemberId: 'missing' }),
    /member not found/,
  )

  // Default room name falls back to the secretary name.
  const unnamed = team.createRoom({
    secretaryMemberId: alice.id,
    members: [{ memberId: qa.id, positionId: builtinId('qa') }],
  })
  assert.ok(unnamed.name.length > 0)

  ctx.cleanup()
})

test('S35: room creation without position assignments uses each member own position', () => {
  const ctx = setup([])
  const { team, alice, dev, qa, roster, builtinId } = ctx
  try {
    // Editing a member's position must be the only place that changes it.
    roster.updateMember({ id: dev.id, positionId: builtinId('qa') })

    const room = team.createRoom({
      secretaryMemberId: alice.id,
      members: [{ memberId: dev.id }, { memberId: qa.id }],
    })
    const devInRoom = room.members.find((member) => member.id === dev.id)
    const qaInRoom = room.members.find((member) => member.id === qa.id)

    assert.equal(devInRoom?.position.key, 'qa')
    assert.equal(qaInRoom?.position.key, 'backend')
    assert.equal(roster.getMember(dev.id).position.key, 'qa')
    assert.equal(roster.getMember(qa.id).position.key, 'backend')
  } finally {
    ctx.cleanup()
  }
})

test('S36: free discussion runs rounds member by member, then the reporter summarizes', async () => {
  const ctx = setup([
    [
      {
        text: 'SEC-ANSWER',
        thinking: 'SEC-THOUGHT',
        usage: { input: 100, output: 20 },
        finish: 'stop',
      },
    ],
    [{ text: 'DEV-ANSWER', usage: { input: 150, output: 30 }, finish: 'stop' }],
    [{ text: 'QA-ANSWER', usage: { input: 90, output: 10 }, finish: 'stop' }],
    [{ text: 'SEC-ROUND2', usage: { input: 110, output: 22 }, finish: 'stop' }],
    [{ text: 'DEV-ROUND2', usage: { input: 160, output: 32 }, finish: 'stop' }],
    [{ text: 'QA-ROUND2', usage: { input: 95, output: 12 }, finish: 'stop' }],
    [{ text: 'FINAL-REPORT', usage: { input: 200, output: 40 }, finish: 'stop' }],
  ])
  const { team, alice, dev, qa, outsider, fake, repos, emitter, builtinId, cleanup } = ctx

  const room = team.createRoom({
    secretaryMemberId: alice.id,
    members: [
      { memberId: dev.id, positionId: builtinId('frontend') },
      { memberId: qa.id, positionId: builtinId('qa') },
    ],
  })
  const sent = team.send({ roomId: room.id, content: '大家好，介绍一下' })
  assert.equal(sent.userMessage.role, 'user')
  assert.deepEqual([...sent.targetMemberIds].sort(), [alice.id, dev.id, qa.id].sort())
  await team.awaitRun(sent.run.id)
  // 2 rounds x 3 members + 1 final report by the default reporter (secretary).
  assert.equal(fake.calls(), 7)

  const [aliceReq, devReq, qaReq, aliceR2Req, devR2Req, qaR2Req, reportReq] = fake.requests
  assert.ok(aliceReq && devReq && qaReq && aliceR2Req && devR2Req && qaR2Req && reportReq)
  // Each member gets their own system prompt: name, position prompt and add-on.
  assert.ok(aliceReq.system?.includes(alice.name))
  assert.ok(aliceReq.system?.includes('SEC-ADDON'))
  assert.ok(!aliceReq.system?.includes('DEV-ADDON'))
  assert.ok(devReq.system?.includes(dev.name))
  assert.ok(devReq.system?.includes('DEV-ADDON'))
  assert.ok(devReq.system?.includes('你是前端工程师'))
  assert.ok(devReq.system?.includes('你是团队秘书') === false)
  assert.ok(qaReq.system?.includes('QA-ADDON'))
  assert.ok(!qaReq.system?.includes('DEV-ADDON'))
  // Round instructions differ between round 1 and round 2; the report has its own.
  assert.ok(aliceReq.system?.includes('第 1/2 轮'))
  assert.ok(aliceR2Req.system?.includes('第 2/2 轮'))
  assert.ok(reportReq.system?.includes('汇报人'))
  assert.ok(reportReq.system?.includes(alice.name))

  // Order matters: Alice sees only the user message; later members see earlier replies.
  assert.deepEqual(aliceReq.messages, [{ role: 'user', content: '大家好，介绍一下' }])
  const devTexts = devReq.messages.map((message) => `${message.role}:${message.content}`)
  assert.ok(devTexts.includes('assistant:SEC-ANSWER'))
  assert.ok(!devTexts.some((item) => item.includes('DEV-ANSWER')))
  const qaTexts = qaReq.messages.map((message) => `${message.role}:${message.content}`)
  assert.ok(qaTexts.includes('assistant:SEC-ANSWER'))
  assert.ok(qaTexts.includes('assistant:DEV-ANSWER'))
  assert.ok(!qaTexts.some((item) => item.includes('QA-ANSWER')))

  // Round 2: every member reads the whole first round and earlier round-2 replies.
  const aliceR2Texts = aliceR2Req.messages.map((message) => `${message.role}:${message.content}`)
  assert.ok(aliceR2Texts.includes('assistant:SEC-ANSWER'))
  assert.ok(aliceR2Texts.includes('assistant:DEV-ANSWER'))
  assert.ok(aliceR2Texts.includes('assistant:QA-ANSWER'))
  const devR2Texts = devR2Req.messages.map((message) => `${message.role}:${message.content}`)
  assert.ok(devR2Texts.includes('assistant:QA-ANSWER'))
  assert.ok(devR2Texts.includes('assistant:SEC-ROUND2'))
  assert.ok(!devR2Texts.some((item) => item.includes('DEV-ROUND2')))
  const qaR2Texts = qaR2Req.messages.map((message) => `${message.role}:${message.content}`)
  assert.ok(qaR2Texts.includes('assistant:DEV-ROUND2'))
  assert.ok(!qaR2Texts.some((item) => item.includes('QA-ROUND2')))
  // The reporter sees the full two-round transcript before summarizing.
  const reportTexts = reportReq.messages.map((message) => `${message.role}:${message.content}`)
  assert.ok(reportTexts.includes('assistant:QA-ROUND2'))
  assert.ok(reportTexts.includes('assistant:SEC-ROUND2'))

  // Persisted messages: user + 2 rounds of member replies + one final report.
  const rows = repos.messages.listByRoom(room.id)
  assert.equal(rows.length, 8)
  assert.equal(rows[0]?.role, 'user')
  const assistantRows = rows.slice(1)
  assert.deepEqual(
    assistantRows.map((row) => row.member_id),
    [alice.id, dev.id, qa.id, alice.id, dev.id, qa.id, alice.id],
  )
  assert.deepEqual(
    assistantRows.map((row) => row.content),
    [
      'SEC-ANSWER',
      'DEV-ANSWER',
      'QA-ANSWER',
      'SEC-ROUND2',
      'DEV-ROUND2',
      'QA-ROUND2',
      'FINAL-REPORT',
    ],
  )
  for (const row of assistantRows) {
    assert.equal(row.status, 'done')
  }
  assert.equal(assistantRows[0]?.thinking, 'SEC-THOUGHT')
  // Only the final report carries the one-answer flag.
  assert.deepEqual(
    assistantRows.map((row) => row.is_one_answer),
    [0, 0, 0, 0, 0, 0, 1],
  )

  // Usage logs are attributed per member; the reporter's usage lands on the secretary.
  const contexts = team.getContext(room.id)
  assert.equal(contexts.roomId, room.id)
  assert.equal(contexts.roomType, 'team')
  assert.equal(contexts.members.length, 3)
  const expectedInput: Record<string, number> = {
    [alice.id]: 100 + 110 + 200,
    [dev.id]: 150 + 160,
    [qa.id]: 90 + 95,
  }
  for (const entry of contexts.members) {
    const latest = repos.usageLogs.latestByRoomMember(room.id, entry.memberId)
    const aggregate = repos.usageLogs.aggregateByRoomMember(room.id, entry.memberId)
    assert.ok(latest)
    assert.equal(entry.usedTokens, latest.tokens_in)
    assert.equal(entry.totals.requests, aggregate.requests)
    assert.equal(entry.totals.tokensIn, aggregate.tokensIn)
    assert.equal(aggregate.tokensIn, expectedInput[entry.memberId])
    assert.equal(entry.totals.tokensOut, aggregate.tokensOut)
    assert.equal(entry.totals.costUsd, aggregate.costUsd)
    assert.equal(entry.estimated, false)
    assert.equal(entry.percent, Math.round((entry.usedTokens / entry.ctxWindow) * 1000) / 10)
    assert.ok(entry.breakdown.some((category) => category.tokens > 0))
    assert.equal(entry.isSecretary, entry.memberId === alice.id)
    assert.equal(entry.positionRaw, null)
    assert.ok(entry.positionI18nKey)
  }
  assert.ok(emitter.events.some((event) => event.channel === IPC_CHANNELS.teamContextUpdate))

  // A member who never ran shows an estimated context row.
  team.addMember(room.id, outsider.id)
  const withOutsider = team.getContext(room.id)
  const estimated = withOutsider.members.find((entry) => entry.memberId === outsider.id)
  assert.ok(estimated)
  assert.equal(estimated.estimated, true)
  assert.ok(estimated.usedTokens > 0)
  cleanup()
})

test('S36: @ mention makes only the mentioned member answer', async () => {
  const ctx = setup([
    [{ text: 'QA-ONLY', usage: { input: 40, output: 8 }, finish: 'stop' }],
    [{ text: 'DEV-ONLY', usage: { input: 30, output: 6 }, finish: 'stop' }],
  ])
  const { team, alice, dev, qa, fake, repos, builtinId, cleanup } = ctx
  const room = team.createRoom({
    secretaryMemberId: alice.id,
    members: [
      { memberId: dev.id, positionId: builtinId('frontend') },
      { memberId: qa.id, positionId: builtinId('qa') },
    ],
  })

  const first = team.send({ roomId: room.id, content: '@测试小周 请看一下边界用例' })
  assert.deepEqual(first.targetMemberIds, [qa.id])
  await team.awaitRun(first.run.id)
  assert.equal(fake.calls(), 1)
  let assistantRows = repos.messages.listByRoom(room.id).filter((row) => row.role === 'assistant')
  assert.equal(assistantRows.length, 1)
  assert.equal(assistantRows[0]?.member_id, qa.id)
  assert.equal(assistantRows[0]?.content, 'QA-ONLY')

  const second = team.send({
    roomId: room.id,
    content: '帮忙补充一下',
    mentions: [dev.id],
  })
  assert.deepEqual(second.targetMemberIds, [dev.id])
  await team.awaitRun(second.run.id)
  assert.equal(fake.calls(), 2)
  assistantRows = repos.messages.listByRoom(room.id).filter((row) => row.role === 'assistant')
  assert.equal(assistantRows.length, 2)
  assert.equal(assistantRows[1]?.member_id, dev.id)
  assert.equal(assistantRows[1]?.content, 'DEV-ONLY')
  cleanup()
})

test('S37: attachments (article + image) reach the answering member context', async () => {
  const ctx = setup([[{ text: 'DEV-SUMMARY', usage: { input: 200, output: 40 }, finish: 'stop' }]])
  const { team, alice, dev, qa, fake, attachments, baseDir, builtinId, cleanup } = ctx
  const room = team.createRoom({
    secretaryMemberId: alice.id,
    members: [
      { memberId: dev.id, positionId: builtinId('frontend') },
      { memberId: qa.id, positionId: builtinId('qa') },
    ],
  })

  const articlePath = join(baseDir, 'article.md')
  writeFileSync(articlePath, '# 周报\nTECH_ARTICLE_BODY 本周完成了团队群聊。', 'utf8')
  const imagePath = join(baseDir, 'diagram.png')
  await sharp({
    create: { width: 32, height: 24, channels: 4, background: { r: 20, g: 90, b: 200, alpha: 1 } },
  })
    .png()
    .toFile(imagePath)

  const added = await attachments.addPaths(room.id, [articlePath, imagePath])
  assert.equal(added.accepted.length, 2)
  const attachmentIds = added.accepted.map((item) => item.id)
  await attachments.waitForProcessing(attachmentIds)

  const sent = team.send({
    roomId: room.id,
    content: '结合附件总结重点',
    attachmentIds,
    mentions: [dev.id],
  })
  assert.deepEqual(sent.targetMemberIds, [dev.id])
  await team.awaitRun(sent.run.id)
  assert.equal(fake.calls(), 1)
  const request = fake.requests[0]!
  const lastMessage = request.messages[request.messages.length - 1]
  assert.ok(lastMessage)
  const joined =
    typeof lastMessage.content === 'string'
      ? lastMessage.content
      : JSON.stringify(lastMessage.content)
  assert.ok(joined.includes('TECH_ARTICLE_BODY'))
  assert.ok(joined.includes('article.md'))
  assert.ok(joined.includes('diagram.png'))

  // The answering member's context breakdown records attachment text tokens.
  const contexts = team.getContext(room.id)
  const devContext = contexts.members.find((entry) => entry.memberId === dev.id)
  assert.ok(devContext)
  const attachmentCategory = devContext.breakdown.find((item) => item.key === 'attachmentText')
  assert.ok(attachmentCategory)
  assert.ok(attachmentCategory.tokens > 0)
  cleanup()
})

test('S36: pause keeps partial output, resume continues without repeating, cancel stops the queue', async () => {
  const ctx = setup([
    [
      { text: 'Hello there', delayMs: 5 },
      { text: ', friend', delayMs: 200 },
      { usage: { input: 50, output: 10 }, finish: 'stop' },
    ],
    [{ text: 'Hello there, friend', usage: { input: 60, output: 10 }, finish: 'stop' }],
    [{ text: 'DEV-DONE', usage: { input: 40, output: 5 }, finish: 'stop' }],
    [{ text: 'QA-DONE', usage: { input: 30, output: 5 }, finish: 'stop' }],
    [{ text: 'SEC-R2', usage: { input: 30, output: 5 }, finish: 'stop' }],
    [{ text: 'DEV-R2', usage: { input: 30, output: 5 }, finish: 'stop' }],
    [{ text: 'QA-R2', usage: { input: 30, output: 5 }, finish: 'stop' }],
    [{ text: 'REPORT-DONE', usage: { input: 50, output: 10 }, finish: 'stop' }],
  ])
  const { team, alice, dev, qa, fake, emitter, builtinId, cleanup } = ctx
  const room = team.createRoom({
    secretaryMemberId: alice.id,
    members: [
      { memberId: dev.id, positionId: builtinId('frontend') },
      { memberId: qa.id, positionId: builtinId('qa') },
    ],
  })
  team.send({ roomId: room.id, content: '大家讨论一下这个长任务' })
  await emitter.waitFor(
    (event) =>
      event.channel === IPC_CHANNELS.chatDelta &&
      (event.payload as { delta?: string }).delta === 'Hello there',
  )
  await sleep(10)
  const paused = await team.pause(room.id)
  assert.equal(paused?.status, 'paused')
  const pausedMessage = ctx.repos.messages
    .listByRoom(room.id)
    .find((row) => row.role === 'assistant')
  assert.equal(pausedMessage?.status, 'paused')
  assert.equal(pausedMessage?.content, 'Hello there')

  const resumed = await team.resume(room.id)
  assert.equal(resumed?.status, 'running')
  await team.awaitRun(resumed!.id)
  // Paused call + resumed first reply + dev/qa round 1 + round 2 + reporter.
  assert.equal(fake.calls(), 8)
  const finalRows = ctx.repos.messages.listByRoom(room.id).filter((row) => row.role === 'assistant')
  assert.deepEqual(
    finalRows.map((row) => row.content),
    ['Hello there, friend', 'DEV-DONE', 'QA-DONE', 'SEC-R2', 'DEV-R2', 'QA-R2', 'REPORT-DONE'],
  )
  assert.ok(finalRows.every((row) => row.status === 'done'))
  assert.equal(finalRows[finalRows.length - 1]?.is_one_answer, 1)
  assert.equal(team.listRooms()[0]?.run, null)
  cleanup()

  // Cancel aborts the active member and skips the rest of the queue.
  const cancelCtx = setup([
    [
      { text: 'Part', delayMs: 5 },
      { text: ' never', delayMs: 200 },
      { usage: { input: 20, output: 4 }, finish: 'stop' },
    ],
  ])
  const cancelRoom = cancelCtx.team.createRoom({
    secretaryMemberId: cancelCtx.alice.id,
    members: [
      { memberId: cancelCtx.dev.id, positionId: cancelCtx.builtinId('frontend') },
      { memberId: cancelCtx.qa.id, positionId: cancelCtx.builtinId('qa') },
    ],
  })
  cancelCtx.team.send({ roomId: cancelRoom.id, content: '大家讨论一下取消测试' })
  await cancelCtx.emitter.waitFor(
    (event) =>
      event.channel === IPC_CHANNELS.chatDelta &&
      (event.payload as { delta?: string }).delta === 'Part',
  )
  await sleep(10)
  const cancelled = await cancelCtx.team.cancel(cancelRoom.id)
  assert.equal(cancelled, null)
  assert.equal(cancelCtx.fake.calls(), 1)
  const cancelRows = cancelCtx.repos.messages
    .listByRoom(cancelRoom.id)
    .filter((row) => row.role === 'assistant')
  assert.equal(cancelRows.length, 1)
  assert.equal(cancelRows[0]?.status, 'cancelled')
  assert.equal(cancelRows[0]?.member_id, cancelCtx.alice.id)
  assert.equal(cancelCtx.team.listRooms()[0]?.run, null)
  cancelCtx.cleanup()
})

test('S35/S38: secretary swap, member add/remove, delete room and the task board', async () => {
  const ctx = setup([])
  const { team, alice, dev, qa, outsider, repos, emitter, builtinId, cleanup } = ctx
  const room = team.createRoom({
    secretaryMemberId: alice.id,
    members: [
      { memberId: dev.id, positionId: builtinId('frontend') },
      { memberId: qa.id, positionId: builtinId('qa') },
    ],
  })

  // Member add/remove.
  const added = team.addMember(room.id, outsider.id)
  assert.equal(added.members.length, 4)
  assert.throws(() => team.addMember(room.id, outsider.id), /member_already_in_room/)
  const removed = team.removeMember(room.id, outsider.id)
  assert.equal(removed.members.length, 3)
  assert.throws(() => team.removeMember(room.id, alice.id), /secretary_cannot_remove/)

  // Secretary swap: old secretary becomes a regular member.
  const swapped = team.updateRoom({ roomId: room.id, secretaryMemberId: dev.id })
  assert.equal(swapped.secretaryMemberId, dev.id)
  assert.equal(swapped.members.find((member) => member.id === dev.id)?.isSecretary, true)
  assert.equal(swapped.members.find((member) => member.id === alice.id)?.isSecretary, false)
  assert.equal(swapped.members.filter((member) => member.isSecretary).length, 1)
  assert.throws(
    () => team.updateRoom({ roomId: room.id, secretaryMemberId: outsider.id }),
    /secretary must be a room member/,
  )

  // Task board API.
  const task1 = team.createTask({
    roomId: room.id,
    assigneeId: dev.id,
    title: '整理竞态',
    brief: '补充说明',
  })
  assert.equal(task1.number, 1)
  assert.equal(task1.status, 'pending')
  assert.equal(task1.assigneeName, dev.name)
  assert.equal(task1.resultMessageId, null)
  const task2 = team.createTask({ roomId: room.id, assigneeId: qa.id, title: '回归检查' })
  assert.equal(task2.number, 2)
  assert.ok(emitter.events.some((event) => event.channel === IPC_CHANNELS.tasksChanged))
  let tasks = team.listTasks(room.id)
  assert.deepEqual(
    tasks.map((task) => task.number),
    [1, 2],
  )
  assert.throws(
    () => team.createTask({ roomId: room.id, assigneeId: dev.id, title: '   ' }),
    /required/,
  )
  assert.throws(
    () => team.createTask({ roomId: room.id, assigneeId: dev.id, title: 'A'.repeat(121) }),
    /too long/,
  )
  assert.throws(
    () =>
      team.createTask({
        roomId: room.id,
        assigneeId: dev.id,
        title: 'ok',
        brief: 'bad\u0000control',
      }),
    /control/,
  )
  assert.throws(
    () => team.createTask({ roomId: room.id, assigneeId: outsider.id, title: '外部任务' }),
    /assignee must be a room member/,
  )
  // Status/result transitions show up on the next list (UI refreshes on events).
  const resultMessage = repos.messages.create({
    room_id: room.id,
    member_id: dev.id,
    role: 'assistant',
    content: 'TASK_RESULT',
    thinking: '',
    status: 'done',
    model_id: ctx.model.id,
    tokens_in: 1,
    tokens_out: 1,
    ttft_ms: 1,
    latency_ms: 1,
    cost_usd: 0,
    run_id: null,
    reply_to: null,
    reply_snapshot: '',
    error_code: null,
  })
  repos.tasks.update(task1.id, {
    status: 'done',
    result_message_id: resultMessage.id,
    done_at: new Date().toISOString(),
  })
  tasks = team.listTasks(room.id)
  const doneTask = tasks.find((task) => task.id === task1.id)
  assert.equal(doneTask?.status, 'done')
  assert.equal(doneTask?.resultMessageId, resultMessage.id)
  assert.ok(doneTask?.doneAt)

  // Delete room clears it from the list.
  team.removeRoom(room.id)
  assert.equal(team.listRooms().length, 0)
  assert.throws(() => team.getRoom(room.id), /room not found/)
  cleanup()
})

test('S36: addressing a position without @ makes only that member reply once', async () => {
  const ctx = setup([[{ text: 'SEC-HERE', usage: { input: 20, output: 5 }, finish: 'stop' }]])
  const { team, alice, dev, qa, fake, repos, builtinId, cleanup } = ctx
  const room = team.createRoom({
    secretaryMemberId: alice.id,
    members: [
      { memberId: dev.id, positionId: builtinId('frontend') },
      { memberId: qa.id, positionId: builtinId('qa') },
    ],
  })

  const sent = team.send({ roomId: room.id, content: '秘书，你在吗' })
  assert.deepEqual(sent.targetMemberIds, [alice.id])
  await team.awaitRun(sent.run.id)
  assert.equal(fake.calls(), 1)
  const rows = repos.messages.listByRoom(room.id).filter((row) => row.role === 'assistant')
  assert.equal(rows.length, 1)
  assert.equal(rows[0]?.member_id, alice.id)
  assert.equal(rows[0]?.content, 'SEC-HERE')
  cleanup()
})

test('S36: a group roll call makes every member answer, not just the secretary', async () => {
  const ctx = setup([
    [{ text: 'SEC-HERE', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'DEV-HERE', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'QA-HERE', usage: { input: 20, output: 5 }, finish: 'stop' }],
  ])
  const { team, alice, dev, qa, fake, repos, builtinId, cleanup } = ctx
  const room = team.createRoom({
    secretaryMemberId: alice.id,
    members: [
      { memberId: dev.id, positionId: builtinId('frontend') },
      { memberId: qa.id, positionId: builtinId('qa') },
    ],
  })

  const sent = team.send({ roomId: room.id, content: '你们在吗' })
  await team.awaitRun(sent.run.id)
  assert.equal(fake.calls(), 3)
  const rows = repos.messages.listByRoom(room.id).filter((row) => row.role === 'assistant')
  assert.equal(rows.length, 3)
  assert.deepEqual(rows.map((row) => row.member_id).sort(), [alice.id, dev.id, qa.id].sort())
  // Three members answered in this round, yet only one notification fires once
  // everyone finished — not one per member.
  assert.equal(ctx.notices.length, 1)
  assert.equal(ctx.notices[0]?.kind, 'reply')
  assert.equal(ctx.notices[0]?.title, room.name)
  assert.equal(ctx.notices[0]?.body, 'QA-HERE')
  cleanup()
})

test('S38: deleting a room works with messages, usage logs, memories and an active run', async () => {
  const ctx = setup([
    [{ text: 'SEC-HERE', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'DEV-HERE', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'QA-HERE', usage: { input: 20, output: 5 }, finish: 'stop' }],
  ])
  const { team, alice, dev, qa, repos, builtinId, cleanup } = ctx
  const room = team.createRoom({
    secretaryMemberId: alice.id,
    members: [
      { memberId: dev.id, positionId: builtinId('frontend') },
      { memberId: qa.id, positionId: builtinId('qa') },
    ],
  })
  const sent = team.send({ roomId: room.id, content: '你们在吗' })
  await team.awaitRun(sent.run.id)
  const assistant = repos.messages
    .listByRoom(room.id)
    .find((row) => row.role === 'assistant' && row.member_id === alice.id)
  assert.ok(assistant)
  repos.memories.create({
    member_id: alice.id,
    content: '用户喜欢简洁回答',
    kind: 'preference',
    source_message_id: assistant.id,
    pinned: 0,
    use_count: 0,
  })
  assert.ok(repos.usageLogs.listByRoom(room.id).length > 0)

  // Must not throw FOREIGN KEY constraint failed nor run_in_progress.
  team.removeRoom(room.id)
  assert.equal(team.listRooms().length, 0)
  assert.ok(repos.usageLogs.listAll().length > 0)
  cleanup()
})

test('S38: deleting a room while a run is streaming cancels and removes it', async () => {
  const ctx = setup([
    [{ text: 'SLOW', delayMs: 300, usage: { input: 20, output: 5 }, finish: 'stop' }],
  ])
  const { team, alice, dev, builtinId, cleanup } = ctx
  const room = team.createRoom({
    secretaryMemberId: alice.id,
    members: [{ memberId: dev.id, positionId: builtinId('frontend') }],
  })
  const sent = team.send({ roomId: room.id, content: '秘书，在吗' })
  team.removeRoom(room.id)
  assert.equal(team.listRooms().length, 0)
  await team.awaitRun(sent.run.id)
  assert.equal(team.listRooms().length, 0)
  assert.equal(ctx.notices.length, 0, 'cancelled run stays silent')
  cleanup()
})

test('S36: an explicit reporter directive keeps the multi-round discussion and picks the reporter', async () => {
  const ctx = setup([
    [{ text: 'R1-SEC', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'R1-DEV', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'R1-QA', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'R2-SEC', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'R2-DEV', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'R2-QA', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'QA-REPORT', usage: { input: 30, output: 10 }, finish: 'stop' }],
  ])
  const { team, alice, dev, qa, fake, repos, builtinId, cleanup } = ctx
  const room = team.createRoom({
    secretaryMemberId: alice.id,
    members: [
      { memberId: dev.id, positionId: builtinId('frontend') },
      { memberId: qa.id, positionId: builtinId('qa') },
    ],
  })

  const sent = team.send({
    roomId: room.id,
    content: '大家讨论一下，最后由测试小周来汇报结果',
  })
  assert.deepEqual([...sent.targetMemberIds].sort(), [alice.id, dev.id, qa.id].sort())
  await team.awaitRun(sent.run.id)
  assert.equal(fake.calls(), 7)
  const assistantRows = repos.messages.listByRoom(room.id).filter((row) => row.role === 'assistant')
  assert.equal(assistantRows.length, 7)
  const report = assistantRows[assistantRows.length - 1]
  assert.equal(report?.member_id, qa.id)
  assert.equal(report?.is_one_answer, 1)
  assert.equal(report?.content, 'QA-REPORT')
  // The reporter turn receives the final-report instruction naming the reporter.
  const reportRequest = fake.requests[6]
  assert.ok(reportRequest?.system?.includes(qa.name))
  assert.ok(reportRequest?.system?.includes('汇报人'))
  // Seven turns across two rounds still notify exactly once with the report.
  assert.equal(ctx.notices.length, 1)
  assert.equal(ctx.notices[0]?.body, 'QA-REPORT')
  cleanup()
})

test('S36: discussion intent keeps the whole room even when a member name appears', async () => {
  const ctx = setup([
    [{ text: 'R1-A', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'R1-B', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'R1-C', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'R2-A', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'R2-B', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'R2-C', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'REPORT', usage: { input: 30, output: 10 }, finish: 'stop' }],
  ])
  const { team, alice, dev, qa, fake, builtinId, cleanup } = ctx
  const room = team.createRoom({
    secretaryMemberId: alice.id,
    members: [
      { memberId: dev.id, positionId: builtinId('frontend') },
      { memberId: qa.id, positionId: builtinId('qa') },
    ],
  })
  // "前端小陈你先说" names a member, but "大家讨论" must still summon everyone.
  const sent = team.send({ roomId: room.id, content: '大家讨论一下方案，前端小陈你先说' })
  assert.deepEqual([...sent.targetMemberIds].sort(), [alice.id, dev.id, qa.id].sort())
  await team.awaitRun(sent.run.id)
  assert.equal(fake.calls(), 7)
  cleanup()
})

test('S36: open disputes extend the debate rounds and markers are hidden from the UI', async () => {
  const ctx = setup([
    [{ text: 'R1-A 观点 [争议:有]', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'R1-B 观点 [争议:有]', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'R1-C 观点 [争议:有]', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'R2-A 反驳 [争议:有]', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'R2-B 反驳 [争议:有]', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'R2-C 反驳 [争议:有]', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'R3-A 认可 [争议:无]', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'R3-B 认可 [争议:无]', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'R3-C 认可 [争议:无]', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'REPORT', usage: { input: 30, output: 10 }, finish: 'stop' }],
  ])
  const { team, alice, dev, qa, fake, repos, builtinId, cleanup } = ctx
  const room = team.createRoom({
    secretaryMemberId: alice.id,
    members: [
      { memberId: dev.id, positionId: builtinId('frontend') },
      { memberId: qa.id, positionId: builtinId('qa') },
    ],
  })
  const sent = team.send({ roomId: room.id, content: '大家讨论一下方案' })
  await team.awaitRun(sent.run.id)
  // Configured 2 rounds, but disputes persisted -> round 3 was added, then the
  // members converged and the secretary reported.
  assert.equal(fake.calls(), 10)
  const assistantRows = repos.messages.listByRoom(room.id).filter((row) => row.role === 'assistant')
  assert.equal(assistantRows.length, 10)
  for (const row of assistantRows.slice(0, 9)) {
    assert.ok(!row.content.includes('争议'), `marker leaked into: ${row.content}`)
  }
  assert.equal(assistantRows[0]?.content, 'R1-A 观点')
  // The extended round instruction and the converged report reflect reality.
  assert.ok(fake.requests[6]?.system?.includes('第 3/3 轮'))
  assert.ok(fake.requests[9]?.system?.includes('3 轮讨论已经结束'))
  assert.ok(fake.requests[9]?.system?.includes('成员已消除分歧'))
  assert.equal(assistantRows[9]?.member_id, alice.id)
  assert.equal(assistantRows[9]?.is_one_answer, 1)
  cleanup()
})

test('S36: a member named in a debate turn interjects automatically without user prompt', async () => {
  const ctx = setup([
    [{ text: '我不认同前端小陈的看法 [争议:有]', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'DEV-REPLY 反驳依据 [争议:有]', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'R1-C 观点 [争议:有]', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'R2-A 补充 [争议:无]', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'R2-B 补充 [争议:无]', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'R2-C 补充 [争议:无]', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'REPORT', usage: { input: 30, output: 10 }, finish: 'stop' }],
  ])
  const { team, alice, dev, qa, fake, repos, builtinId, cleanup } = ctx
  const room = team.createRoom({
    secretaryMemberId: alice.id,
    members: [
      { memberId: dev.id, positionId: builtinId('frontend') },
      { memberId: qa.id, positionId: builtinId('qa') },
    ],
  })
  const sent = team.send({ roomId: room.id, content: '大家讨论一下方案' })
  await team.awaitRun(sent.run.id)
  // Alice names 前端小陈 -> Dev answers back immediately inside round 1; Dev's
  // scheduled slot is skipped, so round 1 is still 3 turns: 2 rounds + report.
  assert.equal(fake.calls(), 7)
  const assistantRows = repos.messages.listByRoom(room.id).filter((row) => row.role === 'assistant')
  assert.deepEqual(
    assistantRows.map((row) => row.member_id),
    [alice.id, dev.id, qa.id, alice.id, dev.id, qa.id, alice.id],
  )
  assert.equal(assistantRows[1]?.content, 'DEV-REPLY 反驳依据')
  // The interjection turn carries the "you were named" instruction.
  assert.ok(fake.requests[1]?.system?.includes(alice.name))
  assert.ok(fake.requests[1]?.system?.includes('请立即回应'))
  // The interjection content is visible to later turns of the same round.
  const qaRound1Texts = (fake.requests[2]?.messages ?? []).map((m) =>
    typeof m.content === 'string' ? m.content : '',
  )
  assert.ok(qaRound1Texts.some((text) => text.includes('DEV-REPLY')))
  cleanup()
})

test('S36: composer deepThink forces thinking on the model request', async () => {
  const ctx = setup([
    [{ text: 'THINK-ON', usage: { input: 20, output: 5 }, finish: 'stop' }],
    [{ text: 'THINK-OFF', usage: { input: 20, output: 5 }, finish: 'stop' }],
  ])
  const { team, alice, repos, builtinId, fake, cleanup } = ctx
  const room = team.createRoom({
    secretaryMemberId: alice.id,
    members: [{ memberId: ctx.dev.id, positionId: builtinId('frontend') }],
  })

  // Explicit mention keeps it to a single turn; deepThink must reach the adapter.
  const first = team.send({
    roomId: room.id,
    content: '你好',
    mentions: [alice.id],
    deepThink: true,
  })
  await team.awaitRun(first.run.id)
  assert.equal(fake.requests[0]?.thinking, true)
  const firstRow = repos.messages.listByRoom(room.id).find((row) => row.role === 'assistant')
  assert.equal(firstRow?.content, 'THINK-ON')

  const second = team.send({ roomId: room.id, content: '你好', mentions: [alice.id] })
  await team.awaitRun(second.run.id)
  assert.notEqual(fake.requests[1]?.thinking, true)
  cleanup()
})
