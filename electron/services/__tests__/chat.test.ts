/**
 * S22–S26: direct-chat engine tests (streaming, pause/resume/cancel, quotes,
 * accounting, recovery and context usage). A scripted in-memory LLM replaces
 * the network so timings and abort behaviour stay deterministic.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openDatabase } from '../db'
import { createRepositories } from '../db/repositories'
import { createChatService } from '../chat'
import type { ChatService } from '../chat'
import type { LlmService } from '../llm'
import { LlmError } from '../../adapters/errors'
import type { FinishReason } from '../../adapters/types'
import type { ChatWithModelRequest } from '../llm'
import { IPC_CHANNELS } from '@shared/ipc'
import { computeCostUsd } from '@shared/usage'
import { REPLY_CONTENT_MAX } from '@shared/chat'

interface Step {
  text?: string
  thinking?: string
  usage?: { input: number; output: number }
  finish?: FinishReason
  fail?: LlmError
  delayMs?: number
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
      throw new Error('not used in chat tests')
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
  const emitter = createEmitter()
  const fake = createFakeLlm(scripts)
  const service: ChatService = createChatService({
    db,
    llm: fake.llm,
    emit: emitter.emit,
    skipRecovery: true,
  })
  return { db, repos, provider, model, emitter, fake, service }
}

test('S22: create, list, rename and remove direct rooms', () => {
  const { emitter, model, service } = setup([])
  const room = service.createDirectRoom({ modelId: model.id })
  assert.equal(room.name, 'Muse One')
  assert.equal(room.modelId, model.id)
  assert.equal(room.modelName, 'Muse One')
  assert.equal(room.providerName, 'Fake Provider')
  assert.equal(service.listDirectRooms().length, 1)

  const named = service.createDirectRoom({ modelId: model.id, name: '  Planning  ' })
  assert.equal(named.name, 'Planning')
  assert.throws(() => service.createDirectRoom({ modelId: model.id, name: '   ' }))

  const renamed = service.renameRoom(room.id, 'Renamed')
  assert.equal(renamed.name, 'Renamed')
  assert.equal(service.listDirectRooms().find((item) => item.id === room.id)?.name, 'Renamed')

  service.removeRoom(named.id)
  assert.equal(service.listDirectRooms().length, 1)
  assert.ok(emitter.events.some((event) => event.channel === IPC_CHANNELS.roomsChanged))
  assert.throws(() => service.renameRoom(room.id, ''))
  assert.throws(() => service.removeRoom('missing-room'))
})

test('S22: send streams deltas, persists the final message and records one usage row', async () => {
  const { db, repos, model, emitter, fake, service } = setup([
    [
      { text: 'Hello', delayMs: 5 },
      { text: ', world!', delayMs: 5 },
      { usage: { input: 120, output: 30 } },
      { finish: 'stop' },
    ],
  ])
  const room = service.createDirectRoom({ modelId: model.id })
  const sent = service.send({ roomId: room.id, content: 'Say hi' })
  assert.equal(sent.userMessage.role, 'user')
  assert.equal(sent.userMessage.status, 'done')
  assert.equal(sent.assistantMessage.role, 'assistant')
  assert.equal(sent.assistantMessage.status, 'streaming')
  assert.equal(sent.run.status, 'running')

  await service.awaitRun(sent.run.id)

  const deltas = emitter.events
    .filter((event) => event.channel === IPC_CHANNELS.chatDelta)
    .map((event) => (event.payload as { delta: string }).delta)
  assert.equal(deltas.join(''), 'Hello, world!')

  const messages = service.listMessages(room.id)
  assert.equal(messages.length, 2)
  const assistant = messages[1]!
  assert.equal(assistant.status, 'done')
  assert.equal(assistant.content, 'Hello, world!')
  assert.equal(assistant.tokensIn, 120)
  assert.equal(assistant.tokensOut, 30)
  assert.equal(assistant.costUsd, computeCostUsd(120, 30, 2, 8))
  const logs = repos.usageLogs.listByMessage(assistant.id)
  assert.equal(logs.length, 1)
  assert.equal(logs[0]?.kind, 'chat')
  assert.equal(logs[0]?.tokens_in, 120)
  assert.equal(logs[0]?.tokens_out, 30)
  assert.equal(logs[0]?.ok, 1)

  // Run finished -> no active run, room updated.
  assert.equal(service.listDirectRooms()[0]?.run, null)
  assert.equal(service.listDirectRooms()[0]?.lastPreview, 'Hello, world!')

  // Second turn includes history.
  assert.equal(fake.calls(), 1)
  const request = fake.requests[0]!
  assert.ok(request.system && request.system.length > 0)
  assert.deepEqual(request.messages, [{ role: 'user', content: 'Say hi' }])

  // Context meter reads the real usage row and breakdown.
  const context = service.getContext(room.id)
  assert.equal(context.estimated, false)
  assert.equal(context.usedTokens, 120)
  assert.equal(context.modelName, 'Muse One')
  assert.equal(context.ctxWindow, 100000)
  assert.equal(context.percent, 0.1)
  assert.equal(context.remainingTokens, 100000 - 120)
  assert.equal(context.totals.requests, 1)
  assert.equal(context.totals.tokensIn, 120)
  assert.equal(context.totals.tokensOut, 30)
  assert.equal(context.totals.costUsd, computeCostUsd(120, 30, 2, 8))
  assert.ok(context.breakdown.find((item) => item.key === 'system')!.tokens > 0)
  assert.ok(emitter.events.some((event) => event.channel === IPC_CHANNELS.chatContextUpdate))
  db.close()
})

test('S24: pause keeps partial output; resume continues without repeating the prefix', async () => {
  const { db, repos, model, emitter, fake, service } = setup([
    [{ text: 'The quick brown fox ' }, { delayMs: 400, text: 'SHOULD_NOT_APPEAR' }],
    [
      { text: 'The quick brown fox ' },
      { text: 'jumps over the lazy dog. Pack my box with five dozen liquor jugs.' },
      { usage: { input: 50, output: 20 } },
      { finish: 'stop' },
    ],
  ])
  const room = service.createDirectRoom({ modelId: model.id })
  const sent = service.send({ roomId: room.id, content: 'Tell me a pangram' })
  await emitter.waitFor(
    (event) =>
      event.channel === IPC_CHANNELS.chatDelta &&
      (event.payload as { delta: string }).delta === 'The quick brown fox ',
  )

  const pausedRun = await service.pause(room.id)
  assert.equal(pausedRun?.status, 'paused')
  assert.equal(pausedRun?.messageId, sent.assistantMessage.id)

  let assistant = service.listMessages(room.id)[1]!
  assert.equal(assistant.status, 'paused')
  assert.equal(assistant.content, 'The quick brown fox ')
  const firstLogs = repos.usageLogs.listByMessage(assistant.id)
  assert.equal(firstLogs.length, 1)
  const firstTokensIn = assistant.tokensIn
  const firstTokensOut = assistant.tokensOut

  // A new send is rejected while paused.
  assert.throws(() => service.send({ roomId: room.id, content: 'again' }))
  assert.equal(service.listDirectRooms()[0]?.run?.status, 'paused')

  const resumed = service.resume(room.id)
  assert.equal(resumed?.status, 'running')
  await service.awaitRun(sent.run.id)

  assistant = service.listMessages(room.id)[1]!
  assert.equal(assistant.status, 'done')
  assert.equal(
    assistant.content,
    'The quick brown fox jumps over the lazy dog. Pack my box with five dozen liquor jugs.',
  )
  // No repeated prefix in the resumed deltas either.
  const textDeltas = emitter.events
    .filter((event) => event.channel === IPC_CHANNELS.chatDelta)
    .map((event) => (event.payload as { delta: string }).delta)
    .join('')
  assert.equal(
    textDeltas,
    assistant.content,
    'stream should contain the prefix once, followed by the continuation',
  )

  // Resume prompt carries the assistant prefix + continue instruction.
  const resumeRequest = fake.requests[1]!
  assert.equal(resumeRequest.messages.length, 3)
  assert.equal(resumeRequest.messages[1]?.role, 'assistant')
  assert.equal(resumeRequest.messages[1]?.content, 'The quick brown fox ')
  assert.equal(resumeRequest.messages[2]?.role, 'user')

  // Split accounting: two usage rows on the same message id, message totals accumulate.
  const logs = repos.usageLogs.listByMessage(assistant.id)
  assert.equal(logs.length, 2)
  assert.equal(logs[1]?.tokens_in, 50)
  assert.equal(logs[1]?.tokens_out, 20)
  assert.equal(assistant.tokensIn, firstTokensIn + 50)
  assert.equal(assistant.tokensOut, firstTokensOut + 20)
  assert.equal(service.listDirectRooms()[0]?.run, null)
  db.close()
})

test('S22/S24: cancel marks the message cancelled, keeps text and frees the room', async () => {
  const { db, model, emitter, service } = setup([
    [{ text: 'Partial answer' }, { delayMs: 400, text: 'never arrives' }],
    [{ text: 'Second run', finish: 'stop' }],
  ])
  const room = service.createDirectRoom({ modelId: model.id })
  service.send({ roomId: room.id, content: 'Go' })
  await emitter.waitFor(
    (event) =>
      event.channel === IPC_CHANNELS.chatDelta &&
      (event.payload as { delta: string }).delta === 'Partial answer',
  )

  const result = await service.cancel(room.id)
  assert.equal(result, null)
  const assistant = service.listMessages(room.id)[1]!
  assert.equal(assistant.status, 'cancelled')
  assert.equal(assistant.content, 'Partial answer')
  assert.equal(service.listDirectRooms()[0]?.run, null)
  const runEvents = emitter.events.filter((event) => event.channel === IPC_CHANNELS.chatRunState)
  assert.equal((runEvents[runEvents.length - 1]?.payload as { run: unknown }).run, null)

  // The room accepts a new message now; a cancelled message stays history.
  const next = service.send({ roomId: room.id, content: 'Try again' })
  await service.awaitRun(next.run.id)
  const messages = service.listMessages(room.id)
  assert.equal(messages.length, 4)
  assert.equal(messages[3]?.status, 'done')
  assert.equal(messages[3]?.content, 'Second run')
  db.close()
})

test('S22: failures classify into error/timeout status and a failed usage row', async () => {
  const { db, repos, model, service } = setup([
    [{ fail: new LlmError('rate_limit', 'too many requests') }],
    [{ fail: new LlmError('timeout', 'upstream timed out') }],
  ])
  const room = service.createDirectRoom({ modelId: model.id })

  const first = service.send({ roomId: room.id, content: 'one' })
  await service.awaitRun(first.run.id)
  let messages = service.listMessages(room.id)
  assert.equal(messages[1]?.status, 'error')
  assert.equal(messages[1]?.errorCode, 'rate_limit')
  const failedLog = repos.usageLogs.listByMessage(messages[1]!.id)[0]!
  assert.equal(failedLog.ok, 0)
  assert.equal(failedLog.error_code, 'rate_limit')

  const second = service.send({ roomId: room.id, content: 'two' })
  await service.awaitRun(second.run.id)
  messages = service.listMessages(room.id)
  assert.equal(messages[3]?.status, 'timeout')
  assert.equal(messages[3]?.errorCode, 'timeout')
  db.close()
})

test('S26: quoting snapshots the original, feeds the model and survives deletion', async () => {
  const { db, model, emitter, fake, service } = setup([
    [{ text: `${'x'.repeat(1100)}`, finish: 'stop' }],
    [{ text: 'Follow-up answer', finish: 'stop' }],
  ])
  const room = service.createDirectRoom({ modelId: model.id })
  const first = service.send({ roomId: room.id, content: 'Give me a long answer' })
  await service.awaitRun(first.run.id)
  const original = service.listMessages(room.id)[1]!

  const second = service.send({
    roomId: room.id,
    content: 'What did you mean?',
    replyTo: original.id,
  })
  assert.equal(second.userMessage.replyTo, original.id)
  assert.equal(second.userMessage.reply?.messageId, original.id)
  assert.equal(second.userMessage.reply?.speaker, 'Muse One')
  assert.equal(second.userMessage.reply?.content.length, REPLY_CONTENT_MAX)
  assert.ok((second.userMessage.reply?.excerpt.length ?? 0) <= 81)
  assert.equal(second.userMessage.replyExists, true)

  const prompt = fake.requests[1]!.messages
  const lastUser = prompt[prompt.length - 1]!
  assert.equal(lastUser.role, 'user')
  assert.ok(String(lastUser.content).startsWith('[Quoted message from Muse One]\n'))
  assert.ok(String(lastUser.content).includes('[Current message]\nWhat did you mean?'))
  assert.equal(String(lastUser.content).includes('x'.repeat(1001)), false)

  await service.awaitRun(second.run.id)
  const context = service.getContext(room.id)
  assert.ok((context.breakdown.find((item) => item.key === 'reference')?.tokens ?? 0) > 0)

  // Deleting the original keeps the snapshot but flags it as missing.
  service.deleteMessage(original.id)
  assert.ok(
    emitter.events.some(
      (event) =>
        event.channel === IPC_CHANNELS.chatMessageRemoved &&
        (event.payload as { messageId: string }).messageId === original.id,
    ),
  )
  const messages = service.listMessages(room.id)
  const quoted = messages.find((item) => item.id === second.userMessage.id)!
  assert.equal(quoted.replyExists, false)
  assert.equal(quoted.reply?.messageId, original.id)
  assert.ok(quoted.reply?.excerpt.includes('xxx'))

  // Invalid quotes are rejected.
  assert.throws(() => service.send({ roomId: room.id, content: 'bad quote', replyTo: 'nope' }))
  assert.throws(() => service.send({ roomId: room.id, content: '   ' }))
  db.close()
})

test('S24: interrupted runs recover as paused on boot and can be resumed', async () => {
  const { db, repos, model, service, fake } = setup([
    [{ text: 'Recovered continuation', finish: 'stop' }],
  ])
  const room = service.createDirectRoom({ modelId: model.id })
  const assistant = repos.messages.create({
    room_id: room.id,
    role: 'assistant',
    content: 'Halfway there ',
    thinking: '',
    status: 'streaming',
    model_id: model.id,
    tokens_in: 0,
    tokens_out: 0,
    ttft_ms: 0,
    latency_ms: 0,
    cost_usd: 0,
  })
  const run = repos.runs.create({
    room_id: room.id,
    kind: 'direct',
    status: 'running',
    cursor_json: JSON.stringify({ assistantMessageId: assistant.id }),
  })

  const emitter = createEmitter()
  const recovered = createChatService({ db, llm: fake.llm, emit: emitter.emit })
  assert.equal(repos.runs.get(run.id)?.status, 'paused')
  assert.equal(repos.messages.get(assistant.id)?.status, 'paused')
  const roomView = recovered.listDirectRooms().find((item) => item.id === room.id)!
  assert.equal(roomView.run?.status, 'paused')
  assert.equal(roomView.run?.messageId, assistant.id)

  const resumed = recovered.resume(room.id)
  assert.equal(resumed?.status, 'running')
  await recovered.awaitRun(run.id)
  const finalMessage = recovered.listMessages(room.id)[0]!
  assert.equal(finalMessage.status, 'done')
  assert.equal(finalMessage.content, 'Halfway there Recovered continuation')
  db.close()
})

test('S25: context usage falls back to an estimate before any request', () => {
  const { db, model, service } = setup([])
  const room = service.createDirectRoom({ modelId: model.id })
  const context = service.getContext(room.id)
  assert.equal(context.estimated, true)
  assert.equal(context.updatedAt, null)
  assert.equal(context.totals.requests, 0)
  assert.ok(context.usedTokens > 0)
  assert.ok((context.breakdown.find((item) => item.key === 'system')?.tokens ?? 0) > 0)
  assert.equal(context.percent, Math.round((context.usedTokens / 100000) * 1000) / 10)
  assert.equal(context.remainingTokens, 100000 - context.usedTokens)
  db.close()
})
