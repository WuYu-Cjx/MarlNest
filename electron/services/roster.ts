/**
 * Positions and members service (S32–S34).
 *
 * - Seeds the 13 built-in position presets (秘书 + 12 profession templates)
 *   idempotently on creation.
 * - Custom position names are stored verbatim in `name_raw`: any Unicode
 *   letters, digits, punctuation, RTL/mixed scripts, 1–40 code points. Only
 *   empty/whitespace-only names and control characters are rejected.
 * - Members bind one position and one model; the same model may back several
 *   members with independent positions, prompts and org-tree placement.
 * - Both optional prompt layers (position prompt, member add-on) may be empty.
 * - `reports_to` forms a forest rooted at the user; cycles are rejected.
 */
import type { MarlDatabase } from './db'
import { createRepositories, type Repositories } from './db/repositories'
import type { Member, Model, Position } from '@shared/types'
import type { ModelCapability } from '@shared/providers'
import { isModelCapability } from '@shared/providers'
import {
  MEMBER_ADDON_MAX,
  MEMBER_NAME_MAX,
  POSITION_ICON_IDS,
  POSITION_NAME_MAX,
  POSITION_PROMPT_MAX,
  ROSTER_COLORS,
  type MemberCreateInput,
  type MemberUpdateInput,
  type MemberView,
  type PositionCreateInput,
  type PositionUpdateInput,
  type PositionView,
} from '@shared/roster'
import {
  BUILTIN_POSITIONS,
  builtinPositionId,
  builtinPositionNameKey,
} from '@shared/builtinPositions'
import { AppError } from './errors'

export function countCodePoints(text: string): number {
  return Array.from(text).length
}

function hasControlChars(text: string, allowLayout = false): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    if (code === 0x7f) return true
    if (code < 0x20) {
      if (allowLayout && (code === 0x0a || code === 0x09)) continue
      return true
    }
  }
  return false
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new AppError('INVALID_ARGUMENT', `${label} must be an object`)
  }
  return value as Record<string, unknown>
}

function readId(value: unknown, label = 'id'): string {
  if (typeof value !== 'string' || !value) {
    throw new AppError('INVALID_ARGUMENT', `${label} is required`)
  }
  return value
}

/** Verbatim display name: only whitespace-only / control / length rules apply. */
export function readDisplayName(value: unknown, label: string, max: number): string {
  if (typeof value !== 'string') {
    throw new AppError('INVALID_ARGUMENT', `${label} must be a string`)
  }
  if (value.trim() === '') {
    throw new AppError('INVALID_ARGUMENT', `${label} is required`)
  }
  if (countCodePoints(value) > max) {
    throw new AppError('INVALID_ARGUMENT', `${label} is too long`)
  }
  if (hasControlChars(value)) {
    throw new AppError('INVALID_ARGUMENT', `${label} has control characters`)
  }
  return value
}

/** Prompt text: empty allowed, newlines/tabs allowed, NUL and other controls not. */
export function readPromptText(value: unknown, label: string, max: number): string {
  if (typeof value !== 'string') {
    throw new AppError('INVALID_ARGUMENT', `${label} must be a string`)
  }
  if (countCodePoints(value) > max) {
    throw new AppError('INVALID_ARGUMENT', `${label} is too long`)
  }
  if (hasControlChars(value, true)) {
    throw new AppError('INVALID_ARGUMENT', `${label} has control characters`)
  }
  return value
}

function readColor(value: unknown, fallback: string): string {
  if (value === undefined || value === null || value === '') return fallback
  if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(value)) {
    throw new AppError('INVALID_ARGUMENT', 'color must be a hex colour')
  }
  return value
}

function readIcon(value: unknown, fallback: string): string {
  if (value === undefined || value === null || value === '') return fallback
  if (typeof value !== 'string' || !(POSITION_ICON_IDS as readonly string[]).includes(value)) {
    throw new AppError('INVALID_ARGUMENT', 'unknown position icon')
  }
  return value
}

function readBool(value: unknown, fallback: boolean, label: string): boolean {
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'boolean')
    throw new AppError('INVALID_ARGUMENT', `${label} must be a boolean`)
  return value
}

function readOptionalMemberRef(value: unknown, label: string): string | null {
  if (value === undefined || value === null || value === '') return null
  if (typeof value !== 'string') throw new AppError('INVALID_ARGUMENT', `${label} must be a string`)
  return value
}

function defaultColorFor(name: string): string {
  let hash = 0
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0
  return ROSTER_COLORS[hash % ROSTER_COLORS.length] ?? ROSTER_COLORS[0]
}

function capabilitiesOf(model: Model | undefined): ModelCapability[] {
  if (!model) return ['text']
  try {
    const parsed: unknown = JSON.parse(model.capabilities_json)
    if (!Array.isArray(parsed)) return ['text']
    const kept = parsed.filter(isModelCapability)
    if (!kept.includes('text')) kept.unshift('text')
    return kept
  } catch {
    return ['text']
  }
}

export function toPositionView(row: Position): PositionView {
  return {
    id: row.id,
    key: row.key,
    nameI18nKey: row.name_i18n_key ?? null,
    nameRaw: row.name_raw ?? null,
    systemPrompt: row.system_prompt,
    icon: row.icon,
    color: row.color,
    sort: row.sort,
    isBuiltin: row.is_builtin === 1,
  }
}

export function toMemberView(repos: Repositories, member: Member): MemberView {
  const positionRow = repos.positions.get(member.position_id)
  const position: PositionView = positionRow
    ? toPositionView(positionRow)
    : {
        id: member.position_id,
        key: member.position_id,
        nameI18nKey: null,
        nameRaw: member.position_id,
        systemPrompt: '',
        icon: 'briefcase',
        color: '#334155',
        sort: 0,
        isBuiltin: false,
      }
  const model = repos.models.get(member.model_id)
  const provider = model ? repos.providers.get(model.provider_id) : undefined
  return {
    id: member.id,
    name: member.name,
    avatar: member.avatar,
    color: member.color || defaultColorFor(member.name),
    positionId: member.position_id,
    position,
    modelId: member.model_id,
    modelName: model?.display_name ?? '',
    providerName: provider?.name ?? null,
    modelCapabilities: capabilitiesOf(model),
    systemPromptAddon: member.system_prompt_addon,
    reportsTo: member.reports_to,
    canBeSecretary: member.can_be_secretary === 1,
    createdAt: member.created_at,
  }
}

/**
 * Insert any missing built-in positions (idempotent). Built-in base prompts
 * are hidden constants resolved by `buildSystemPrompt` from the presets, so
 * `positions.system_prompt` for a built-in position only stores the user's
 * supplementary text. Older databases that still hold a seeded default prompt
 * are normalized to an empty supplement; user-written customs are kept.
 */
export function ensureBuiltinPositions(repos: Repositories): void {
  for (const preset of BUILTIN_POSITIONS) {
    const existing = repos.positions.getByKey(preset.key)
    if (!existing) {
      repos.positions.create({
        id: builtinPositionId(preset.key),
        key: preset.key,
        name_i18n_key: builtinPositionNameKey(preset.key),
        name_raw: null,
        system_prompt: '',
        icon: preset.icon,
        color: preset.color,
        sort: preset.sort,
        is_builtin: 1,
      })
      continue
    }
    if (existing.is_builtin === 1) {
      const current = existing.system_prompt.trim()
      const zh = preset.prompt['zh-CN'].trim()
      const en = preset.prompt.en.trim()
      if (current === zh || current === en) {
        repos.positions.update(existing.id, { system_prompt: '' })
      }
    }
  }
}

export interface RosterService {
  listPositions(): PositionView[]
  createPosition(input: unknown): PositionView
  updatePosition(input: unknown): PositionView
  removePosition(id: unknown): void
  listMembers(): MemberView[]
  getMember(id: string): MemberView
  createMember(input: unknown): MemberView
  updateMember(input: unknown): MemberView
  removeMember(id: unknown): void
}

export function createRosterService(db: MarlDatabase): RosterService {
  const repos: Repositories = createRepositories(db)
  ensureBuiltinPositions(repos)

  function requirePosition(id: string): Position {
    const position = repos.positions.get(id)
    if (!position) throw new AppError('NOT_FOUND', 'position not found')
    return position
  }

  function requireMember(id: string): Member {
    const member = repos.members.get(id)
    if (!member) throw new AppError('NOT_FOUND', 'member not found')
    return member
  }

  function assertReportsToValid(memberId: string | null, reportsTo: string | null): void {
    if (!reportsTo) return
    if (reportsTo === memberId) {
      throw new AppError('INVALID_ARGUMENT', 'reports_to cannot point to itself')
    }
    let cursor: string | null = reportsTo
    const seen = new Set<string>()
    while (cursor) {
      if (memberId && cursor === memberId) {
        throw new AppError('INVALID_ARGUMENT', 'reports_cycle')
      }
      if (seen.has(cursor)) {
        throw new AppError('INVALID_ARGUMENT', 'reports_cycle')
      }
      seen.add(cursor)
      const node: Member | undefined = repos.members.get(cursor)
      if (!node) throw new AppError('NOT_FOUND', 'reports_to member not found')
      cursor = node.reports_to
    }
  }

  function requireModel(modelId: string): Model {
    const model = repos.models.get(modelId)
    if (!model) throw new AppError('NOT_FOUND', 'model not found')
    return model
  }

  function listPositions(): PositionView[] {
    const list = repos.positions.list().map(toPositionView)
    return list.sort((left, right) => {
      if (left.isBuiltin !== right.isBuiltin) return left.isBuiltin ? -1 : 1
      if (left.isBuiltin) return left.sort - right.sort
      return left.id.localeCompare(right.id)
    })
  }

  function createPosition(input: unknown): PositionView {
    const raw = asRecord(input, 'position')
    const data = raw as Partial<PositionCreateInput>
    const nameRaw = readDisplayName(data.nameRaw, 'name', POSITION_NAME_MAX)
    const systemPrompt =
      data.systemPrompt === undefined
        ? ''
        : readPromptText(data.systemPrompt, 'systemPrompt', POSITION_PROMPT_MAX)
    const position = repos.positions.create({
      key: `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      name_i18n_key: null,
      name_raw: nameRaw,
      system_prompt: systemPrompt,
      icon: readIcon(data.icon, 'briefcase'),
      color: readColor(data.color, ROSTER_COLORS[7] ?? ROSTER_COLORS[0]),
      sort: 1000,
      is_builtin: 0,
    })
    return toPositionView(position)
  }

  function updatePosition(input: unknown): PositionView {
    const raw = asRecord(input, 'position')
    const data = raw as Partial<PositionUpdateInput>
    const id = readId(data.id)
    const current = requirePosition(id)
    const isBuiltin = current.is_builtin === 1
    if (isBuiltin && data.nameRaw !== undefined) {
      throw new AppError('INVALID_ARGUMENT', 'builtin position name is localized')
    }
    const patch: Partial<PositionCreateInput> = {}
    if (!isBuiltin && data.nameRaw !== undefined) {
      patch.nameRaw = readDisplayName(data.nameRaw, 'name', POSITION_NAME_MAX)
    }
    if (data.systemPrompt !== undefined) {
      patch.systemPrompt = readPromptText(data.systemPrompt, 'systemPrompt', POSITION_PROMPT_MAX)
    }
    if (data.icon !== undefined) patch.icon = readIcon(data.icon, current.icon)
    if (data.color !== undefined) patch.color = readColor(data.color, current.color)

    const updated = repos.positions.update(id, {
      ...(patch.nameRaw !== undefined ? { name_raw: patch.nameRaw } : {}),
      ...(patch.systemPrompt !== undefined ? { system_prompt: patch.systemPrompt } : {}),
      ...(patch.icon !== undefined ? { icon: patch.icon } : {}),
      ...(patch.color !== undefined ? { color: patch.color } : {}),
    })
    if (!updated) throw new AppError('NOT_FOUND', 'position not found')
    return toPositionView(updated)
  }

  function removePosition(id: unknown): void {
    const positionId = readId(id)
    const current = requirePosition(positionId)
    if (current.is_builtin === 1) {
      throw new AppError('CONFLICT', 'builtin_position')
    }
    const used = db
      .prepare('SELECT COUNT(*) AS n FROM members WHERE position_id = ?')
      .get(positionId) as { n: number }
    if (used.n > 0) throw new AppError('CONFLICT', 'position_in_use')
    repos.positions.remove(positionId)
  }

  function listMembers(): MemberView[] {
    return repos.members.list().map((member) => toMemberView(repos, member))
  }

  function getMember(id: string): MemberView {
    return toMemberView(repos, requireMember(id))
  }

  function createMember(input: unknown): MemberView {
    const raw = asRecord(input, 'member')
    const data = raw as Partial<MemberCreateInput>
    const name = readDisplayName(data.name, 'name', MEMBER_NAME_MAX)
    const positionId = readId(data.positionId, 'positionId')
    requirePosition(positionId)
    const modelId = readId(data.modelId, 'modelId')
    requireModel(modelId)
    const addon =
      data.systemPromptAddon === undefined
        ? ''
        : readPromptText(data.systemPromptAddon, 'systemPromptAddon', MEMBER_ADDON_MAX)
    const reportsTo = readOptionalMemberRef(data.reportsTo, 'reportsTo')
    assertReportsToValid(null, reportsTo)
    const canBeSecretary = readBool(data.canBeSecretary, true, 'canBeSecretary')
    const member = repos.members.create({
      name,
      avatar: '',
      color: readColor(data.color, defaultColorFor(name)),
      position_id: positionId,
      model_id: modelId,
      system_prompt_addon: addon,
      reports_to: reportsTo,
      can_be_secretary: canBeSecretary ? 1 : 0,
    })
    return toMemberView(repos, member)
  }

  function updateMember(input: unknown): MemberView {
    const raw = asRecord(input, 'member')
    const data = raw as Partial<MemberUpdateInput>
    const id = readId(data.id)
    const current = requireMember(id)

    const patch: Partial<Member> = {}
    if (data.name !== undefined) patch.name = readDisplayName(data.name, 'name', MEMBER_NAME_MAX)
    if (data.color !== undefined) patch.color = readColor(data.color, current.color)
    if (data.positionId !== undefined) {
      const nextPositionId = readId(data.positionId, 'positionId')
      requirePosition(nextPositionId)
      patch.position_id = nextPositionId
    }
    if (data.modelId !== undefined) {
      const nextModelId = readId(data.modelId, 'modelId')
      requireModel(nextModelId)
      patch.model_id = nextModelId
    }
    if (data.systemPromptAddon !== undefined) {
      patch.system_prompt_addon = readPromptText(
        data.systemPromptAddon,
        'systemPromptAddon',
        MEMBER_ADDON_MAX,
      )
    }
    if (data.canBeSecretary !== undefined) {
      patch.can_be_secretary = readBool(data.canBeSecretary, true, 'canBeSecretary') ? 1 : 0
    }
    if (data.reportsTo !== undefined) {
      const nextReportsTo = readOptionalMemberRef(data.reportsTo, 'reportsTo')
      assertReportsToValid(id, nextReportsTo)
      patch.reports_to = nextReportsTo
    }

    const targetPositionId = patch.position_id ?? current.position_id
    if (data.positionPrompt !== undefined) {
      const prompt = readPromptText(data.positionPrompt, 'positionPrompt', POSITION_PROMPT_MAX)
      repos.positions.update(targetPositionId, { system_prompt: prompt })
    }

    const updated = repos.members.update(id, patch)
    if (!updated) throw new AppError('NOT_FOUND', 'member not found')
    return toMemberView(repos, updated)
  }

  function removeMember(id: unknown): void {
    const memberId = readId(id)
    requireMember(memberId)
    const secretaryOf = db
      .prepare('SELECT COUNT(*) AS n FROM rooms WHERE secretary_member_id = ?')
      .get(memberId) as { n: number }
    if (secretaryOf.n > 0) throw new AppError('CONFLICT', 'member_is_secretary')
    const messageCount = db
      .prepare('SELECT COUNT(*) AS n FROM messages WHERE member_id = ?')
      .get(memberId) as { n: number }
    if (messageCount.n > 0) throw new AppError('CONFLICT', 'member_in_use')
    const taskCount = db
      .prepare('SELECT COUNT(*) AS n FROM tasks WHERE assignee_id = ?')
      .get(memberId) as { n: number }
    if (taskCount.n > 0) throw new AppError('CONFLICT', 'member_in_use')
    const proactiveCount = db
      .prepare('SELECT COUNT(*) AS n FROM proactive_tasks WHERE owner_member_id = ?')
      .get(memberId) as { n: number }
    if (proactiveCount.n > 0) throw new AppError('CONFLICT', 'member_in_use')
    const removeTx = db.transaction(() => {
      // Usage rows and memories can still point at messages of the member's DM
      // room even when no assistant message is attributed to the member (the
      // in-use guards above only check that case). Detach those references
      // before the room cascade, otherwise SQLite rejects the delete with a
      // bare FOREIGN KEY error. Usage history itself is kept.
      const directRoom = repos.rooms.findByMember(memberId)
      if (directRoom) {
        repos.usageLogs.detachByRoom(directRoom.id)
        repos.memories.detachSourceRoom(directRoom.id)
      }
      // usage_logs.member_id has no ON DELETE action; clear it so the member
      // row can go while the aggregate usage record survives.
      repos.usageLogs.detachByMember(memberId)
      db.prepare('UPDATE members SET reports_to = NULL WHERE reports_to = ?').run(memberId)
      db.prepare('DELETE FROM room_members WHERE member_id = ?').run(memberId)
      // Empty per-member DM rooms point at the member; drop them so the FK holds.
      db.prepare("DELETE FROM rooms WHERE type = 'direct' AND member_id = ?").run(memberId)
      repos.members.remove(memberId)
    })
    removeTx()
  }

  return {
    listPositions,
    createPosition,
    updatePosition,
    removePosition,
    listMembers,
    getMember,
    createMember,
    updateMember,
    removeMember,
  }
}

let singleton: RosterService | null = null

export function initRosterService(db: MarlDatabase): void {
  singleton = createRosterService(db)
}

export function getRosterService(): RosterService {
  if (!singleton) throw new Error('roster service not initialised')
  return singleton
}
