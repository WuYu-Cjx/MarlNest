import type { MarlDatabase } from '../index'
import type { PermissionMode, Room, RoomMember } from '@shared/types'
import { newId, nowIso } from '../helpers'

export type RoomInput = Omit<
  Room,
  | 'id'
  | 'created_at'
  | 'mode'
  | 'secretary_member_id'
  | 'model_id'
  | 'member_id'
  | 'permission_mode'
  | 'workspace_dir'
  | 'task_brief'
  | 'proactive_enabled'
> & {
  id?: string
  mode?: Room['mode'] | null
  secretary_member_id?: string | null
  model_id?: string | null
  member_id?: string | null
  permission_mode?: PermissionMode
  workspace_dir?: string
  task_brief?: string
  proactive_enabled?: number
}

const COLUMNS =
  'id, type, name, mode, secretary_member_id, max_rounds, token_budget, model_id, member_id, ' +
  'permission_mode, workspace_dir, task_brief, proactive_enabled, created_at'

function normalizePermission(value: unknown): PermissionMode {
  return value === 'full' || value === 'manual' || value === 'auto' ? value : 'auto'
}

function rowToRoom(row: Record<string, unknown>): Room {
  return {
    id: row.id as string,
    type: row.type as Room['type'],
    name: row.name as string,
    mode: (row.mode as Room['mode'] | null) ?? null,
    secretary_member_id: (row.secretary_member_id as string | null) ?? null,
    max_rounds: row.max_rounds as number,
    token_budget: row.token_budget as number,
    model_id: (row.model_id as string | null) ?? null,
    member_id: (row.member_id as string | null) ?? null,
    permission_mode: normalizePermission(row.permission_mode),
    workspace_dir: (row.workspace_dir as string | null) ?? '',
    task_brief: (row.task_brief as string | null) ?? '',
    proactive_enabled: (row.proactive_enabled as number | null) ?? 0,
    created_at: row.created_at as string,
  }
}

export function createRoomRepository(db: MarlDatabase) {
  const insert = db.prepare(
    `INSERT INTO rooms (id, type, name, mode, secretary_member_id, max_rounds, token_budget, model_id,
       member_id, permission_mode, workspace_dir, task_brief, proactive_enabled, created_at)
     VALUES (@id, @type, @name, @mode, @secretary_member_id, @max_rounds, @token_budget, @model_id,
       @member_id, @permission_mode, @workspace_dir, @task_brief, @proactive_enabled, @created_at)`,
  )
  const get = db.prepare(`SELECT ${COLUMNS} FROM rooms WHERE id = ?`)
  const all = db.prepare(`SELECT ${COLUMNS} FROM rooms ORDER BY created_at ASC`)
  const byType = db.prepare(`SELECT ${COLUMNS} FROM rooms WHERE type = ? ORDER BY created_at ASC`)
  const byMember = db.prepare(
    `SELECT ${COLUMNS} FROM rooms WHERE type = 'direct' AND member_id = ? LIMIT 1`,
  )
  const update = db.prepare(
    `UPDATE rooms SET type=@type, name=@name, mode=@mode, secretary_member_id=@secretary_member_id,
       max_rounds=@max_rounds, token_budget=@token_budget, model_id=@model_id, member_id=@member_id,
       permission_mode=@permission_mode, workspace_dir=@workspace_dir, task_brief=@task_brief,
       proactive_enabled=@proactive_enabled WHERE id=@id`,
  )
  const remove = db.prepare('DELETE FROM rooms WHERE id = ?')

  const addMember = db.prepare(
    'INSERT INTO room_members (room_id, member_id, joined_at) VALUES (?, ?, ?)',
  )
  const removeMember = db.prepare('DELETE FROM room_members WHERE room_id = ? AND member_id = ?')
  const listMembers = db.prepare(
    'SELECT room_id, member_id, joined_at FROM room_members WHERE room_id = ? ORDER BY joined_at ASC, rowid ASC',
  )

  function rowToRoomMember(row: Record<string, unknown>): RoomMember {
    return {
      room_id: row.room_id as string,
      member_id: row.member_id as string,
      joined_at: row.joined_at as string,
    }
  }

  return {
    create(input: RoomInput): Room {
      const room: Room = {
        ...input,
        id: input.id ?? newId(),
        mode: input.mode ?? null,
        secretary_member_id: input.secretary_member_id ?? null,
        model_id: input.model_id ?? null,
        member_id: input.member_id ?? null,
        permission_mode: input.permission_mode ?? 'auto',
        workspace_dir: input.workspace_dir ?? '',
        task_brief: input.task_brief ?? '',
        proactive_enabled: input.proactive_enabled ?? 0,
        created_at: nowIso(),
      }
      insert.run(room)
      return room
    },
    get(id: string): Room | undefined {
      const row = get.get(id)
      return row ? rowToRoom(row as Record<string, unknown>) : undefined
    },
    list(): Room[] {
      return (all.all() as Record<string, unknown>[]).map(rowToRoom)
    },
    listByType(type: Room['type']): Room[] {
      return (byType.all(type) as Record<string, unknown>[]).map(rowToRoom)
    },
    findByMember(memberId: string): Room | undefined {
      const row = byMember.get(memberId)
      return row ? rowToRoom(row as Record<string, unknown>) : undefined
    },
    update(id: string, patch: Partial<RoomInput>): Room | undefined {
      const current = this.get(id)
      if (!current) return undefined
      update.run({ ...current, ...patch, id })
      return this.get(id)
    },
    remove(id: string): boolean {
      return remove.run(id).changes > 0
    },
    addMember(roomId: string, memberId: string): void {
      addMember.run(roomId, memberId, nowIso())
    },
    removeMember(roomId: string, memberId: string): boolean {
      return removeMember.run(roomId, memberId).changes > 0
    },
    listMembers(roomId: string): RoomMember[] {
      return (listMembers.all(roomId) as Record<string, unknown>[]).map(rowToRoomMember)
    },
  }
}

export type RoomRepository = ReturnType<typeof createRoomRepository>
