import type { MarlDatabase } from '../index'
import type { ProactiveTask } from '@shared/types'
import { newId, nowIso } from '../helpers'

export type ProactiveTaskInput = Omit<
  ProactiveTask,
  | 'id'
  | 'created_at'
  | 'updated_at'
  | 'last_run_at'
  | 'last_status'
  | 'last_result_message_id'
  | 'source_message_id'
> & {
  id?: string
  last_run_at?: string | null
  last_status?: string | null
  last_result_message_id?: string | null
  source_message_id?: string | null
}

const COLUMNS =
  'id, title, owner_member_id, room_id, schedule_kind, schedule_expr, prompt, enabled, next_run_at, ' +
  'last_run_at, last_status, last_result_message_id, created_by, source_message_id, created_at, updated_at'

function rowToProactiveTask(row: Record<string, unknown>): ProactiveTask {
  return {
    id: row.id as string,
    title: row.title as string,
    owner_member_id: row.owner_member_id as string,
    room_id: row.room_id as string,
    schedule_kind: row.schedule_kind as ProactiveTask['schedule_kind'],
    schedule_expr: row.schedule_expr as string,
    prompt: row.prompt as string,
    enabled: row.enabled as 0 | 1,
    next_run_at: row.next_run_at as string,
    last_run_at: (row.last_run_at as string | null) ?? null,
    last_status: (row.last_status as string | null) ?? null,
    last_result_message_id: (row.last_result_message_id as string | null) ?? null,
    created_by: row.created_by as ProactiveTask['created_by'],
    source_message_id: (row.source_message_id as string | null) ?? null,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
  }
}

export function createProactiveTaskRepository(db: MarlDatabase) {
  const insert = db.prepare(
    `INSERT INTO proactive_tasks (id, title, owner_member_id, room_id, schedule_kind, schedule_expr,
       prompt, enabled, next_run_at, last_run_at, last_status, last_result_message_id, created_by,
       source_message_id, created_at, updated_at)
     VALUES (@id, @title, @owner_member_id, @room_id, @schedule_kind, @schedule_expr,
       @prompt, @enabled, @next_run_at, @last_run_at, @last_status, @last_result_message_id, @created_by,
       @source_message_id, @created_at, @updated_at)`,
  )
  const get = db.prepare(`SELECT ${COLUMNS} FROM proactive_tasks WHERE id = ?`)
  const all = db.prepare(`SELECT ${COLUMNS} FROM proactive_tasks ORDER BY created_at ASC`)
  const update = db.prepare(
    `UPDATE proactive_tasks SET title=@title, owner_member_id=@owner_member_id, room_id=@room_id,
       schedule_kind=@schedule_kind, schedule_expr=@schedule_expr, prompt=@prompt, enabled=@enabled,
       next_run_at=@next_run_at, last_run_at=@last_run_at, last_status=@last_status,
       last_result_message_id=@last_result_message_id, updated_at=@updated_at WHERE id=@id`,
  )
  const remove = db.prepare('DELETE FROM proactive_tasks WHERE id = ?')

  return {
    create(input: ProactiveTaskInput): ProactiveTask {
      const ts = nowIso()
      const task: ProactiveTask = {
        ...input,
        id: input.id ?? newId(),
        last_run_at: input.last_run_at ?? null,
        last_status: input.last_status ?? null,
        last_result_message_id: input.last_result_message_id ?? null,
        source_message_id: input.source_message_id ?? null,
        created_at: ts,
        updated_at: ts,
      }
      insert.run(task)
      return task
    },
    get(id: string): ProactiveTask | undefined {
      const row = get.get(id)
      return row ? rowToProactiveTask(row as Record<string, unknown>) : undefined
    },
    list(): ProactiveTask[] {
      return (all.all() as Record<string, unknown>[]).map(rowToProactiveTask)
    },
    update(id: string, patch: Partial<ProactiveTaskInput>): ProactiveTask | undefined {
      const current = this.get(id)
      if (!current) return undefined
      update.run({ ...current, ...patch, id, updated_at: nowIso() })
      return this.get(id)
    },
    remove(id: string): boolean {
      return remove.run(id).changes > 0
    },
  }
}

export type ProactiveTaskRepository = ReturnType<typeof createProactiveTaskRepository>
