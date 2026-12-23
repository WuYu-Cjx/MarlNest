import type { MarlDatabase } from '../index'
import type { Member } from '@shared/types'
import { newId, nowIso } from '../helpers'

export type MemberInput = Omit<Member, 'id' | 'created_at' | 'reports_to'> & {
  id?: string
  reports_to?: string | null
}

const COLUMNS =
  'id, name, avatar, color, position_id, model_id, system_prompt_addon, reports_to, can_be_secretary, created_at'

function rowToMember(row: Record<string, unknown>): Member {
  return {
    id: row.id as string,
    name: row.name as string,
    avatar: row.avatar as string,
    color: row.color as string,
    position_id: row.position_id as string,
    model_id: row.model_id as string,
    system_prompt_addon: row.system_prompt_addon as string,
    reports_to: (row.reports_to as string | null) ?? null,
    can_be_secretary: row.can_be_secretary as 0 | 1,
    created_at: row.created_at as string,
  }
}

export function createMemberRepository(db: MarlDatabase) {
  const insert = db.prepare(
    `INSERT INTO members (id, name, avatar, color, position_id, model_id, system_prompt_addon,
       reports_to, can_be_secretary, created_at)
     VALUES (@id, @name, @avatar, @color, @position_id, @model_id, @system_prompt_addon,
       @reports_to, @can_be_secretary, @created_at)`,
  )
  const get = db.prepare(`SELECT ${COLUMNS} FROM members WHERE id = ?`)
  const all = db.prepare(`SELECT ${COLUMNS} FROM members ORDER BY created_at ASC`)
  const update = db.prepare(
    `UPDATE members SET name=@name, avatar=@avatar, color=@color, position_id=@position_id,
       model_id=@model_id, system_prompt_addon=@system_prompt_addon, reports_to=@reports_to,
       can_be_secretary=@can_be_secretary WHERE id=@id`,
  )
  const remove = db.prepare('DELETE FROM members WHERE id = ?')

  return {
    create(input: MemberInput): Member {
      const member: Member = {
        ...input,
        id: input.id ?? newId(),
        reports_to: input.reports_to ?? null,
        created_at: nowIso(),
      }
      insert.run(member)
      return member
    },
    get(id: string): Member | undefined {
      const row = get.get(id)
      return row ? rowToMember(row as Record<string, unknown>) : undefined
    },
    list(): Member[] {
      return (all.all() as Record<string, unknown>[]).map(rowToMember)
    },
    update(id: string, patch: Partial<MemberInput>): Member | undefined {
      const current = this.get(id)
      if (!current) return undefined
      update.run({ ...current, ...patch, id })
      return this.get(id)
    },
    remove(id: string): boolean {
      return remove.run(id).changes > 0
    },
  }
}

export type MemberRepository = ReturnType<typeof createMemberRepository>
