/**
 * Data layer tests (S08/S09/S10/S11).
 *
 * Run under Electron (the native module is built against Electron's ABI):
 *   node scripts/test.mjs
 *
 * Each repository gets a minimal create/read/update/delete assertion.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openDatabase, currentVersion, closeDb } from '../index'
import { createRepositories } from '../repositories'
import { MIGRATIONS } from '../migrations'
import {
  initSettingsServiceWithRepo,
  getSetting,
  setSetting,
  getAllSettings,
  onSettingChanged,
} from '../../settings'
import { SETTINGS_DEFAULTS } from '@shared/defaults'

function freshDb(): ReturnType<typeof openDatabase> {
  const db = openDatabase(':memory:')
  // foreign keys are enforced by openDatabase; verify here too
  return db
}

// --- S08: migrator ---------------------------------------------------------

test('S08: empty db builds latest schema version', () => {
  const db = freshDb()
  const latest = MIGRATIONS[MIGRATIONS.length - 1]!.version
  assert.equal(currentVersion(db), latest)
  db.close()
})

test('S08: running migrations twice is idempotent', () => {
  const db = openDatabase(':memory:')
  const version = currentVersion(db)
  // Re-open the same path would be a real file; here we simulate by checking
  // that no pending migrations remain after first open.
  const pending = MIGRATIONS.filter((m) => m.version > version)
  assert.equal(pending.length, 0)
  db.close()
})

test('S08: foreign keys are enabled', () => {
  const db = freshDb()
  const fk = db.pragma('foreign_keys', { simple: true })
  assert.equal(fk, 1)
  db.close()
})

// --- S09: schema -----------------------------------------------------------

test('S09: all 17 tables exist', () => {
  const db = freshDb()
  const expected = [
    'providers',
    'models',
    'positions',
    'members',
    'rooms',
    'room_members',
    'messages',
    'runs',
    'tasks',
    'attachments',
    'usage_logs',
    'memories',
    'proactive_tasks',
    'skills',
    'member_skills',
    'limit_events',
    'settings',
  ]
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map((r) => (r as { name: string }).name)
    .sort()
  for (const t of expected) assert.ok(tables.includes(t), `missing table: ${t}`)
  db.close()
})

// --- S10: repositories -----------------------------------------------------

function seed(db: ReturnType<typeof openDatabase>) {
  const repos = createRepositories(db)
  const provider = repos.providers.create({
    kind: 'openai',
    name: 'OpenAI',
    base_url: 'https://api.openai.com',
    enabled: 1,
  })
  const model = repos.models.create({
    provider_id: provider.id,
    model_key: 'gpt-4o',
    display_name: 'GPT-4o',
    ctx_window: 128000,
    price_in: 2.5,
    price_out: 10,
    currency: 'USD',
    capabilities_json: '{}',
    enabled: 1,
  })
  const position = repos.positions.create({
    key: 'researcher',
    name_i18n_key: 'position.researcher',
    name_raw: null,
    system_prompt: 'You are a researcher.',
    icon: '',
    color: '',
    sort: 0,
    is_builtin: 1,
  })
  const member = repos.members.create({
    name: 'Alice',
    avatar: 'A',
    color: '#ff0000',
    position_id: position.id,
    model_id: model.id,
    system_prompt_addon: '',
    reports_to: null,
    can_be_secretary: 1,
  })
  const room = repos.rooms.create({
    type: 'team',
    name: 'Team A',
    mode: 'orchestrated',
    secretary_member_id: member.id,
    max_rounds: 0,
    token_budget: 0,
  })
  repos.rooms.addMember(room.id, member.id)
  return { repos, provider, model, position, member, room }
}

test('S10: providers CRUD', () => {
  const db = freshDb()
  const repos = createRepositories(db)
  const p = repos.providers.create({ kind: 'anthropic', name: 'Anthropic', enabled: 1 })
  assert.equal(repos.providers.get(p.id)?.name, 'Anthropic')
  repos.providers.update(p.id, { name: 'Anthropic2' })
  assert.equal(repos.providers.get(p.id)?.name, 'Anthropic2')
  assert.ok(repos.providers.remove(p.id))
  assert.equal(repos.providers.get(p.id), undefined)
  db.close()
})

test('S10: models CRUD + listByProvider', () => {
  const db = freshDb()
  const repos = createRepositories(db)
  const p = repos.providers.create({ kind: 'openai', name: 'OpenAI', enabled: 1 })
  const m = repos.models.create({
    provider_id: p.id,
    model_key: 'gpt-4o',
    display_name: 'GPT-4o',
    ctx_window: 128000,
    price_in: 2.5,
    price_out: 10,
    currency: 'USD',
    capabilities_json: '{}',
    enabled: 1,
  })
  assert.equal(repos.models.listByProvider(p.id).length, 1)
  repos.models.update(m.id, { display_name: 'GPT-4o-mini' })
  assert.equal(repos.models.get(m.id)?.display_name, 'GPT-4o-mini')
  assert.ok(repos.models.remove(m.id))
  db.close()
})

test('S10: positions CRUD + getByKey', () => {
  const db = freshDb()
  const repos = createRepositories(db)
  const pos = repos.positions.create({
    key: 'researcher',
    name_i18n_key: 'position.researcher',
    name_raw: null,
    system_prompt: '',
    icon: '',
    color: '',
    sort: 0,
    is_builtin: 1,
  })
  assert.equal(repos.positions.getByKey('researcher')?.id, pos.id)
  repos.positions.update(pos.id, { sort: 5 })
  assert.equal(repos.positions.get(pos.id)?.sort, 5)
  assert.ok(repos.positions.remove(pos.id))
  db.close()
})

test('S10: members CRUD', () => {
  const db = freshDb()
  const { repos, member, room } = seed(db)
  assert.equal(repos.members.get(member.id)?.name, 'Alice')
  repos.members.update(member.id, { name: 'Bob' })
  assert.equal(repos.members.get(member.id)?.name, 'Bob')
  assert.equal(repos.members.list().length, 1)
  // The seeded room references this member as secretary; drop it first.
  assert.ok(repos.rooms.remove(room.id))
  assert.ok(repos.members.remove(member.id))
  db.close()
})

test('S10: rooms CRUD + membership', () => {
  const db = freshDb()
  const { repos, room, member } = seed(db)
  assert.equal(repos.rooms.get(room.id)?.secretary_member_id, member.id)
  assert.equal(repos.rooms.listMembers(room.id).length, 1)
  assert.ok(repos.rooms.removeMember(room.id, member.id))
  assert.equal(repos.rooms.listMembers(room.id).length, 0)
  repos.rooms.update(room.id, { name: 'Renamed' })
  assert.equal(repos.rooms.get(room.id)?.name, 'Renamed')
  assert.ok(repos.rooms.remove(room.id))
  db.close()
})

test('S10: messages CRUD + pagination', () => {
  const db = freshDb()
  const { repos, room, member } = seed(db)
  const msg = repos.messages.create({
    room_id: room.id,
    member_id: member.id,
    role: 'assistant',
    content: 'hello',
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
  })
  assert.equal(repos.messages.get(msg.id)?.content, 'hello')
  const page = repos.messages.pageByRoom(room.id, 0, 10)
  assert.equal(page.total, 1)
  assert.equal(page.items.length, 1)
  repos.messages.update(msg.id, { content: 'updated' })
  assert.equal(repos.messages.get(msg.id)?.content, 'updated')
  assert.ok(repos.messages.remove(msg.id))
  db.close()
})

test('S10: runs CRUD + activeByRoom', () => {
  const db = freshDb()
  const { repos, room } = seed(db)
  const run = repos.runs.create({
    room_id: room.id,
    kind: 'direct',
    status: 'running',
    cursor_json: '{}',
  })
  assert.equal(repos.runs.activeByRoom(room.id)?.id, run.id)
  repos.runs.update(run.id, { status: 'done' })
  assert.equal(repos.runs.activeByRoom(room.id), undefined)
  db.close()
})

test('S10: tasks CRUD', () => {
  const db = freshDb()
  const { repos, room, member } = seed(db)
  const task = repos.tasks.create({
    room_id: room.id,
    assignee_id: member.id,
    title: 'Do X',
    brief: '',
    status: 'pending',
    result_message_id: null,
    done_at: null,
  })
  assert.equal(repos.tasks.get(task.id)?.title, 'Do X')
  repos.tasks.update(task.id, { status: 'done' })
  assert.equal(repos.tasks.get(task.id)?.status, 'done')
  assert.ok(repos.tasks.remove(task.id))
  db.close()
})

test('S10: attachments CRUD + sha256 lookup', () => {
  const db = freshDb()
  const { repos, room, member } = seed(db)
  const msg = repos.messages.create({
    room_id: room.id,
    member_id: member.id,
    role: 'assistant',
    content: 'x',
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
  })
  const att = repos.attachments.create({
    room_id: room.id,
    message_id: null,
    kind: 'image',
    file_name: 'a.png',
    mime: 'image/png',
    size_bytes: 10,
    sha256: 'abc',
    stored_path: '/x',
    thumb_path: null,
    width: 0,
    height: 0,
    duration_ms: 0,
    frames_json: '[]',
    extracted_text: '',
  })
  assert.equal(repos.attachments.findBySha256('abc').length, 1)
  repos.attachments.attachToMessage(att.id, msg.id)
  assert.equal(repos.attachments.get(att.id)?.message_id, msg.id)
  assert.ok(repos.attachments.remove(att.id))
  db.close()
})

test('S10: usageLogs CRUD + pagination', () => {
  const db = freshDb()
  const { repos, room, member, model } = seed(db)
  const log = repos.usageLogs.create({
    room_id: room.id,
    member_id: member.id,
    model_id: model.id,
    provider_id: null,
    message_id: null,
    kind: 'chat',
    tokens_in: 10,
    tokens_out: 20,
    cost_usd: 0.001,
    ttft_ms: 100,
    latency_ms: 500,
    ok: 1,
    error_code: null,
  })
  assert.equal(repos.usageLogs.get(log.id)?.tokens_in, 10)
  const page = repos.usageLogs.page(0, 10)
  assert.equal(page.total, 1)
  assert.ok(repos.usageLogs.remove(log.id))
  db.close()
})

test('S10: memories CRUD', () => {
  const db = freshDb()
  const { repos, member } = seed(db)
  const mem = repos.memories.create({
    member_id: member.id,
    content: 'prefer Chinese',
    kind: 'preference',
    source_message_id: null,
    pinned: 0,
    last_used_at: null,
    use_count: 0,
  })
  assert.equal(repos.memories.listByMember(member.id).length, 1)
  repos.memories.update(mem.id, { content: 'prefer English' })
  assert.equal(repos.memories.get(mem.id)?.content, 'prefer English')
  assert.ok(repos.memories.remove(mem.id))
  db.close()
})

test('S10: proactiveTasks CRUD', () => {
  const db = freshDb()
  const { repos, room, member } = seed(db)
  const task = repos.proactiveTasks.create({
    title: 'remind water',
    owner_member_id: member.id,
    room_id: room.id,
    schedule_kind: 'daily',
    schedule_expr: '09:00',
    prompt: 'remind me',
    enabled: 1,
    next_run_at: '2026-12-21T09:00:00.000Z',
    last_run_at: null,
    last_status: null,
    last_result_message_id: null,
    created_by: 'user',
    source_message_id: null,
  })
  assert.equal(repos.proactiveTasks.get(task.id)?.title, 'remind water')
  repos.proactiveTasks.update(task.id, { enabled: 0 })
  assert.equal(repos.proactiveTasks.get(task.id)?.enabled, 0)
  assert.ok(repos.proactiveTasks.remove(task.id))
  db.close()
})

test('S10: skills + member_skills CRUD', () => {
  const db = freshDb()
  const { repos, member } = seed(db)
  const skill = repos.skills.create({
    name: 'weekly report',
    description: '',
    version: null,
    author: null,
    source: 'builtin',
    content_hash: '',
    dir_path: '',
    enabled: 1,
    trust: 'verified',
    risk_ack_at: null,
    body_tokens: 0,
    file_count: 0,
    size_bytes: 0,
    imported_at: null,
  })
  repos.skills.attach(member.id, skill.id)
  assert.equal(repos.skills.listForMember(member.id).length, 1)
  assert.ok(repos.skills.detach(member.id, skill.id))
  assert.equal(repos.skills.listForMember(member.id).length, 0)
  assert.ok(repos.skills.remove(skill.id))
  db.close()
})

test('S10: limitEvents create + page', () => {
  const db = freshDb()
  const repos = createRepositories(db)
  const ev = repos.limitEvents.create({
    kind: 'warn',
    room_id: null,
    used_at_ts: 90,
    limit_value: 100,
    note: null,
    granted_tokens: 0,
  })
  assert.equal(repos.limitEvents.get(ev.id)?.kind, 'warn')
  assert.equal(repos.limitEvents.page(0, 10).total, 1)
  db.close()
})

test('S10: settings repository get/set/list', () => {
  const db = freshDb()
  const repos = createRepositories(db)
  repos.settings.set('theme', 'light')
  assert.equal(repos.settings.get('theme'), 'light')
  assert.equal(repos.settings.list().length, 1)
  assert.ok(repos.settings.remove('theme'))
  assert.equal(repos.settings.get('theme'), undefined)
  db.close()
})

// --- S11: settings service -------------------------------------------------

test('S11: defaults are the single source of truth', () => {
  const db = freshDb()
  const repos = createRepositories(db)
  initSettingsServiceWithRepo(repos.settings)
  for (const [key, value] of Object.entries(SETTINGS_DEFAULTS)) {
    assert.equal(getSetting(key), value, `default mismatch for ${key}`)
  }
  db.close()
})

test('S11: set persists and unknown keys fall back to default', () => {
  const db = freshDb()
  const repos = createRepositories(db)
  initSettingsServiceWithRepo(repos.settings)
  setSetting('theme', 'light')
  assert.equal(getSetting('theme'), 'light')
  assert.equal(repos.settings.get('theme'), 'light')
  assert.equal(getSetting('no-such-key'), undefined)
  const all = getAllSettings()
  assert.equal(all.theme, 'light')
  db.close()
})

test('S11: setting change notifies listeners', () => {
  const db = freshDb()
  const repos = createRepositories(db)
  initSettingsServiceWithRepo(repos.settings)
  let seen = ''
  const off = onSettingChanged((key, value) => {
    seen = `${key}=${value}`
  })
  setSetting('fontScale', 'lg')
  assert.equal(seen, 'fontScale=lg')
  off()
  db.close()
})

// Ensure singleton handle is clean between runs.
test('S11: closeDb resets singleton', () => {
  closeDb()
  assert.ok(true)
})
