/**
 * Agent runtime + conversation settings tests: tool loop, permission modes,
 * workspace sandbox, approvals, per-member DM rooms and proactive gating.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { openDatabase } from '../db'
import { createRepositories } from '../db/repositories'
import { createChatService } from '../chat'
import { createConversationService } from '../conversation'
import { createProactiveService } from '../proactive'
import { createRosterService } from '../roster'
import { initSettingsService } from '../settings'
import { createUsageService } from '../usage'
import {
  buildAgentRuntimePrompt,
  buildAgentTools,
  decideApproval,
  detectMessageIntent,
  listPendingApprovals,
  streamWithAgent,
  stripWorkspacePaths,
  type AgentToolContext,
} from '../agentRuntime'
import type { LlmService } from '../llm'
import type { Chunk } from '../../adapters/types'
import type { PermissionMode } from '@shared/types'
import { IPC_CHANNELS } from '@shared/ipc'

type FakeCall = { chunks: Chunk[] }

function fakeLlm(calls: FakeCall[]) {
  let index = 0
  const requests: Array<{ system?: string; messages: unknown[]; tools?: unknown[] }> = []
  const llm = {
    resolveModelEndpoint: () => ({
      provider: {},
      model: {},
      baseUrl: 'http://127.0.0.1:1/v1',
      apiKey: undefined,
    }),
    async *chatWithModel(_modelId: string, request: { system?: string; messages: unknown[]; tools?: unknown[] }) {
      requests.push({
        system: request.system,
        messages: request.messages ?? [],
        tools: request.tools,
      })
      const call = calls[index] ?? { chunks: [{ type: 'text', text: 'done' }] }
      index += 1
      for (const chunk of call.chunks) yield chunk
    },
    async testConnection() {
      throw new Error('not used')
    },
  }
  return { llm: llm as unknown as LlmService, requests, calls: () => index }
}

function toolCall(name: string, args: Record<string, unknown>, id = `call-${name}`): Chunk {
  return { type: 'tool_call', id, name, arguments: JSON.stringify(args) }
}

function agentCtx(dir: string, overrides: Partial<AgentToolContext> = {}): {
  ctx: AgentToolContext
  artifacts: Array<{ path: string; kind: 'file' | 'directory' }>
  events: Array<{ channel: string; payload: unknown }>
} {
  const artifacts: Array<{ path: string; kind: 'file' | 'directory' }> = []
  const events: Array<{ channel: string; payload: unknown }> = []
  const ctx: AgentToolContext = {
    roomId: 'room-1',
    runId: 'run-1',
    messageId: 'msg-1',
    memberId: 'member-1',
    memberName: 'Alice',
    permissionMode: 'full',
    workspaceDir: dir,
    defaultWorkspaceDir: dir,
    proactiveEnabled: false,
    canManageMembers: false,
    signal: new AbortController().signal,
    emit: (channel, payload) => events.push({ channel, payload }),
    recordArtifacts: (items) => artifacts.push(...items),
    ...overrides,
  }
  return { ctx, artifacts, events }
}

async function collect(
  fake: ReturnType<typeof fakeLlm>,
  ctx: AgentToolContext,
): Promise<string> {
  const stream = streamWithAgent({
    llm: fake.llm,
    modelId: 'model-1',
    request: { system: 'sys', messages: [{ role: 'user', content: 'go' }] },
    ctx,
    memberId: ctx.memberId,
    skills: null,
    state: { tokens: 0, loaded: [], sawMarker: false, sawProactiveMarker: false },
  })
  let text = ''
  for await (const chunk of stream) {
    if (chunk.type === 'text') text += chunk.text
  }
  return text
}

function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'marl-agent-'))
  return run(dir).finally(() => rmSync(dir, { recursive: true, force: true }))
}

test('agent: write_file creates folders, reports artifacts and loops until done', async () => {
  await withTempDir(async (dir) => {
    const { ctx, artifacts } = agentCtx(dir)
    const fake = fakeLlm([
      { chunks: [toolCall('write_file', { path: 'out/hello.txt', content: 'hi from agent' })] },
      { chunks: [toolCall('list_directory', { path: 'out' })] },
      { chunks: [{ type: 'text', text: 'Done! Saved to out/hello.txt' }] },
    ])
    const stream = streamWithAgent({
      llm: fake.llm,
      modelId: 'model-1',
      request: { system: 'sys', messages: [{ role: 'user', content: 'write a file' }] },
      ctx,
      memberId: ctx.memberId,
      skills: null,
      state: { tokens: 0, loaded: [], sawMarker: false, sawProactiveMarker: false },
    })
    let text = ''
    for await (const chunk of stream) {
      if (chunk.type === 'text') text += chunk.text
    }
    assert.match(text, /Done! Saved/)
    const target = join(dir, 'out', 'hello.txt')
    assert.equal(readFileSync(target, 'utf8'), 'hi from agent')
    assert.deepEqual(artifacts[0], { path: target, kind: 'file' })
    assert.equal(fake.calls(), 3)
    // Second request includes the tool result as a user turn.
    const secondMessages = fake.requests[1]?.messages as Array<{ role: string; content: string }>
    assert.ok(secondMessages.some((message) => message.content.includes('wrote 13 bytes')))
  })
})

test('agent: chat declaration hides the marker, refuses writes and records no path', async () => {
  await withTempDir(async (dir) => {
    const { ctx, artifacts } = agentCtx(dir)
    const fake = fakeLlm([
      {
        chunks: [
          { type: 'text', text: '<marl-mode:chat>' },
          toolCall('write_file', { path: 'chat.txt', content: 'nope' }),
        ],
      },
      { chunks: [{ type: 'text', text: 'Just chatting here.' }] },
    ])
    const text = await collect(fake, ctx)
    assert.equal(text, 'Just chatting here.')
    assert.equal(ctx.mode, 'chat')
    assert.equal(artifacts.length, 0)
    assert.equal(existsSync(join(dir, 'chat.txt')), false)
    const secondMessages = fake.requests[1]?.messages as Array<{ content: string }>
    assert.ok(secondMessages.some((message) => message.content.includes('classified as chit-chat')))
    assert.ok(!text.includes('marl-mode'))
  })
})

test('agent: work declaration allows writes and reports the artifact', async () => {
  await withTempDir(async (dir) => {
    const { ctx, artifacts } = agentCtx(dir)
    const fake = fakeLlm([
      {
        chunks: [
          { type: 'text', text: '<marl-mode:work>' },
          toolCall('write_file', { path: 'report.md', content: '# Report' }),
        ],
      },
      { chunks: [{ type: 'text', text: 'Done: ' }] },
      { chunks: [{ type: 'text', text: join(dir, 'report.md') }] },
    ])
    const text = await collect(fake, ctx)
    assert.equal(ctx.mode, 'work')
    assert.equal(readFileSync(join(dir, 'report.md'), 'utf8'), '# Report')
    assert.deepEqual(artifacts[0], { path: join(dir, 'report.md'), kind: 'file' })
    assert.equal(text.includes('marl-mode'), false)
    assert.match(text, /Done:/)
  })
})

test('agent: only pure greetings are pre-classified as chat; short work stays agent', () => {
  assert.equal(detectMessageIntent('你好'), 'chat')
  assert.equal(detectMessageIntent('  thanks!  '), 'chat')
  assert.equal(detectMessageIntent('再优化一下'), 'agent')
  assert.equal(detectMessageIntent('改一下'), 'agent')
  assert.equal(detectMessageIntent('帮我写周报'), 'agent')
  assert.equal(detectMessageIntent('hi', true), 'agent')
})

test('agent: prompt tells the model to judge every message and hide paths in chat', () => {
  const zh = buildAgentRuntimePrompt({
    locale: 'zh-CN',
    workspaceDir: join('tmp', 'work'),
    defaultWorkspaceDir: join('tmp', 'work'),
    permissionMode: 'auto',
    taskBrief: '',
    canManageMembers: false,
    proactiveEnabled: false,
  })
  assert.match(zh, /每条消息自己判断/)
  assert.match(zh, /<marl-mode:chat>/)
  assert.match(zh, /<marl-mode:work>/)
  assert.match(zh, /完整绝对路径/)
  assert.match(zh, /不要出现、也不要展示任何文件路径/)
  const en = buildAgentRuntimePrompt({
    locale: 'en',
    workspaceDir: '',
    defaultWorkspaceDir: join('tmp', 'work'),
    permissionMode: 'auto',
    taskBrief: '',
    canManageMembers: false,
    proactiveEnabled: false,
  })
  assert.match(en, /judge every message yourself/)
  assert.match(en, /exact absolute paths/)
  assert.equal(
    stripWorkspacePaths(`open ${join('tmp', 'work', 'a.txt')}`, join('tmp', 'work')),
    `open work${sep}a.txt`,
  )
})

test('agent: workspace sandbox rejects paths outside the folder', async () => {
  await withTempDir(async (dir) => {
    const { ctx, artifacts } = agentCtx(dir)
    const fake = fakeLlm([
      { chunks: [toolCall('write_file', { path: '../escape.txt', content: 'nope' })] },
      { chunks: [{ type: 'text', text: 'Could not write outside.' }] },
    ])
    await collect(fake, ctx)
    assert.equal(artifacts.length, 0)
    assert.equal(existsSync(resolve(dir, '..', 'escape.txt')), false)
    const secondMessages = fake.requests[1]?.messages as Array<{ role: string; content: string }>
    assert.ok(secondMessages.some((message) => message.content.includes('outside the working folder')))
  })
})

test('agent: auto mode asks approval for sensitive actions and honours deny', async () => {
  await withTempDir(async (dir) => {
    const target = join(dir, 'existing.txt')
    writeFileSync(target, 'old')
    const { ctx, events } = agentCtx(dir, { permissionMode: 'auto' })
    const fake = fakeLlm([
      { chunks: [toolCall('write_file', { path: 'fresh.txt', content: 'new' })] },
      { chunks: [toolCall('write_file', { path: 'existing.txt', content: 'changed' })] },
      { chunks: [{ type: 'text', text: 'finished' }] },
    ])
    const run = collect(fake, ctx)
    // Creating a new file runs without approval; overwriting waits for it.
    await new Promise((r) => setTimeout(r, 30))
    assert.equal(readFileSync(join(dir, 'fresh.txt'), 'utf8'), 'new')
    const pending = listPendingApprovals('room-1')
    assert.equal(pending.length, 1)
    assert.equal(pending[0]?.tool, 'write_file')
    assert.equal(pending[0]?.sensitive, true)
    assert.ok(events.some((event) => event.channel === IPC_CHANNELS.agentApprovalRequest))
    assert.equal(decideApproval({ id: pending[0]!.id, approved: false }), true)
    await run
    assert.equal(readFileSync(target, 'utf8'), 'old')
    assert.ok(events.some((event) => event.channel === IPC_CHANNELS.agentApprovalResolved))
  })
})

test('agent: manual mode asks for every tool call; alwaysAllow switches to full', async () => {
  await withTempDir(async (dir) => {
    writeFileSync(join(dir, 'readme.txt'), 'hello')
    let always = 0
    const { ctx } = agentCtx(dir, {
      permissionMode: 'manual' as PermissionMode,
      onAlwaysAllow: () => {
        always += 1
      },
    })
    const fake = fakeLlm([
      { chunks: [toolCall('read_file', { path: 'readme.txt' })] },
      { chunks: [toolCall('list_directory', { path: '.' })] },
      { chunks: [{ type: 'text', text: 'all done' }] },
    ])
    const run = collect(fake, ctx)
    await new Promise((r) => setTimeout(r, 30))
    const first = listPendingApprovals('room-1')
    assert.equal(first.length, 1)
    assert.equal(first[0]?.tool, 'read_file')
    decideApproval({ id: first[0]!.id, approved: true, alwaysAllow: true })
    const text = await run
    assert.match(text, /all done/)
    assert.equal(always, 1)
    assert.equal(ctx.permissionMode, 'full')
    // list_directory ran without a second approval.
    assert.equal(listPendingApprovals('room-1').length, 0)
  })
})

test('agent: secretary tools manage room members and are gated on canManageMembers', async () => {
  await withTempDir(async (dir) => {
    const calls: string[] = []
    const { ctx } = agentCtx(dir, {
      canManageMembers: true,
      manageMembers: {
        remove: (target) => {
          calls.push(`remove:${target}`)
          return `removed ${target}`
        },
        add: (target) => {
          calls.push(`add:${target}`)
          return `added ${target}`
        },
      },
    })
    assert.ok(buildAgentTools(ctx).some((tool) => tool.name === 'remove_room_member'))
    assert.ok(buildAgentTools(ctx).some((tool) => tool.name === 'add_room_member'))
    const fake = fakeLlm([
      { chunks: [toolCall('remove_room_member', { member: 'Bob' })] },
      { chunks: [toolCall('add_room_member', { member: 'Bob' })] },
      { chunks: [{ type: 'text', text: 'Bob removed then re-added.' }] },
    ])
    await collect(fake, ctx)
    assert.deepEqual(calls, ['remove:Bob', 'add:Bob'])

    const plain = agentCtx(dir, { canManageMembers: false }).ctx
    assert.equal(buildAgentTools(plain).some((tool) => tool.name === 'remove_room_member'), false)
    const denied = fakeLlm([
      { chunks: [toolCall('remove_room_member', { member: 'Bob' })] },
      { chunks: [{ type: 'text', text: 'I cannot.' }] },
    ])
    await collect(denied, plain)
    const secondMessages = denied.requests[1]?.messages as Array<{ content: string }>
    assert.ok(secondMessages.some((message) => message.content.includes('only the room secretary')))
  })
})

test('agent: full mode runs commands without approval inside the workspace', async () => {
  await withTempDir(async (dir) => {
    const { ctx } = agentCtx(dir, { permissionMode: 'full' })
    const fake = fakeLlm([
      { chunks: [toolCall('run_command', { command: 'echo marl-agent-ok' })] },
      { chunks: [{ type: 'text', text: 'Command finished.' }] },
    ])
    await collect(fake, ctx)
    const secondMessages = fake.requests[1]?.messages as Array<{ content: string }>
    assert.ok(secondMessages.some((message) => message.content.includes('marl-agent-ok')))
    assert.equal(listPendingApprovals('room-1').length, 0)
  })
})

function conversationSetup() {
  const db = openDatabase(':memory:')
  const repos = createRepositories(db)
  createRosterService(db)
  initSettingsService(db)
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
  const position = repos.positions.list()[0]!
  const member = repos.members.create({
    name: 'Alice',
    avatar: 'A',
    color: '#7C3AED',
    position_id: position.id,
    model_id: model.id,
    system_prompt_addon: '',
    can_be_secretary: 0,
  })
  const fake = fakeLlm([{ chunks: [{ type: 'text', text: 'Hi, I did it.' }, { type: 'finish', reason: 'stop' }] }])
  const service = createChatService({
    db,
    llm: fake.llm,
    emit: () => {},
    skipRecovery: true,
  })
  const conversation = createConversationService(db, repos)
  return { db, repos, model, member, fake, service, conversation }
}

test('dm: one private room per member with member identity and default settings', async () => {
  const ctx = conversationSetup()
  try {
    const first = ctx.service.ensureMemberRoom(ctx.member.id)
    assert.equal(first.memberId, ctx.member.id)
    assert.equal(first.memberName, 'Alice')
    assert.equal(first.name, 'Alice')
    assert.deepEqual(first.settings, {
      taskBrief: '',
      permissionMode: 'auto',
      workspaceDir: '',
      proactiveEnabled: false,
    })
    const again = ctx.service.ensureMemberRoom(ctx.member.id)
    assert.equal(again.id, first.id)

    const sent = ctx.service.send({ roomId: first.id, content: 'hello' })
    await ctx.service.awaitRun(sent.run.id)
    const messages = ctx.service.listMessages(first.id)
    const assistant = messages.find((message) => message.role === 'assistant')
    assert.equal(assistant?.memberId, ctx.member.id)
    assert.equal(assistant?.content, 'Hi, I did it.')
  } finally {
    ctx.db.close()
  }
})

test('conversation settings: task brief, permission mode, workspace and proactive toggle persist', () => {
  const ctx = conversationSetup()
  const dir = mkdtempSync(join(tmpdir(), 'marl-ws-'))
  try {
    const room = ctx.service.ensureMemberRoom(ctx.member.id)
    const next = ctx.conversation.updateSettings({
      roomId: room.id,
      taskBrief: '  Always write files to src/  ',
      permissionMode: 'manual',
      workspaceDir: dir,
      proactiveEnabled: true,
    })
    assert.equal(next.taskBrief, 'Always write files to src/')
    assert.equal(next.permissionMode, 'manual')
    assert.equal(next.workspaceDir, resolve(dir))
    assert.equal(next.proactiveEnabled, true)
    const view = ctx.service.ensureMemberRoom(ctx.member.id)
    assert.deepEqual(view.settings, next)

    assert.throws(() => ctx.conversation.updateSettings({ roomId: room.id, permissionMode: 'bogus' }))
    assert.throws(() =>
      ctx.conversation.updateSettings({ roomId: room.id, workspaceDir: join(dir, 'missing-dir') }),
    )
    const cleared = ctx.conversation.updateSettings({ roomId: room.id, workspaceDir: '' })
    assert.equal(cleared.workspaceDir, '')
    const switched = ctx.conversation.updateSettings({ roomId: room.id, permissionMode: 'full' })
    assert.equal(switched.permissionMode, 'full')
  } finally {
    ctx.db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('proactive: conversations opt in before messages or AI-created tasks fire', () => {
  const ctx = conversationSetup()
  try {
    const room = ctx.service.ensureMemberRoom(ctx.member.id)
    assert.equal(room.settings.proactiveEnabled, false)
    const proactive = createProactiveService({
      db: ctx.db,
      llm: ctx.fake.llm,
      usage: createUsageService(ctx.db, { emit: () => {} }),
      autoStart: false,
    })
    const task = proactive.create({
      title: 'Reminder',
      ownerMemberId: ctx.member.id,
      roomId: room.id,
      scheduleKind: 'daily',
      scheduleExpr: '09:00',
      prompt: 'Remind me',
    })
    assert.throws(
      () =>
        proactive.createFromAi(
          {
            title: 'AI task',
            ownerMemberId: ctx.member.id,
            roomId: room.id,
            scheduleKind: 'daily',
            scheduleExpr: '09:00',
            prompt: 'Ping',
          },
          null,
        ),
      /proactive_disabled/,
    )
    assert.rejects(() => proactive.runNow(task.id), /proactive_disabled/)

    ctx.conversation.updateSettings({ roomId: room.id, proactiveEnabled: true })
    const aiTask = proactive.createFromAi(
      {
        title: 'AI task',
        ownerMemberId: ctx.member.id,
        roomId: room.id,
        scheduleKind: 'daily',
        scheduleExpr: '09:00',
        prompt: 'Ping',
      },
      null,
    )
    assert.equal(aiTask.createdBy, 'ai')
  } finally {
    ctx.db.close()
  }
})
