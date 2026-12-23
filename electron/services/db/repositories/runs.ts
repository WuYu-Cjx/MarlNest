import type { MarlDatabase } from '../index'
import type { Run } from '@shared/types'
import { newId, nowIso } from '../helpers'

export type RunInput = Omit<Run, 'id' | 'started_at' | 'updated_at'> & {
  id?: string
  started_at?: string
}

const COLUMNS = 'id, room_id, kind, status, cursor_json, started_at, updated_at'

function rowToRun(row: Record<string, unknown>): Run {
  return {
    id: row.id as string,
    room_id: row.room_id as string,
    kind: row.kind as Run['kind'],
    status: row.status as Run['status'],
    cursor_json: row.cursor_json as string,
    started_at: row.started_at as string,
    updated_at: row.updated_at as string,
  }
}

export function createRunRepository(db: MarlDatabase) {
  const insert = db.prepare(
    `INSERT INTO runs (id, room_id, kind, status, cursor_json, started_at, updated_at)
     VALUES (@id, @room_id, @kind, @status, @cursor_json, @started_at, @updated_at)`,
  )
  const get = db.prepare(`SELECT ${COLUMNS} FROM runs WHERE id = ?`)
  const activeByRoom = db.prepare(
    `SELECT ${COLUMNS} FROM runs WHERE room_id = ? AND status IN ('running','paused','paused_limit')
     ORDER BY started_at DESC LIMIT 1`,
  )
  const update = db.prepare(
    `UPDATE runs SET status=@status, cursor_json=@cursor_json, updated_at=@updated_at WHERE id=@id`,
  )

  return {
    create(input: RunInput): Run {
      const ts = nowIso()
      const run: Run = {
        ...input,
        id: input.id ?? newId(),
        started_at: input.started_at ?? ts,
        updated_at: ts,
      }
      insert.run(run)
      return run
    },
    get(id: string): Run | undefined {
      const row = get.get(id)
      return row ? rowToRun(row as Record<string, unknown>) : undefined
    },
    activeByRoom(roomId: string): Run | undefined {
      const row = activeByRoom.get(roomId)
      return row ? rowToRun(row as Record<string, unknown>) : undefined
    },
    update(id: string, patch: { status?: Run['status']; cursor_json?: string }): Run | undefined {
      const current = this.get(id)
      if (!current) return undefined
      update.run({
        status: patch.status ?? current.status,
        cursor_json: patch.cursor_json ?? current.cursor_json,
        updated_at: nowIso(),
        id,
      })
      return this.get(id)
    },
  }
}

export type RunRepository = ReturnType<typeof createRunRepository>
