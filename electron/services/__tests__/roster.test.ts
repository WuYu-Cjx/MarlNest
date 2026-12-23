/**
 * S32–S34: positions & members service tests.
 *
 * Covers the 13 seeded built-in positions, verbatim custom position names
 * (Unicode/mixed scripts/digits/1–40 code points, control-char rejection),
 * built-in immutability, empty optional prompts, independent members sharing
 * one model, the reporting tree with cycle rejection, and deletion guards.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openDatabase } from '../db'
import { createRepositories } from '../db/repositories'
import { createRosterService } from '../roster'
import { POSITION_NAME_MAX } from '@shared/roster'

function setup() {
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
  const secondModel = repos.models.create({
    provider_id: provider.id,
    model_key: 'muse-vision',
    display_name: 'Muse Vision',
    ctx_window: 32000,
    price_in: 1,
    price_out: 4,
    currency: 'USD',
    capabilities_json: '{"image":true}',
    enabled: 1,
  })
  const positions = roster.listPositions()
  const builtinId = (key: string): string => positions.find((item) => item.key === key)!.id
  return { db, repos, roster, provider, model, secondModel, builtinId }
}

test('S32: seeds 13 built-in positions with hidden prompts (no prompt leaked to views)', () => {
  const { roster, db } = setup()
  const positions = roster.listPositions()
  const builtin = positions.filter((item) => item.isBuiltin)
  assert.equal(builtin.length, 13)
  assert.equal(builtin[0]?.key, 'secretary')
  assert.equal(builtin[0]?.id, 'builtin-secretary')
  const keys = builtin.map((item) => item.key)
  for (const key of [
    'secretary',
    'tech_director',
    'product_manager',
    'architect',
    'frontend',
    'backend',
    'qa',
    'ui_designer',
    'data_analyst',
    'devops',
    'marketing',
    'legal',
    'finance',
  ]) {
    assert.ok(keys.includes(key), `missing builtin ${key}`)
  }
  for (const item of builtin) {
    assert.equal(item.nameI18nKey, `roles.presets.${item.key}.name`)
    assert.equal(item.nameRaw, null)
    // Built-in base prompts live in main-process presets, never in the DB row
    // or the renderer view; systemPrompt only carries a user supplement.
    assert.equal(item.systemPrompt, '')
    assert.equal(item.isBuiltin, true)
  }
  // Seeding is idempotent: a second service instance keeps exactly 13 rows.
  const again = createRosterService(db).listPositions()
  assert.equal(again.filter((item) => item.isBuiltin).length, 13)
  db.close()
})

test('S32: custom positions keep verbatim names and reject empty/control/overlong input', () => {
  const { roster, builtinId, db } = setup()
  const samples = [
    '3D-前端@组#1',
    '123',
    'مطور واجهات 3D',
    '  padded name  ',
    'A'.repeat(POSITION_NAME_MAX),
  ]
  const created = samples.map((nameRaw) =>
    roster.createPosition({ nameRaw, systemPrompt: '自定义提示词\n第二行\tTab' }),
  )
  samples.forEach((sample, index) => {
    const view = created[index]!
    assert.equal(view.nameRaw, sample)
    assert.equal(view.nameI18nKey, null)
    assert.equal(view.isBuiltin, false)
  })
  const listed = roster.listPositions()
  for (const sample of samples) {
    assert.ok(
      listed.some((item) => item.nameRaw === sample),
      `missing ${sample}`,
    )
  }

  assert.throws(() => roster.createPosition({ nameRaw: '' }), /required/)
  assert.throws(() => roster.createPosition({ nameRaw: '   ' }), /required/)
  assert.throws(() => roster.createPosition({ nameRaw: 'bad\u0001name' }), /control/)
  assert.throws(() => roster.createPosition({ nameRaw: 'bad\u007fname' }), /control/)
  assert.throws(
    () => roster.createPosition({ nameRaw: 'A'.repeat(POSITION_NAME_MAX + 1) }),
    /too long/,
  )
  assert.throws(
    () => roster.createPosition({ nameRaw: 'ok', systemPrompt: 'prompt\u0000bad' }),
    /control/,
  )
  // Empty prompt is allowed on create.
  const noPrompt = roster.createPosition({ nameRaw: '无提示词岗位' })
  assert.equal(noPrompt.systemPrompt, '')

  // Edit keeps raw text verbatim; empty prompt is allowed.
  const target = created[0]!
  const edited = roster.updatePosition({
    id: target.id,
    nameRaw: '3D-前端@组#2',
    systemPrompt: '',
  })
  assert.equal(edited.nameRaw, '3D-前端@组#2')
  assert.equal(edited.systemPrompt, '')

  // Built-in positions cannot be renamed or removed; their prompt field only
  // stores an optional user supplement.
  const builtin = listed.find((item) => item.key === 'frontend')!
  assert.throws(
    () => roster.updatePosition({ id: builtin.id, nameRaw: 'Renamed' }),
    /builtin position name/,
  )
  assert.throws(() => roster.removePosition(builtin.id), /builtin_position/)
  const promptUpdated = roster.updatePosition({ id: builtin.id, systemPrompt: '定制提示词' })
  assert.equal(promptUpdated.systemPrompt, '定制提示词')
  const cleared = roster.updatePosition({ id: builtin.id, systemPrompt: '' })
  assert.equal(cleared.systemPrompt, '')

  // Unused custom positions can be removed.
  roster.removePosition(created[4]!.id)
  assert.ok(!roster.listPositions().some((item) => item.id === created[4]!.id))
  void builtinId
  db.close()
})

test('S33: creating members is never capped; repeated creates reuse positions/models freely', () => {
  const { roster, model, builtinId, db } = setup()
  const frontendId = builtinId('frontend')
  const created = []
  for (let index = 0; index < 25; index += 1) {
    created.push(
      roster.createMember({
        name: index % 2 === 0 ? '同名成员' : `成员-${index}`,
        positionId: frontendId,
        modelId: model.id,
        systemPromptAddon: index === 0 ? '' : `补充-${index}`,
      }),
    )
  }
  assert.equal(roster.listMembers().length, 25)
  assert.equal(new Set(created.map((member) => member.id)).size, 25)
  // The first member with a blank prompt stays blank; later creates still work.
  assert.equal(created[0]?.systemPromptAddon, '')
  assert.equal(created[24]?.systemPromptAddon, '补充-24')
  assert.equal(created[24]?.position.id, frontendId)
  db.close()
})

test('S33: optional prompt layers may both be empty; one model backs independent members', () => {
  const { roster, model, builtinId, db } = setup()
  const frontendId = builtinId('frontend')
  const backendId = builtinId('backend')

  // Both optional layers empty: custom position without prompt + empty add-on.
  const emptyPosition = roster.createPosition({ nameRaw: '空提示岗位', systemPrompt: '' })
  const emptyMember = roster.createMember({
    name: '空提示成员',
    positionId: emptyPosition.id,
    modelId: model.id,
    systemPromptAddon: '',
  })
  assert.equal(emptyMember.position.systemPrompt, '')
  assert.equal(emptyMember.systemPromptAddon, '')
  assert.match(emptyMember.color, /^#[0-9A-Fa-f]{6}$/)
  assert.ok(emptyMember.modelCapabilities.includes('text'))
  assert.equal(emptyMember.modelName, 'Muse One')
  assert.equal(emptyMember.position.nameRaw, '空提示岗位')

  // Two members bind the same model with different positions.
  const alice = roster.createMember({
    name: 'Alice',
    positionId: frontendId,
    modelId: model.id,
    systemPromptAddon: '喜欢表格输出',
    reportsTo: null,
  })
  const bob = roster.createMember({
    name: 'Bob',
    positionId: backendId,
    modelId: model.id,
    systemPromptAddon: '',
  })
  assert.notEqual(alice.id, bob.id)
  assert.equal(alice.modelId, model.id)
  assert.equal(bob.modelId, model.id)
  assert.equal(alice.position.id, frontendId)
  assert.equal(bob.position.id, backendId)

  // Editing one member's prompt/position does not touch the other.
  const updatedAlice = roster.updateMember({
    id: alice.id,
    systemPromptAddon: '改用要点输出',
    positionPrompt: '前端专属提示词',
  })
  assert.equal(updatedAlice.systemPromptAddon, '改用要点输出')
  assert.equal(updatedAlice.position.systemPrompt, '前端专属提示词')
  const refreshedBob = roster.getMember(bob.id)
  assert.equal(refreshedBob.systemPromptAddon, '')
  assert.notEqual(refreshedBob.position.systemPrompt, '前端专属提示词')
  assert.equal(refreshedBob.position.id, backendId)

  // Invalid inputs are rejected.
  assert.throws(
    () => roster.createMember({ name: '', positionId: frontendId, modelId: model.id }),
    /required/,
  )
  assert.throws(
    () => roster.createMember({ name: 'Bad', positionId: frontendId, modelId: 'missing' }),
    /model not found/,
  )
  assert.throws(
    () =>
      roster.createMember({
        name: 'Bad',
        positionId: 'missing-position',
        modelId: model.id,
      }),
    /position not found/,
  )

  // A position still assigned to a member cannot be deleted.
  assert.throws(() => roster.removePosition(emptyPosition.id), /position_in_use/)
  db.close()
})

test('S34: reporting tree persists, rejects self/cycles, and deletion cleans relations', () => {
  const { roster, model, builtinId, repos, db } = setup()
  const frontendId = builtinId('frontend')
  const lead = roster.createMember({
    name: '组长',
    positionId: frontendId,
    modelId: model.id,
  })
  const dev = roster.createMember({
    name: '开发',
    positionId: frontendId,
    modelId: model.id,
    reportsTo: lead.id,
  })
  const intern = roster.createMember({
    name: '实习生',
    positionId: frontendId,
    modelId: model.id,
    reportsTo: dev.id,
  })
  assert.equal(roster.getMember(dev.id).reportsTo, lead.id)
  assert.equal(roster.getMember(intern.id).reportsTo, dev.id)

  // Re-parenting persists.
  const moved = roster.updateMember({ id: intern.id, reportsTo: lead.id })
  assert.equal(moved.reportsTo, lead.id)
  assert.equal(roster.getMember(intern.id).reportsTo, lead.id)
  // Moving back to the user root.
  const rooted = roster.updateMember({ id: intern.id, reportsTo: null })
  assert.equal(rooted.reportsTo, null)

  // Self-reference, cycles and unknown targets are rejected.
  assert.throws(
    () => roster.updateMember({ id: lead.id, reportsTo: lead.id }),
    /reports_to cannot point to itself/,
  )
  const child = roster.updateMember({ id: intern.id, reportsTo: dev.id })
  assert.equal(child.reportsTo, dev.id)
  assert.throws(() => roster.updateMember({ id: lead.id, reportsTo: intern.id }), /reports_cycle/)
  assert.throws(
    () =>
      roster.createMember({
        name: '孤儿',
        positionId: frontendId,
        modelId: model.id,
        reportsTo: 'missing-member',
      }),
    /reports_to member not found/,
  )

  // A team secretary cannot be deleted.
  const room = repos.rooms.create({
    type: 'team',
    name: 'Team',
    mode: 'orchestrated',
    secretary_member_id: lead.id,
    max_rounds: 1,
    token_budget: 0,
    model_id: null,
  })
  assert.throws(() => roster.removeMember(lead.id), /member_is_secretary/)

  // Members with messages cannot be deleted either.
  repos.messages.create({
    id: 'msg-1',
    room_id: room.id,
    member_id: dev.id,
    role: 'assistant',
    content: 'hi',
    thinking: '',
    status: 'done',
    model_id: model.id,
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
  assert.throws(() => roster.removeMember(dev.id), /member_in_use/)

  // A clean member with a subordinate is removable; the reporting link is cleared.
  const temp = roster.createMember({
    name: '临时',
    positionId: frontendId,
    modelId: model.id,
  })
  const tempChild = roster.createMember({
    name: '临时下属',
    positionId: frontendId,
    modelId: model.id,
    reportsTo: temp.id,
  })
  roster.removeMember(temp.id)
  assert.equal(roster.getMember(tempChild.id).reportsTo, null)
  assert.ok(!roster.listMembers().some((item) => item.id === temp.id))
  db.close()
})

test('S34: member deletion detaches usage history and direct-room message links', () => {
  const { db, repos, roster, model, builtinId } = setup()
  const frontendId = builtinId('frontend')
  const member = roster.createMember({
    name: '用量成员',
    positionId: frontendId,
    modelId: model.id,
  })

  // Usage rows survive chat clearing: member_id survives while room/message
  // links are cleared. That dangling reference used to make the DELETE fail
  // with a raw FOREIGN KEY error ("成员无法删除").
  const keptLog = repos.usageLogs.create({
    room_id: null,
    member_id: member.id,
    model_id: model.id,
    provider_id: null,
    message_id: null,
    kind: 'chat',
    tokens_in: 12,
    tokens_out: 4,
    cost_usd: 0,
    ttft_ms: 1,
    latency_ms: 1,
    ok: 1,
    error_code: null,
    context_json: '{}',
  })

  // A direct room can hold user-authored messages (member_id is null on those)
  // so the in-use guard does not fire; dropping the room still has to detach
  // usage rows that point at its messages.
  const direct = repos.rooms.create({
    type: 'direct',
    name: '私信',
    mode: null,
    secretary_member_id: null,
    max_rounds: 0,
    token_budget: 0,
    model_id: model.id,
    member_id: member.id,
  })
  const userMessage = repos.messages.create({
    id: 'dm-user-1',
    room_id: direct.id,
    member_id: null,
    role: 'user',
    content: '你好',
    thinking: '',
    status: 'done',
    model_id: null,
    tokens_in: 0,
    tokens_out: 0,
    ttft_ms: 0,
    latency_ms: 0,
    cost_usd: 0,
    run_id: null,
    reply_to: null,
    reply_snapshot: '',
    error_code: null,
  })
  const linkedLog = repos.usageLogs.create({
    room_id: direct.id,
    member_id: member.id,
    model_id: model.id,
    provider_id: null,
    message_id: userMessage.id,
    kind: 'chat',
    tokens_in: 3,
    tokens_out: 2,
    cost_usd: 0,
    ttft_ms: 1,
    latency_ms: 1,
    ok: 1,
    error_code: null,
    context_json: '{}',
  })

  assert.doesNotThrow(() => roster.removeMember(member.id))
  assert.ok(!roster.listMembers().some((item) => item.id === member.id))
  assert.equal(repos.rooms.get(direct.id), undefined)
  // Usage history is preserved, only the links to the deleted member/room/message go.
  assert.equal(repos.usageLogs.get(keptLog.id)?.member_id, null)
  assert.equal(repos.usageLogs.get(linkedLog.id)?.member_id, null)
  assert.equal(repos.usageLogs.get(linkedLog.id)?.message_id, null)
  assert.equal(repos.usageLogs.get(linkedLog.id)?.room_id, null)
  db.close()
})
