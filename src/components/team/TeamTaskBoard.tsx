import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Plus } from 'lucide-react'
import {
  TASK_BOARD_COLUMNS,
  type TaskCreateInput,
  type TaskView,
  type TeamRoomView,
} from '@shared/team'
import type { TaskStatus } from '@shared/types'
import {
  Avatar,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Select,
  Textarea,
  type BadgeVariant,
} from '@/components/ui'
import { reportIpcError, unwrap } from '@/lib/ipc'
import { describeTeamError } from '@/lib/team'
import { toast } from '@/stores/toast'

const STATUS_VARIANT: Record<TaskStatus, BadgeVariant> = {
  pending: 'secondary',
  running: 'default',
  done: 'success',
  paused: 'warning',
  cancelled: 'secondary',
  failed: 'destructive',
}

// ---------------------------------------------------------------------------
// Manual task creation dialog (S38)
// ---------------------------------------------------------------------------

function TaskCreateForm({
  room,
  onClose,
  onCreated,
}: {
  room: TeamRoomView
  onClose: () => void
  onCreated: (task: TaskView) => void
}) {
  const { t } = useTranslation('team')
  const [assigneeId, setAssigneeId] = useState(room.members[0]?.id ?? '')
  const [title, setTitle] = useState('')
  const [brief, setBrief] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const submit = async (): Promise<void> => {
    const bridge = window.marl?.tasks
    if (!bridge || saving) return
    setError(null)
    if (!assigneeId) {
      setError(t('tasks.create.assigneeRequired'))
      return
    }
    if (title.trim() === '') {
      setError(t('tasks.create.titleRequired'))
      return
    }
    setSaving(true)
    try {
      const payload: TaskCreateInput = {
        roomId: room.id,
        assigneeId,
        title,
        brief: brief.trim() ? brief : undefined,
      }
      const created = await unwrap(bridge.create(payload))
      toast({ title: t('tasks.create.created'), variant: 'success' })
      onCreated(created)
    } catch (caught) {
      setError(describeTeamError(caught, t))
    } finally {
      setSaving(false)
    }
  }

  return (
    <DialogContent className="max-w-lg" data-task-dialog>
      <DialogHeader>
        <DialogTitle>{t('tasks.create.title')}</DialogTitle>
      </DialogHeader>
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5" data-task-assignee-select>
          <span className="text-footnote font-medium text-foreground">
            {t('tasks.create.assignee')}
          </span>
          <Select
            value={assigneeId || undefined}
            onValueChange={setAssigneeId}
            options={room.members.map((member) => ({ value: member.id, label: member.name }))}
            placeholder={t('tasks.create.assigneePlaceholder')}
            aria-label={t('tasks.create.assignee')}
          />
        </div>
        <label className="flex flex-col gap-1.5">
          <span className="text-footnote font-medium text-foreground">
            {t('tasks.create.taskTitle')}
          </span>
          <Input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder={t('tasks.create.taskTitlePlaceholder')}
            aria-label={t('tasks.create.taskTitle')}
            autoFocus
            data-task-title-input
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-footnote font-medium text-foreground">
            {t('tasks.create.brief')}
          </span>
          <Textarea
            value={brief}
            onChange={(event) => setBrief(event.target.value)}
            placeholder={t('tasks.create.briefPlaceholder')}
            aria-label={t('tasks.create.brief')}
            rows={3}
            data-task-brief-input
          />
        </label>
        {error ? (
          <p
            className="rounded-xl bg-destructive/10 px-3 py-2 text-footnote text-destructive"
            role="alert"
            data-task-dialog-error
          >
            {error}
          </p>
        ) : null}
      </div>
      <DialogFooter>
        <Button variant="glass" onClick={onClose} disabled={saving}>
          {t('common:actions.cancel')}
        </Button>
        <Button variant="prominent" loading={saving} onClick={() => void submit()} data-task-save>
          {saving ? t('tasks.create.submitting') : t('tasks.create.submit')}
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}

function TaskCreateDialog({
  room,
  onClose,
  onCreated,
}: {
  room: TeamRoomView
  onClose: () => void
  onCreated: (task: TaskView) => void
}) {
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <TaskCreateForm room={room} onClose={onClose} onCreated={onCreated} />
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// Task card + board
// ---------------------------------------------------------------------------

function TaskCard({
  task,
  onJumpToMessage,
}: {
  task: TaskView
  onJumpToMessage: (messageId: string) => void
}) {
  const { t } = useTranslation('team')
  const resultId = task.resultMessageId
  return (
    <li
      className="flex flex-col gap-1 rounded-xl border border-border bg-card p-2.5"
      data-task-card
      data-task-id={task.id}
      data-task-number={task.number}
      data-task-status={task.status}
    >
      <div className="flex items-center gap-1.5">
        <span
          className="text-caption font-medium text-muted-foreground tabular-nums"
          data-task-number-label
        >
          {t('tasks.card.number', { number: task.number })}
        </span>
        <Badge variant={STATUS_VARIANT[task.status]} className="ms-auto" data-task-status-badge>
          {t(`status.${task.status}`)}
        </Badge>
      </div>
      <p className="text-footnote font-medium break-words text-foreground">
        <bdi>{task.title}</bdi>
      </p>
      <div className="flex items-center gap-1.5 text-caption text-muted-foreground">
        <Avatar name={task.assigneeName || '?'} size="sm" />
        <span className="min-w-0 truncate">
          {t('tasks.card.assignee', { name: task.assigneeName })}
        </span>
      </div>
      {task.brief ? (
        <p className="line-clamp-2 text-caption whitespace-pre-wrap text-muted-foreground">
          {task.brief}
        </p>
      ) : null}
      <div className="mt-0.5">
        {resultId ? (
          <Button
            variant="plain"
            size="sm"
            className="h-6 px-1.5 text-caption"
            onClick={() => onJumpToMessage(resultId)}
            data-task-result
          >
            {t('tasks.card.result')}
            <ChevronRight size={12} strokeWidth={2} aria-hidden="true" />
          </Button>
        ) : (
          <span className="text-caption text-muted-foreground" data-task-no-result>
            {t('tasks.card.noResult')}
          </span>
        )}
      </div>
    </li>
  )
}

export function TeamTaskBoard({
  room,
  onJumpToMessage,
}: {
  room: TeamRoomView
  onJumpToMessage: (messageId: string) => void
}) {
  const { t } = useTranslation('team')
  const [tasks, setTasks] = useState<TaskView[] | null>(null)
  const [createOpen, setCreateOpen] = useState(false)

  const load = useCallback(async (): Promise<void> => {
    const bridge = window.marl?.tasks
    if (!bridge) {
      setTasks([])
      return
    }
    try {
      setTasks(await unwrap(bridge.list(room.id)))
    } catch (error) {
      reportIpcError(error)
      setTasks((prev) => prev ?? [])
    }
  }, [room.id])

  useEffect(() => {
    setTasks(null)
    void load()
    const bridge = window.marl?.tasks
    if (!bridge) return
    return bridge.onChanged((event) => {
      if (event.roomId === room.id) void load()
    })
  }, [load, room.id])

  return (
    <div className="flex flex-col gap-3" data-task-board data-task-board-room={room.id}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-footnote font-semibold text-foreground">{t('tasks.title')}</h2>
        <Button variant="prominent" size="sm" onClick={() => setCreateOpen(true)} data-new-task>
          <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
          {t('tasks.new')}
        </Button>
      </div>

      {tasks === null ? (
        <div className="flex flex-col gap-2" aria-hidden="true">
          <div className="h-14 w-full animate-pulse rounded-xl bg-muted/60" />
          <div className="h-14 w-full animate-pulse rounded-xl bg-muted/60" />
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {tasks.length === 0 ? (
            <p className="text-caption text-muted-foreground" data-task-board-empty>
              {t('tasks.empty')}
            </p>
          ) : null}
          {TASK_BOARD_COLUMNS.map((status) => {
            const items = tasks.filter((task) => task.status === status)
            return (
              <section key={status} className="flex flex-col gap-1.5" data-task-column={status}>
                <header className="flex items-center gap-1.5">
                  <span className="text-caption font-medium text-muted-foreground">
                    {t(`tasks.columns.${status}`)}
                  </span>
                  <Badge variant="outline" className="px-1.5 py-0" data-task-column-count>
                    {items.length}
                  </Badge>
                </header>
                {items.length === 0 ? (
                  <p className="px-1 text-caption text-muted-foreground/70">—</p>
                ) : (
                  <ul className="flex flex-col gap-1.5">
                    {items.map((task) => (
                      <TaskCard key={task.id} task={task} onJumpToMessage={onJumpToMessage} />
                    ))}
                  </ul>
                )}
              </section>
            )
          })}
        </div>
      )}

      {createOpen ? (
        <TaskCreateDialog
          room={room}
          onClose={() => setCreateOpen(false)}
          onCreated={() => {
            setCreateOpen(false)
            void load()
          }}
        />
      ) : null}
    </div>
  )
}
