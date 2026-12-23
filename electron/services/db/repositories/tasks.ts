import type { MarlDatabase } from '../index'
import type { Task } from '@shared/types'
import { newId, nowIso } from '../helpers'

export type TaskInput = Omit<Task, 'id' | 'created_at' | 'result_message_id' | 'done_at'> & {
  id?: string
  result_message_id?: string | null
  done_at?: string | null
}

const COLUMNS =
  'id, room_id, assignee_id, title, brief, status, result_message_id, created_at, done_at'

function rowToTask(row: Record<string, unknown>): Task {
  return {
    id: row.id as string,
    room_id: row.room_id as string,
    assignee_id: row.assignee_id as string,
    title: row.title as string,
    brief: row.brief as string,
    status: row.status as Task['status'],
    result_message_id: (row.result_message_id as string | null) ?? null,
    created_at: row.created_at as string,
    done_at: (row.done_at as string | null) ?? null,
  }
}

export function createTaskRepository(db: MarlDatabase) {
  const insert = db.prepare(
    `INSERT INTO tasks (id, room_id, assignee_id, title, brief, status, result_message_id, created_at, done_at)
     VALUES (@id, @room_id, @assignee_id, @title, @brief, @status, @result_message_id, @created_at, @done_at)`,
  )
  const get = db.prepare(`SELECT ${COLUMNS} FROM tasks WHERE id = ?`)
  const byRoom = db.prepare(
    `SELECT ${COLUMNS} FROM tasks WHERE room_id = ? ORDER BY created_at ASC, rowid ASC`,
  )
  const update = db.prepare(
    `UPDATE tasks SET assignee_id=@assignee_id, title=@title, brief=@brief, status=@status,
       result_message_id=@result_message_id, done_at=@done_at WHERE id=@id`,
  )
  const remove = db.prepare('DELETE FROM tasks WHERE id = ?')

  return {
    create(input: TaskInput): Task {
      const task: Task = {
        ...input,
        id: input.id ?? newId(),
        result_message_id: input.result_message_id ?? null,
        done_at: input.done_at ?? null,
        created_at: nowIso(),
      }
      insert.run(task)
      return task
    },
    get(id: string): Task | undefined {
      const row = get.get(id)
      return row ? rowToTask(row as Record<string, unknown>) : undefined
    },
    listByRoom(roomId: string): Task[] {
      return (byRoom.all(roomId) as Record<string, unknown>[]).map(rowToTask)
    },
    update(id: string, patch: Partial<TaskInput>): Task | undefined {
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

export type TaskRepository = ReturnType<typeof createTaskRepository>
