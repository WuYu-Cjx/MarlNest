import type { MarlDatabase } from '../index'
import type { Memory } from '@shared/types'
import { newId, nowIso } from '../helpers'

export type MemoryInput = Omit<
  Memory,
  'id' | 'created_at' | 'updated_at' | 'source_message_id' | 'last_used_at' | 'superseded'
> & {
  id?: string
  source_message_id?: string | null
  last_used_at?: string | null
  superseded?: 0 | 1
}

const COLUMNS =
  'id, member_id, content, kind, source_message_id, pinned, superseded, created_at, updated_at, last_used_at, use_count'

function rowToMemory(row: Record<string, unknown>): Memory {
  return {
    id: row.id as string,
    member_id: row.member_id as string,
    content: row.content as string,
    kind: row.kind as Memory['kind'],
    source_message_id: (row.source_message_id as string | null) ?? null,
    pinned: row.pinned as 0 | 1,
    superseded: (row.superseded as 0 | 1 | undefined) ?? 0,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
    last_used_at: (row.last_used_at as string | null) ?? null,
    use_count: row.use_count as number,
  }
}

export function createMemoryRepository(db: MarlDatabase) {
  const insert = db.prepare(
    `INSERT INTO memories (id, member_id, content, kind, source_message_id, pinned, superseded,
       created_at, updated_at, last_used_at, use_count)
     VALUES (@id, @member_id, @content, @kind, @source_message_id, @pinned, @superseded,
       @created_at, @updated_at, @last_used_at, @use_count)`,
  )
  const get = db.prepare(`SELECT ${COLUMNS} FROM memories WHERE id = ?`)
  const byMember = db.prepare(
    `SELECT ${COLUMNS} FROM memories WHERE member_id = ?
     ORDER BY pinned DESC, updated_at DESC, rowid DESC`,
  )
  const activeByMember = db.prepare(
    `SELECT ${COLUMNS} FROM memories WHERE member_id = ? AND superseded = 0
     ORDER BY pinned DESC, updated_at DESC, rowid DESC`,
  )
  const update = db.prepare(
    `UPDATE memories SET content=@content, kind=@kind, source_message_id=@source_message_id,
       pinned=@pinned, superseded=@superseded, updated_at=@updated_at WHERE id=@id`,
  )
  const markUsed = db.prepare(
    'UPDATE memories SET use_count = use_count + 1, last_used_at = ? WHERE id = ?',
  )
  const markSuperseded = db.prepare(
    'UPDATE memories SET superseded = 1, updated_at = ? WHERE id = ?',
  )
  const remove = db.prepare('DELETE FROM memories WHERE id = ?')
  const removeByMember = db.prepare('DELETE FROM memories WHERE member_id = ?')
  const detachSourceMessage = db.prepare(
    'UPDATE memories SET source_message_id = NULL WHERE source_message_id = ?',
  )
  const detachSourceRoom = db.prepare(
    'UPDATE memories SET source_message_id = NULL WHERE source_message_id IN (SELECT id FROM messages WHERE room_id = ?)',
  )

  return {
    create(input: MemoryInput): Memory {
      const ts = nowIso()
      const memory: Memory = {
        ...input,
        id: input.id ?? newId(),
        source_message_id: input.source_message_id ?? null,
        superseded: input.superseded ?? 0,
        last_used_at: input.last_used_at ?? null,
        created_at: ts,
        updated_at: ts,
      }
      insert.run(memory)
      return memory
    },
    get(id: string): Memory | undefined {
      const row = get.get(id)
      return row ? rowToMemory(row as Record<string, unknown>) : undefined
    },
    listByMember(memberId: string): Memory[] {
      return (byMember.all(memberId) as Record<string, unknown>[]).map(rowToMemory)
    },
    listActiveByMember(memberId: string): Memory[] {
      return (activeByMember.all(memberId) as Record<string, unknown>[]).map(rowToMemory)
    },
    update(id: string, patch: Partial<MemoryInput>): Memory | undefined {
      const current = this.get(id)
      if (!current) return undefined
      update.run({ ...current, ...patch, id, updated_at: nowIso() })
      return this.get(id)
    },
    markUsed(id: string, at = nowIso()): boolean {
      return markUsed.run(at, id).changes > 0
    },
    markSuperseded(id: string, at = nowIso()): boolean {
      return markSuperseded.run(at, id).changes > 0
    },
    remove(id: string): boolean {
      return remove.run(id).changes > 0
    },
    removeByMember(memberId: string): number {
      return removeByMember.run(memberId).changes
    },
    detachSourceMessage(messageId: string): number {
      return detachSourceMessage.run(messageId).changes
    },
    detachSourceRoom(roomId: string): number {
      return detachSourceRoom.run(roomId).changes
    },
  }
}

export type MemoryRepository = ReturnType<typeof createMemoryRepository>
