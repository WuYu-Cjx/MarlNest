import type { MarlDatabase } from '../index'
import type { LimitEvent } from '@shared/types'
import { newId, nowIso } from '../helpers'

export type LimitEventInput = Omit<LimitEvent, 'id' | 'ts' | 'room_id' | 'note'> & {
  id?: string
  room_id?: string | null
  note?: string | null
}

const COLUMNS = 'id, ts, kind, room_id, used_at_ts, limit_value, note, granted_tokens'

function rowToLimitEvent(row: Record<string, unknown>): LimitEvent {
  return {
    id: row.id as string,
    ts: row.ts as string,
    kind: row.kind as LimitEvent['kind'],
    room_id: (row.room_id as string | null) ?? null,
    used_at_ts: row.used_at_ts as number,
    limit_value: row.limit_value as number,
    note: (row.note as string | null) ?? null,
    granted_tokens: row.granted_tokens as number,
  }
}

export function createLimitEventRepository(db: MarlDatabase) {
  const insert = db.prepare(
    `INSERT INTO limit_events (id, ts, kind, room_id, used_at_ts, limit_value, note, granted_tokens)
     VALUES (@id, @ts, @kind, @room_id, @used_at_ts, @limit_value, @note, @granted_tokens)`,
  )
  const get = db.prepare(`SELECT ${COLUMNS} FROM limit_events WHERE id = ?`)
  const page = db.prepare(`SELECT ${COLUMNS} FROM limit_events ORDER BY ts DESC LIMIT ? OFFSET ?`)
  const count = db.prepare('SELECT COUNT(*) AS n FROM limit_events')

  return {
    create(input: LimitEventInput): LimitEvent {
      const event: LimitEvent = {
        ...input,
        id: input.id ?? newId(),
        room_id: input.room_id ?? null,
        note: input.note ?? null,
        ts: nowIso(),
      }
      insert.run(event)
      return event
    },
    get(id: string): LimitEvent | undefined {
      const row = get.get(id)
      return row ? rowToLimitEvent(row as Record<string, unknown>) : undefined
    },
    page(offset: number, limit: number): { items: LimitEvent[]; total: number } {
      const total = (count.get() as { n: number }).n
      const items = (page.all(limit, offset) as Record<string, unknown>[]).map(rowToLimitEvent)
      return { items, total }
    },
  }
}

export type LimitEventRepository = ReturnType<typeof createLimitEventRepository>
