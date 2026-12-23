/**
 * S64: data cleanup scopes, cascade behaviour and opt-in flags.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase } from '../db'
import { createRepositories } from '../db/repositories'
import { createRosterService } from '../roster'
import { createAttachmentService } from '../attachment'
import { roomsForScope, createCleanupService } from '../cleanup'
import { AppError } from '../errors'

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'marl-cleanup-'))
  const db = openDatabase(join(dir, 'test.db'))
  const repos = createRepositories(db)
  createRosterService(db)
  const attachments = createAttachmentService({
    db,
    baseDir: join(dir, 'attachments'),
    ffmpegPath: null,
  })

  const provider = repos.providers.create({
    kind: 'openai_compat',
    name: 'P',
    base_url: 'http://127.0.0.1:1/v1',
    enabled: 1,
  })
  const createModel = (key: string) =>
    repos.models.create({
      provider_id: provider.id,
      model_key: key,
      display_name: key,
      ctx_window: 8000,
      price_in: 1,
      price_out: 1,
      currency: 'USD',
      capabilities_json: '{}',
      enabled: 1,
    })
  const modelA = createModel('A')
  const modelB = createModel('B')

  const makeRoom = (name: string, type: 'direct' | 'team', modelId: string | null) =>
    repos.rooms.create({
      type,
      name,
      mode: type === 'team' ? 'roundtable' : null,
      secretary_member_id: null,
      max_rounds: 0,
      token_budget: 0,
      model_id: modelId,
    })
  const directA = makeRoom('Direct A', 'direct', modelA.id)
  const directB = makeRoom('Direct B', 'direct', modelB.id)
  const team = makeRoom('Team', 'team', null)

  const addMessage = (roomId: string, role: 'user' | 'assistant' = 'user') =>
    repos.messages.create({
      room_id: roomId,
      role,
      content: 'msg',
      thinking: '',
      status: 'done',
      tokens_in: 0,
      tokens_out: 0,
      ttft_ms: 0,
      latency_ms: 0,
      cost_usd: 0,
    })
  addMessage(directA.id)
  addMessage(directA.id, 'assistant')
  addMessage(directB.id)
  addMessage(team.id)

  const msgA = repos.messages.listByRoom(directA.id)[0]!
  repos.usageLogs.create({
    room_id: directA.id,
    message_id: msgA.id,
    kind: 'chat',
    tokens_in: 10,
    tokens_out: 5,
    cost_usd: 0.1,
    ttft_ms: 0,
    latency_ms: 0,
    ok: 1,
  })

  const service = createCleanupService({ db, attachments, emit: () => {} })
  return { dir, db, repos, service, modelA, modelB, directA, directB, team }
}

test('S64: roomsForScope resolves all, room and model scopes', () => {
  const ctx = setup()
  try {
    assert.equal(roomsForScope({ kind: 'all' }, ctx.repos).roomIds.length, 3)
    assert.deepEqual(roomsForScope({ kind: 'room', roomId: ctx.directA.id }, ctx.repos).roomIds, [
      ctx.directA.id,
    ])
    assert.deepEqual(roomsForScope({ kind: 'model', modelId: ctx.modelA.id }, ctx.repos).roomIds, [
      ctx.directA.id,
    ])
    assert.throws(() => roomsForScope({ kind: 'room', roomId: 'missing' }, ctx.repos), AppError)
  } finally {
    ctx.db.close()
    rmSync(ctx.dir, { recursive: true, force: true })
  }
})

test('S64: preview reports counts and flags active rooms', () => {
  const ctx = setup()
  try {
    ctx.repos.runs.create({
      room_id: ctx.directB.id,
      kind: 'direct',
      status: 'running',
      cursor_json: '{}',
    })
    const preview = ctx.service.preview()
    const all = preview.targets.find((target) => target.key === 'all')!
    assert.equal(all.roomCount, 3)
    assert.equal(all.messageCount, 4)
    assert.equal(all.active, true)

    const modelA = preview.targets.find((target) => target.key === `model:${ctx.modelA.id}`)!
    assert.equal(modelA.roomCount, 1)
    assert.equal(modelA.messageCount, 2)
    assert.equal(modelA.active, false)
  } finally {
    ctx.db.close()
    rmSync(ctx.dir, { recursive: true, force: true })
  }
})

test('S64: model scope deletes only direct rooms for that model, keeps usage by default', async () => {
  const ctx = setup()
  try {
    const result = await ctx.service.clearChats({
      scope: { kind: 'model', modelId: ctx.modelA.id },
      clearUsage: false,
      clearMemory: false,
      acknowledged: true,
    })
    assert.equal(result.roomsDeleted, 1)
    assert.equal(result.messagesDeleted, 2)
    assert.equal(ctx.repos.rooms.get(ctx.directA.id), undefined)
    assert.ok(ctx.repos.rooms.get(ctx.directB.id))
    assert.ok(ctx.repos.rooms.get(ctx.team.id))
    // Usage survives the room deletion with room_id=null (ON DELETE SET NULL).
    const logs = ctx.repos.usageLogs.listAll()
    assert.equal(logs.length, 1)
    assert.equal(logs[0].room_id, null)
    assert.equal(logs[0].message_id, null)
  } finally {
    ctx.db.close()
    rmSync(ctx.dir, { recursive: true, force: true })
  }
})

test('S64: clearUsage removes usage; active rooms are skipped', async () => {
  const ctx = setup()
  try {
    ctx.repos.runs.create({
      room_id: ctx.directB.id,
      kind: 'direct',
      status: 'running',
      cursor_json: '{}',
    })
    const result = await ctx.service.clearChats({
      scope: { kind: 'all' },
      clearUsage: true,
      clearMemory: false,
      acknowledged: true,
    })
    assert.equal(result.roomsDeleted, 2)
    assert.deepEqual(result.skippedActiveRooms, [ctx.directB.id])
    assert.equal(ctx.repos.usageLogs.listByRoom(ctx.directA.id).length, 0)
    assert.ok(ctx.repos.rooms.get(ctx.directB.id))
  } finally {
    ctx.db.close()
    rmSync(ctx.dir, { recursive: true, force: true })
  }
})

test('S64: acknowledgement gate rejects unconfirmed deletes', async () => {
  const ctx = setup()
  try {
    await assert.rejects(
      () =>
        ctx.service.clearChats({
          scope: { kind: 'all' },
          clearUsage: false,
          clearMemory: false,
          acknowledged: false,
        }),
      AppError,
    )
    assert.equal(ctx.repos.rooms.list().length, 3)
  } finally {
    ctx.db.close()
    rmSync(ctx.dir, { recursive: true, force: true })
  }
})
