import type { MarlDatabase } from '../index'
import type { UsageLog } from '@shared/types'
import { newId, nowIso, emptyPage, type Page } from '../helpers'

export type UsageLogInput = Omit<
  UsageLog,
  | 'id'
  | 'ts'
  | 'member_id'
  | 'model_id'
  | 'provider_id'
  | 'message_id'
  | 'error_code'
  | 'context_json'
> & {
  id?: string
  member_id?: string | null
  model_id?: string | null
  provider_id?: string | null
  message_id?: string | null
  error_code?: string | null
  context_json?: string
}

const COLUMNS =
  'id, ts, room_id, member_id, model_id, provider_id, message_id, kind, tokens_in, tokens_out, ' +
  'cost_usd, ttft_ms, latency_ms, ok, error_code, context_json'

function rowToUsageLog(row: Record<string, unknown>): UsageLog {
  return {
    id: row.id as string,
    ts: row.ts as string,
    room_id: (row.room_id as string | null) ?? null,
    member_id: (row.member_id as string | null) ?? null,
    model_id: (row.model_id as string | null) ?? null,
    provider_id: (row.provider_id as string | null) ?? null,
    message_id: (row.message_id as string | null) ?? null,
    kind: row.kind as UsageLog['kind'],
    tokens_in: row.tokens_in as number,
    tokens_out: row.tokens_out as number,
    cost_usd: row.cost_usd as number,
    ttft_ms: row.ttft_ms as number,
    latency_ms: row.latency_ms as number,
    ok: row.ok as 0 | 1,
    error_code: (row.error_code as string | null) ?? null,
    context_json: (row.context_json as string | null) ?? '{}',
  }
}

export interface UsageAggregateRow {
  tokensIn: number
  tokensOut: number
  requests: number
  costUsd: number
  avgTtftMs: number
}

export function createUsageLogRepository(db: MarlDatabase) {
  const insert = db.prepare(
    `INSERT INTO usage_logs (id, ts, room_id, member_id, model_id, provider_id, message_id, kind,
       tokens_in, tokens_out, cost_usd, ttft_ms, latency_ms, ok, error_code, context_json)
     VALUES (@id, @ts, @room_id, @member_id, @model_id, @provider_id, @message_id, @kind,
       @tokens_in, @tokens_out, @cost_usd, @ttft_ms, @latency_ms, @ok, @error_code, @context_json)`,
  )
  const get = db.prepare(`SELECT ${COLUMNS} FROM usage_logs WHERE id = ?`)
  const count = db.prepare('SELECT COUNT(*) AS n FROM usage_logs')
  const page = db.prepare(`SELECT ${COLUMNS} FROM usage_logs ORDER BY ts DESC LIMIT ? OFFSET ?`)
  const remove = db.prepare('DELETE FROM usage_logs WHERE id = ?')
  const latestByRoom = db.prepare(
    `SELECT ${COLUMNS} FROM usage_logs WHERE room_id = ? AND kind = 'chat' AND tokens_in > 0
     ORDER BY ts DESC, rowid DESC LIMIT 1`,
  )
  const byRoom = db.prepare(
    `SELECT ${COLUMNS} FROM usage_logs WHERE room_id = ? ORDER BY ts ASC, rowid ASC`,
  )
  const allRows = db.prepare(`SELECT ${COLUMNS} FROM usage_logs ORDER BY ts ASC, rowid ASC`)
  const aggregateRoom = db.prepare(
    `SELECT
       COALESCE(SUM(tokens_in), 0) AS tokensIn,
       COALESCE(SUM(tokens_out), 0) AS tokensOut,
       COUNT(*) AS requests,
       COALESCE(SUM(cost_usd), 0) AS costUsd,
       COALESCE(AVG(CASE WHEN ok = 1 AND ttft_ms > 0 THEN ttft_ms END), 0) AS avgTtftMs
     FROM usage_logs WHERE room_id = ?`,
  )
  const byMessage = db.prepare(
    `SELECT ${COLUMNS} FROM usage_logs WHERE message_id = ? ORDER BY ts ASC, rowid ASC`,
  )
  const latestByRoomMember = db.prepare(
    `SELECT ${COLUMNS} FROM usage_logs
     WHERE room_id = ? AND member_id = ? AND kind = 'chat' AND tokens_in > 0
     ORDER BY ts DESC, rowid DESC LIMIT 1`,
  )
  const aggregateRoomMember = db.prepare(
    `SELECT
       COALESCE(SUM(tokens_in), 0) AS tokensIn,
       COALESCE(SUM(tokens_out), 0) AS tokensOut,
       COUNT(*) AS requests,
       COALESCE(SUM(cost_usd), 0) AS costUsd,
       COALESCE(AVG(CASE WHEN ok = 1 AND ttft_ms > 0 THEN ttft_ms END), 0) AS avgTtftMs
     FROM usage_logs WHERE room_id = ? AND member_id = ?`,
  )
  const detachMessage = db.prepare('UPDATE usage_logs SET message_id = NULL WHERE message_id = ?')
  const detachByRoom = db.prepare('UPDATE usage_logs SET message_id = NULL WHERE room_id = ?')
  const detachByMember = db.prepare('UPDATE usage_logs SET member_id = NULL WHERE member_id = ?')

  function toAggregate(row: Record<string, unknown> | undefined): UsageAggregateRow {
    return {
      tokensIn: Number(row?.tokensIn ?? 0),
      tokensOut: Number(row?.tokensOut ?? 0),
      requests: Number(row?.requests ?? 0),
      costUsd: Number(row?.costUsd ?? 0),
      avgTtftMs: Number(row?.avgTtftMs ?? 0),
    }
  }

  return {
    create(input: UsageLogInput): UsageLog {
      const log: UsageLog = {
        ...input,
        id: input.id ?? newId(),
        member_id: input.member_id ?? null,
        model_id: input.model_id ?? null,
        provider_id: input.provider_id ?? null,
        message_id: input.message_id ?? null,
        error_code: input.error_code ?? null,
        context_json: input.context_json ?? '{}',
        ts: nowIso(),
      }
      insert.run(log)
      return log
    },
    get(id: string): UsageLog | undefined {
      const row = get.get(id)
      return row ? rowToUsageLog(row as Record<string, unknown>) : undefined
    },
    page(offset: number, limit: number): Page<UsageLog> {
      const total = (count.get() as { n: number }).n
      if (total === 0) return emptyPage(offset, limit)
      const rows = page.all(limit, offset) as Record<string, unknown>[]
      return { items: rows.map(rowToUsageLog), total, offset, limit }
    },
    remove(id: string): boolean {
      return remove.run(id).changes > 0
    },
    latestByRoom(roomId: string): UsageLog | undefined {
      const row = latestByRoom.get(roomId)
      return row ? rowToUsageLog(row as Record<string, unknown>) : undefined
    },
    listByRoom(roomId: string): UsageLog[] {
      return (byRoom.all(roomId) as Record<string, unknown>[]).map(rowToUsageLog)
    },
    listAll(): UsageLog[] {
      return (allRows.all() as Record<string, unknown>[]).map(rowToUsageLog)
    },
    aggregateByRoom(roomId: string): UsageAggregateRow {
      return toAggregate(aggregateRoom.get(roomId) as Record<string, unknown> | undefined)
    },
    listByMessage(messageId: string): UsageLog[] {
      return (byMessage.all(messageId) as Record<string, unknown>[]).map(rowToUsageLog)
    },
    latestByRoomMember(roomId: string, memberId: string): UsageLog | undefined {
      const row = latestByRoomMember.get(roomId, memberId)
      return row ? rowToUsageLog(row as Record<string, unknown>) : undefined
    },
    aggregateByRoomMember(roomId: string, memberId: string): UsageAggregateRow {
      return toAggregate(
        aggregateRoomMember.get(roomId, memberId) as Record<string, unknown> | undefined,
      )
    },
    detachMessage(messageId: string): void {
      detachMessage.run(messageId)
    },
    /** Clear message links before a room's messages are cascade-deleted. */
    detachByRoom(roomId: string): number {
      return detachByRoom.run(roomId).changes
    },
    /** Clear member links before a member row is deleted; keep usage history. */
    detachByMember(memberId: string): number {
      return detachByMember.run(memberId).changes
    },
  }
}

export type UsageLogRepository = ReturnType<typeof createUsageLogRepository>
