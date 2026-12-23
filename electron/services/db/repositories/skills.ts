import type { MarlDatabase } from '../index'
import type { Skill, MemberSkill } from '@shared/types'
import { newId, nowIso } from '../helpers'

export type SkillInput = Omit<
  Skill,
  'id' | 'version' | 'author' | 'risk_ack_at' | 'imported_at'
> & {
  id?: string
  version?: string | null
  author?: string | null
  risk_ack_at?: string | null
  imported_at?: string | null
}

const COLUMNS =
  'id, name, description, version, author, source, content_hash, dir_path, enabled, trust, ' +
  'risk_ack_at, body_tokens, file_count, size_bytes, imported_at'

function rowToSkill(row: Record<string, unknown>): Skill {
  return {
    id: row.id as string,
    name: row.name as string,
    description: row.description as string,
    version: (row.version as string | null) ?? null,
    author: (row.author as string | null) ?? null,
    source: row.source as Skill['source'],
    content_hash: row.content_hash as string,
    dir_path: row.dir_path as string,
    enabled: row.enabled as 0 | 1,
    trust: row.trust as Skill['trust'],
    risk_ack_at: (row.risk_ack_at as string | null) ?? null,
    body_tokens: row.body_tokens as number,
    file_count: row.file_count as number,
    size_bytes: row.size_bytes as number,
    imported_at: (row.imported_at as string | null) ?? null,
  }
}

function rowToMemberSkill(row: Record<string, unknown>): MemberSkill {
  return {
    member_id: row.member_id as string,
    skill_id: row.skill_id as string,
    attached_at: row.attached_at as string,
  }
}

export function createSkillRepository(db: MarlDatabase) {
  const insert = db.prepare(
    `INSERT INTO skills (id, name, description, version, author, source, content_hash, dir_path,
       enabled, trust, risk_ack_at, body_tokens, file_count, size_bytes, imported_at)
     VALUES (@id, @name, @description, @version, @author, @source, @content_hash, @dir_path,
       @enabled, @trust, @risk_ack_at, @body_tokens, @file_count, @size_bytes, @imported_at)`,
  )
  const get = db.prepare(`SELECT ${COLUMNS} FROM skills WHERE id = ?`)
  const all = db.prepare(`SELECT ${COLUMNS} FROM skills ORDER BY name ASC`)
  const update = db.prepare(
    `UPDATE skills SET name=@name, description=@description, version=@version, author=@author,
       source=@source, content_hash=@content_hash, dir_path=@dir_path, enabled=@enabled,
       trust=@trust, risk_ack_at=@risk_ack_at, body_tokens=@body_tokens, file_count=@file_count,
       size_bytes=@size_bytes, imported_at=@imported_at WHERE id=@id`,
  )
  const remove = db.prepare('DELETE FROM skills WHERE id = ?')

  const attach = db.prepare(
    'INSERT INTO member_skills (member_id, skill_id, attached_at) VALUES (?, ?, ?)',
  )
  const detach = db.prepare('DELETE FROM member_skills WHERE member_id = ? AND skill_id = ?')
  const skillsForMember = db.prepare(
    `SELECT ms.member_id, ms.skill_id, ms.attached_at FROM member_skills ms
     WHERE ms.member_id = ? ORDER BY ms.attached_at ASC`,
  )
  const membersForSkill = db.prepare(
    `SELECT ms.member_id, ms.skill_id, ms.attached_at FROM member_skills ms
     WHERE ms.skill_id = ? ORDER BY ms.attached_at ASC`,
  )

  return {
    create(input: SkillInput): Skill {
      const skill: Skill = {
        ...input,
        id: input.id ?? newId(),
        version: input.version ?? null,
        author: input.author ?? null,
        risk_ack_at: input.risk_ack_at ?? null,
        imported_at: input.imported_at ?? null,
      }
      insert.run(skill)
      return skill
    },
    get(id: string): Skill | undefined {
      const row = get.get(id)
      return row ? rowToSkill(row as Record<string, unknown>) : undefined
    },
    list(): Skill[] {
      return (all.all() as Record<string, unknown>[]).map(rowToSkill)
    },
    update(id: string, patch: Partial<SkillInput>): Skill | undefined {
      const current = this.get(id)
      if (!current) return undefined
      update.run({ ...current, ...patch, id })
      return this.get(id)
    },
    remove(id: string): boolean {
      return remove.run(id).changes > 0
    },
    attach(memberId: string, skillId: string): void {
      attach.run(memberId, skillId, nowIso())
    },
    detach(memberId: string, skillId: string): boolean {
      return detach.run(memberId, skillId).changes > 0
    },
    listForMember(memberId: string): MemberSkill[] {
      return (skillsForMember.all(memberId) as Record<string, unknown>[]).map(rowToMemberSkill)
    },
    listMembersForSkill(skillId: string): MemberSkill[] {
      return (membersForSkill.all(skillId) as Record<string, unknown>[]).map(rowToMemberSkill)
    },
  }
}

export type SkillRepository = ReturnType<typeof createSkillRepository>
