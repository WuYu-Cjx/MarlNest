import type { MarlDatabase } from '../index'
import type { Position } from '@shared/types'
import { newId } from '../helpers'

export type PositionInput = Omit<Position, 'id' | 'name_i18n_key' | 'name_raw'> & {
  id?: string
  name_i18n_key?: string | null
  name_raw?: string | null
}

const COLUMNS = 'id, key, name_i18n_key, name_raw, system_prompt, icon, color, sort, is_builtin'

function rowToPosition(row: Record<string, unknown>): Position {
  return {
    id: row.id as string,
    key: row.key as string,
    name_i18n_key: (row.name_i18n_key as string | null) ?? null,
    name_raw: (row.name_raw as string | null) ?? null,
    system_prompt: row.system_prompt as string,
    icon: row.icon as string,
    color: row.color as string,
    sort: row.sort as number,
    is_builtin: row.is_builtin as 0 | 1,
  }
}

export function createPositionRepository(db: MarlDatabase) {
  const insert = db.prepare(
    `INSERT INTO positions (id, key, name_i18n_key, name_raw, system_prompt, icon, color, sort, is_builtin)
     VALUES (@id, @key, @name_i18n_key, @name_raw, @system_prompt, @icon, @color, @sort, @is_builtin)`,
  )
  const get = db.prepare(`SELECT ${COLUMNS} FROM positions WHERE id = ?`)
  const byKey = db.prepare(`SELECT ${COLUMNS} FROM positions WHERE key = ?`)
  const all = db.prepare(`SELECT ${COLUMNS} FROM positions ORDER BY sort ASC, key ASC`)
  const update = db.prepare(
    `UPDATE positions SET key=@key, name_i18n_key=@name_i18n_key, name_raw=@name_raw,
       system_prompt=@system_prompt, icon=@icon, color=@color, sort=@sort, is_builtin=@is_builtin
     WHERE id=@id`,
  )
  const remove = db.prepare('DELETE FROM positions WHERE id = ?')

  return {
    create(input: PositionInput): Position {
      const position: Position = {
        ...input,
        id: input.id ?? newId(),
        name_i18n_key: input.name_i18n_key ?? null,
        name_raw: input.name_raw ?? null,
      }
      insert.run(position)
      return position
    },
    get(id: string): Position | undefined {
      const row = get.get(id)
      return row ? rowToPosition(row as Record<string, unknown>) : undefined
    },
    getByKey(key: string): Position | undefined {
      const row = byKey.get(key)
      return row ? rowToPosition(row as Record<string, unknown>) : undefined
    },
    list(): Position[] {
      return (all.all() as Record<string, unknown>[]).map(rowToPosition)
    },
    update(id: string, patch: Partial<PositionInput>): Position | undefined {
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

export type PositionRepository = ReturnType<typeof createPositionRepository>
