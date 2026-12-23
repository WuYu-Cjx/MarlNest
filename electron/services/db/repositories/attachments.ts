import type { MarlDatabase } from '../index'
import type { Attachment } from '@shared/types'
import { newId, nowIso } from '../helpers'

export type AttachmentInput = Omit<
  Attachment,
  'id' | 'created_at' | 'message_id' | 'thumb_path' | 'extract_status' | 'extract_note'
> & {
  id?: string
  message_id?: string | null
  thumb_path?: string | null
  extract_status?: string
  extract_note?: string
}

export type AttachmentPatch = Partial<
  Pick<
    Attachment,
    | 'message_id'
    | 'kind'
    | 'file_name'
    | 'mime'
    | 'size_bytes'
    | 'stored_path'
    | 'thumb_path'
    | 'width'
    | 'height'
    | 'duration_ms'
    | 'frames_json'
    | 'extracted_text'
    | 'extract_status'
    | 'extract_note'
  >
>

const COLUMNS =
  'id, room_id, message_id, kind, file_name, mime, size_bytes, sha256, stored_path, thumb_path, ' +
  'width, height, duration_ms, frames_json, extracted_text, extract_status, extract_note, created_at'

const PATCH_COLUMNS: Record<keyof AttachmentPatch, string> = {
  message_id: 'message_id',
  kind: 'kind',
  file_name: 'file_name',
  mime: 'mime',
  size_bytes: 'size_bytes',
  stored_path: 'stored_path',
  thumb_path: 'thumb_path',
  width: 'width',
  height: 'height',
  duration_ms: 'duration_ms',
  frames_json: 'frames_json',
  extracted_text: 'extracted_text',
  extract_status: 'extract_status',
  extract_note: 'extract_note',
}

function rowToAttachment(row: Record<string, unknown>): Attachment {
  return {
    id: row.id as string,
    room_id: row.room_id as string,
    message_id: (row.message_id as string | null) ?? null,
    kind: row.kind as Attachment['kind'],
    file_name: row.file_name as string,
    mime: row.mime as string,
    size_bytes: row.size_bytes as number,
    sha256: row.sha256 as string,
    stored_path: row.stored_path as string,
    thumb_path: (row.thumb_path as string | null) ?? null,
    width: row.width as number,
    height: row.height as number,
    duration_ms: row.duration_ms as number,
    frames_json: row.frames_json as string,
    extracted_text: row.extracted_text as string,
    extract_status: (row.extract_status as string) ?? 'none',
    extract_note: (row.extract_note as string) ?? '',
    created_at: row.created_at as string,
  }
}

export function createAttachmentRepository(db: MarlDatabase) {
  const insert = db.prepare(
    `INSERT INTO attachments (id, room_id, message_id, kind, file_name, mime, size_bytes, sha256,
       stored_path, thumb_path, width, height, duration_ms, frames_json, extracted_text,
       extract_status, extract_note, created_at)
     VALUES (@id, @room_id, @message_id, @kind, @file_name, @mime, @size_bytes, @sha256,
       @stored_path, @thumb_path, @width, @height, @duration_ms, @frames_json, @extracted_text,
       @extract_status, @extract_note, @created_at)`,
  )
  const get = db.prepare(`SELECT ${COLUMNS} FROM attachments WHERE id = ?`)
  const byMessage = db.prepare(
    `SELECT ${COLUMNS} FROM attachments WHERE message_id = ? ORDER BY created_at, rowid`,
  )
  const byRoom = db.prepare(
    `SELECT ${COLUMNS} FROM attachments WHERE room_id = ? ORDER BY created_at, rowid`,
  )
  const draftsByRoom = db.prepare(
    `SELECT ${COLUMNS} FROM attachments WHERE room_id = ? AND message_id IS NULL ORDER BY created_at, rowid`,
  )
  const bySha256 = db.prepare(`SELECT ${COLUMNS} FROM attachments WHERE sha256 = ?`)
  const countBySha = db.prepare('SELECT COUNT(*) AS n FROM attachments WHERE sha256 = ?')
  const attachToMessage = db.prepare('UPDATE attachments SET message_id = ? WHERE id = ?')
  const removeStmt = db.prepare('DELETE FROM attachments WHERE id = ?')

  return {
    create(input: AttachmentInput): Attachment {
      const attachment: Attachment = {
        ...input,
        id: input.id ?? newId(),
        message_id: input.message_id ?? null,
        thumb_path: input.thumb_path ?? null,
        extract_status: input.extract_status ?? 'none',
        extract_note: input.extract_note ?? '',
        created_at: nowIso(),
      }
      insert.run(attachment)
      return attachment
    },
    get(id: string): Attachment | undefined {
      const row = get.get(id)
      return row ? rowToAttachment(row as Record<string, unknown>) : undefined
    },
    listByMessage(messageId: string): Attachment[] {
      return (byMessage.all(messageId) as Record<string, unknown>[]).map(rowToAttachment)
    },
    listByRoom(roomId: string): Attachment[] {
      return (byRoom.all(roomId) as Record<string, unknown>[]).map(rowToAttachment)
    },
    listDrafts(roomId: string): Attachment[] {
      return (draftsByRoom.all(roomId) as Record<string, unknown>[]).map(rowToAttachment)
    },
    findBySha256(sha256: string): Attachment[] {
      return (bySha256.all(sha256) as Record<string, unknown>[]).map(rowToAttachment)
    },
    countBySha256(sha256: string): number {
      return (countBySha.get(sha256) as { n: number } | undefined)?.n ?? 0
    },
    attachToMessage(id: string, messageId: string | null): Attachment | undefined {
      attachToMessage.run(messageId, id)
      return this.get(id)
    },
    update(id: string, patch: AttachmentPatch): Attachment | undefined {
      const keys = (Object.keys(patch) as Array<keyof AttachmentPatch>).filter(
        (key) => patch[key] !== undefined,
      )
      if (keys.length === 0) return this.get(id)
      const sets = keys.map((key) => `${PATCH_COLUMNS[key]} = @${key}`)
      const params: Record<string, unknown> = { id }
      for (const key of keys) params[key] = patch[key]
      db.prepare(`UPDATE attachments SET ${sets.join(', ')} WHERE id = @id`).run(params)
      return this.get(id)
    },
    remove(id: string): boolean {
      return removeStmt.run(id).changes > 0
    },
  }
}

export type AttachmentRepository = ReturnType<typeof createAttachmentRepository>
