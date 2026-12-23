import type { MarlDatabase } from '../index'
import type { Message } from '@shared/types'
import { newId, nowIso, emptyPage, type Page } from '../helpers'

export type MessageInput = Omit<
  Message,
  | 'id'
  | 'created_at'
  | 'member_id'
  | 'model_id'
  | 'run_id'
  | 'reply_to'
  | 'reply_snapshot'
  | 'error_code'
  | 'is_one_answer'
  | 'is_proactive'
  | 'artifacts_json'
> & {
  is_one_answer?: number
  is_proactive?: number
  artifacts_json?: string
  id?: string
  member_id?: string | null
  model_id?: string | null
  run_id?: string | null
  reply_to?: string | null
  reply_snapshot?: string
  error_code?: string | null
}

const COLUMNS =
  'id, room_id, member_id, role, content, thinking, status, model_id, tokens_in, tokens_out, ' +
  'ttft_ms, latency_ms, cost_usd, run_id, created_at, reply_to, reply_snapshot, error_code, is_one_answer, is_proactive, artifacts_json'

function rowToMessage(row: Record<string, unknown>): Message {
  return {
    id: row.id as string,
    room_id: row.room_id as string,
    member_id: (row.member_id as string | null) ?? null,
    role: row.role as Message['role'],
    content: row.content as string,
    thinking: row.thinking as string,
    status: row.status as Message['status'],
    model_id: (row.model_id as string | null) ?? null,
    tokens_in: row.tokens_in as number,
    tokens_out: row.tokens_out as number,
    ttft_ms: row.ttft_ms as number,
    latency_ms: row.latency_ms as number,
    cost_usd: row.cost_usd as number,
    run_id: (row.run_id as string | null) ?? null,
    created_at: row.created_at as string,
    reply_to: (row.reply_to as string | null) ?? null,
    reply_snapshot: (row.reply_snapshot as string | null) ?? '',
    error_code: (row.error_code as string | null) ?? null,
    is_one_answer: (row.is_one_answer as number) ?? 0,
    is_proactive: (row.is_proactive as number) ?? 0,
    artifacts_json: (row.artifacts_json as string | null) ?? '[]',
  }
}

export function createMessageRepository(db: MarlDatabase) {
  const insert = db.prepare(
    `INSERT INTO messages (id, room_id, member_id, role, content, thinking, status, model_id,
       tokens_in, tokens_out, ttft_ms, latency_ms, cost_usd, run_id, created_at, reply_to,
       reply_snapshot, error_code, is_one_answer, is_proactive, artifacts_json)
     VALUES (@id, @room_id, @member_id, @role, @content, @thinking, @status, @model_id,
       @tokens_in, @tokens_out, @ttft_ms, @latency_ms, @cost_usd, @run_id, @created_at, @reply_to,
       @reply_snapshot, @error_code, @is_one_answer, @is_proactive, @artifacts_json)`,
  )
  const get = db.prepare(`SELECT ${COLUMNS} FROM messages WHERE id = ?`)
  const listByRoom = db.prepare(
    `SELECT ${COLUMNS} FROM messages WHERE room_id = ? ORDER BY created_at ASC, rowid ASC`,
  )
  const countByRoom = db.prepare('SELECT COUNT(*) AS n FROM messages WHERE room_id = ?')
  const update = db.prepare(
    `UPDATE messages SET content=@content, thinking=@thinking, status=@status, model_id=@model_id,
       tokens_in=@tokens_in, tokens_out=@tokens_out, ttft_ms=@ttft_ms, latency_ms=@latency_ms,
       cost_usd=@cost_usd, run_id=@run_id, reply_to=@reply_to, reply_snapshot=@reply_snapshot,
       error_code=@error_code, is_one_answer=@is_one_answer, is_proactive=@is_proactive,
       artifacts_json=@artifacts_json WHERE id=@id`,
  )
  const remove = db.prepare('DELETE FROM messages WHERE id = ?')

  return {
    create(input: MessageInput): Message {
      const message: Message = {
        ...input,
        id: input.id ?? newId(),
        member_id: input.member_id ?? null,
        model_id: input.model_id ?? null,
        run_id: input.run_id ?? null,
        reply_to: input.reply_to ?? null,
        reply_snapshot: input.reply_snapshot ?? '',
        error_code: input.error_code ?? null,
        is_one_answer: input.is_one_answer ?? 0,
        is_proactive: input.is_proactive ?? 0,
        artifacts_json: input.artifacts_json ?? '[]',
        created_at: nowIso(),
      }
      insert.run(message)
      return message
    },
    get(id: string): Message | undefined {
      const row = get.get(id)
      return row ? rowToMessage(row as Record<string, unknown>) : undefined
    },
    listByRoom(roomId: string): Message[] {
      return (listByRoom.all(roomId) as Record<string, unknown>[]).map(rowToMessage)
    },
    pageByRoom(roomId: string, offset: number, limit: number): Page<Message> {
      const total = (countByRoom.get(roomId) as { n: number }).n
      if (total === 0) return emptyPage(offset, limit)
      const rows = db
        .prepare(
          `SELECT ${COLUMNS} FROM messages WHERE room_id = ?
           ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?`,
        )
        .all(roomId, limit, offset) as Record<string, unknown>[]
      return { items: rows.map(rowToMessage), total, offset, limit }
    },
    update(id: string, patch: Partial<MessageInput>): Message | undefined {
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

export type MessageRepository = ReturnType<typeof createMessageRepository>
