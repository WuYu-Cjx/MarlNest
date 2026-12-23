import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, Clock, Pencil, Play, Plus, Search, Trash2 } from 'lucide-react'
import type { ScheduleKind } from '@shared/types'
import type { ProactiveTaskView } from '@shared/proactive'
import type { MemberView } from '@shared/roster'
import type { DirectRoomView } from '@shared/chat'
import type { TeamRoomView } from '@shared/team'
import {
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Select,
  Switch,
  Textarea,
} from '@/components/ui'
import { unwrap } from '@/lib/ipc'
import { toast } from '@/stores/toast'

const KINDS: ScheduleKind[] = ['once', 'daily', 'weekly', 'monthly', 'interval']

interface FormState {
  title: string
  ownerMemberId: string
  roomId: string
  scheduleKind: ScheduleKind
  scheduleExpr: string
  prompt: string
  enabled: boolean
}

function emptyForm(members: MemberView[], rooms: RoomOption[]): FormState {
  return {
    title: '',
    ownerMemberId: members[0]?.id ?? '',
    roomId: rooms[0]?.id ?? '',
    scheduleKind: 'daily',
    scheduleExpr: '09:00',
    prompt: '',
    enabled: true,
  }
}

interface RoomOption {
  id: string
  name: string
}

function formatTime(iso: string | null, fallback: string): string {
  if (!iso) return fallback
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return fallback
  return date.toLocaleString()
}

/** S60–S63: proactive task list, editor, token confirmation and missed replay. */
export default function TasksPage() {
  const { t } = useTranslation('tasks')
  const bridge = window.marl?.proactive
  const [tasks, setTasks] = useState<ProactiveTaskView[]>([])
  const [members, setMembers] = useState<MemberView[]>([])
  const [rooms, setRooms] = useState<RoomOption[]>([])
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'enabled' | 'disabled'>('all')
  const [loading, setLoading] = useState(true)

  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<FormState>(emptyForm([], []))
  const [costOpen, setCostOpen] = useState(false)
  const [removeTarget, setRemoveTarget] = useState<ProactiveTaskView | null>(null)
  const [missed, setMissed] = useState<ProactiveTaskView[]>([])
  const [missedSelected, setMissedSelected] = useState<Set<string>>(new Set())
  const [limitCount, setLimitCount] = useState(0)

  const refresh = useCallback(async () => {
    if (!bridge) return
    const list = await unwrap(bridge.list())
    setTasks(list)
  }, [bridge])

  useEffect(() => {
    if (!bridge) return
    let cancelled = false
    void (async () => {
      try {
        const [taskList, memberList, directRooms, teamRooms] = await Promise.all([
          unwrap(bridge.list()),
          unwrap(window.marl!.roster.listMembers()),
          unwrap(window.marl!.rooms.listDirect()),
          unwrap(window.marl!.team.listRooms()),
        ])
        if (cancelled) return
        setTasks(taskList)
        setMembers(memberList)
        const roomOptions: RoomOption[] = [
          ...directRooms.map((room: DirectRoomView) => ({ id: room.id, name: room.name })),
          ...teamRooms.map((room: TeamRoomView) => ({ id: room.id, name: room.name })),
        ]
        setRooms(roomOptions)
        setForm((prev) => ({
          ...prev,
          ownerMemberId: prev.ownerMemberId || memberList[0]?.id || '',
          roomId: prev.roomId || roomOptions[0]?.id || '',
        }))
      } catch {
        toast({ title: t('loadFailed'), variant: 'error' })
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    const offChanged = bridge.onChanged(() => void refresh())
    const offMissed = bridge.onMissed((event) => {
      setMissed(event.tasks)
      setMissedSelected(new Set(event.tasks.map((task) => task.id)))
    })
    const offLimit = bridge.onLimitSkipped(() => setLimitCount((n) => n + 1))
    return () => {
      cancelled = true
      offChanged()
      offMissed()
      offLimit()
    }
  }, [bridge, refresh, t])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return tasks.filter((task) => {
      if (filter === 'enabled' && task.enabled !== 1) return false
      if (filter === 'disabled' && task.enabled === 0) return false
      if (!needle) return true
      return (
        task.title.toLowerCase().includes(needle) ||
        task.prompt.toLowerCase().includes(needle) ||
        task.ownerName.toLowerCase().includes(needle)
      )
    })
  }, [tasks, query, filter])

  const memberOptions = useMemo(
    () => members.map((member) => ({ value: member.id, label: member.name })),
    [members],
  )
  const roomOptions = useMemo(
    () => rooms.map((room) => ({ value: room.id, label: room.name })),
    [rooms],
  )
  const kindOptions = useMemo(
    () => KINDS.map((kind) => ({ value: kind, label: t(`kinds.${kind}`) })),
    [t],
  )

  function openCreate() {
    setEditingId(null)
    setForm(emptyForm(members, rooms))
    setFormOpen(true)
  }

  function openEdit(task: ProactiveTaskView) {
    setEditingId(task.id)
    setForm({
      title: task.title,
      ownerMemberId: task.ownerMemberId,
      roomId: task.roomId,
      scheduleKind: task.scheduleKind,
      scheduleExpr: task.scheduleExpr,
      prompt: task.prompt,
      enabled: task.enabled === 1,
    })
    setFormOpen(true)
  }

  function submitForm() {
    if (!form.title.trim() || !form.ownerMemberId || !form.roomId) return
    setCostOpen(true)
  }

  async function confirmSave() {
    if (!bridge) return
    try {
      const input = {
        title: form.title,
        ownerMemberId: form.ownerMemberId,
        roomId: form.roomId,
        scheduleKind: form.scheduleKind,
        scheduleExpr: form.scheduleExpr,
        prompt: form.prompt,
        enabled: form.enabled,
      }
      if (editingId) await unwrap(bridge.update(editingId, input))
      else await unwrap(bridge.create(input))
      setCostOpen(false)
      setFormOpen(false)
      toast({ title: t('saved'), variant: 'success' })
      await refresh()
    } catch {
      toast({ title: t('saveFailed'), variant: 'error' })
    }
  }

  async function toggleEnabled(task: ProactiveTaskView) {
    if (!bridge) return
    try {
      const next = await unwrap(bridge.setEnabled(task.id, task.enabled !== 1))
      setTasks((prev) => prev.map((item) => (item.id === next.id ? next : item)))
      toast({ title: t(next.enabled === 1 ? 'enabledOn' : 'enabledOff'), variant: 'success' })
    } catch {
      toast({ title: t('saveFailed'), variant: 'error' })
    }
  }

  async function runNow(task: ProactiveTaskView) {
    if (!bridge) return
    try {
      await unwrap(bridge.runNow(task.id))
      toast({ title: t('runQueued'), variant: 'success' })
    } catch {
      toast({ title: t('saveFailed'), variant: 'error' })
    }
  }

  async function confirmRemove() {
    if (!bridge || !removeTarget) return
    try {
      await unwrap(bridge.remove(removeTarget.id))
      setTasks((prev) => prev.filter((item) => item.id !== removeTarget.id))
      toast({ title: t('removed'), variant: 'success' })
    } catch {
      toast({ title: t('saveFailed'), variant: 'error' })
    } finally {
      setRemoveTarget(null)
    }
  }

  async function replayMissed() {
    if (!bridge) return
    const replay = missed.filter((task) => missedSelected.has(task.id)).map((task) => task.id)
    const skip = missed.filter((task) => !missedSelected.has(task.id)).map((task) => task.id)
    try {
      await unwrap(bridge.ackMissed(skip))
      for (const id of replay) await unwrap(bridge.runNow(id))
      setMissed([])
      await refresh()
    } catch {
      toast({ title: t('saveFailed'), variant: 'error' })
    }
  }

  async function skipAllMissed() {
    if (!bridge) return
    try {
      await unwrap(bridge.ackMissed(missed.map((task) => task.id)))
      setMissed([])
      await refresh()
    } catch {
      toast({ title: t('saveFailed'), variant: 'error' })
    }
  }

  const estimatedTokens = useMemo(() => {
    // Rough bytes/4 estimate matching the main-process estimator closely enough
    // for a pre-save confirmation number.
    const room = rooms.find((item) => item.id === form.roomId)
    const text = form.prompt + form.title + (room?.name ?? '') + 'system prompt and recent context'
    return Math.max(512, Math.ceil(text.length / 4) + 512)
  }, [form.prompt, form.title, form.roomId, rooms])

  return (
    <div className="flex flex-col gap-4 p-6" data-tasks-page>
      <div>
        <h1 className="text-title font-semibold text-foreground">{t('title')}</h1>
        <p className="mt-1 text-callout text-muted-foreground">{t('subtitle')}</p>
      </div>

      <div
        className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 p-3 text-callout text-foreground"
        data-tasks-warning
      >
        <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
        <span>{t('warning')}</span>
      </div>

      {limitCount > 0 ? (
        <div className="flex items-center justify-between rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-callout">
          <span>{t('limitSkippedTitle', { count: limitCount })}</span>
          <Button variant="plain" size="sm" onClick={() => setLimitCount(0)}>
            {t('cancel')}
          </Button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={openCreate} data-task-new>
          <Plus size={16} aria-hidden="true" />
          {t('newTask')}
        </Button>
        <div className="relative ml-auto">
          <Search
            size={15}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('searchPlaceholder')}
            className="w-56 pl-8"
            aria-label={t('searchPlaceholder')}
          />
        </div>
        <Select
          value={filter}
          onValueChange={(value) => setFilter(value as typeof filter)}
          options={[
            { value: 'all', label: t('filterAll') },
            { value: 'enabled', label: t('filterEnabled') },
            { value: 'disabled', label: t('filterDisabled') },
          ]}
          size="sm"
        />
      </div>

      <div className="flex flex-col gap-2">
        {loading ? null : filtered.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-8 text-center text-callout text-muted-foreground">
            {query ? t('noMatch') : t('empty')}
          </p>
        ) : (
          filtered.map((task) => (
            <article
              key={task.id}
              className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4"
              data-task-card={task.id}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-headline font-semibold text-foreground">
                    {task.title}
                  </h2>
                  <p className="mt-1 line-clamp-2 text-caption text-muted-foreground">
                    {task.prompt}
                  </p>
                </div>
                <Switch
                  checked={task.enabled === 1}
                  onCheckedChange={() => void toggleEnabled(task)}
                  aria-label={t('fields.enabled')}
                  data-task-enabled
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-caption">
                <Badge variant="secondary">{t(`kinds.${task.scheduleKind}`)}</Badge>
                <Badge variant="outline">{task.scheduleExpr}</Badge>
                <Badge variant={task.enabled === 1 ? 'success' : 'secondary'}>
                  {task.enabled === 1 ? t('filterEnabled') : t('filterDisabled')}
                </Badge>
                {task.lastStatus ? (
                  <Badge variant={task.lastStatus === 'done' ? 'success' : 'warning'}>
                    {t(`status.${task.lastStatus}`, { defaultValue: task.lastStatus })}
                  </Badge>
                ) : null}
                {task.createdBy === 'ai' ? (
                  <Badge variant="outline">{t('createdBy.ai')}</Badge>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted-foreground">
                <span>
                  {t('fields.owner')}: {task.ownerName}
                </span>
                <span>
                  {t('fields.room')}: {task.roomName}
                </span>
                <span className="flex items-center gap-1">
                  <Clock size={12} aria-hidden="true" />
                  {t('nextRun')}: {formatTime(task.nextRunAt, t('never'))}
                </span>
                <span>
                  {t('lastCost')}: ${task.lastCostUsd.toFixed(6)}
                </span>
                {task.deferrals > 0 ? (
                  <span>{t('deferrals', { count: task.deferrals })}</span>
                ) : null}
              </div>
              <div className="flex gap-2">
                <Button variant="glass" size="sm" onClick={() => void runNow(task)} data-task-run>
                  <Play size={14} aria-hidden="true" />
                  {t('runNow')}
                </Button>
                <Button variant="glass" size="sm" onClick={() => openEdit(task)} data-task-edit>
                  <Pencil size={14} aria-hidden="true" />
                  {t('edit')}
                </Button>
                <Button
                  variant="plain"
                  size="sm"
                  onClick={() => setRemoveTarget(task)}
                  data-task-remove
                >
                  <Trash2 size={14} aria-hidden="true" />
                  {t('remove')}
                </Button>
              </div>
            </article>
          ))
        )}
      </div>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingId ? t('editTask') : t('newTask')}</DialogTitle>
            <DialogDescription>{t('warning')}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-caption">
              {t('fields.title')}
              <Input
                value={form.title}
                onChange={(event) => setForm({ ...form, title: event.target.value })}
                placeholder={t('fields.titlePlaceholder')}
                data-task-form-title
              />
            </label>
            <label className="flex flex-col gap-1 text-caption">
              {t('fields.owner')}
              <Select
                value={form.ownerMemberId}
                onValueChange={(value) => setForm({ ...form, ownerMemberId: value })}
                options={memberOptions}
                placeholder={t('fields.owner')}
              />
            </label>
            <label className="flex flex-col gap-1 text-caption">
              {t('fields.room')}
              <Select
                value={form.roomId}
                onValueChange={(value) => setForm({ ...form, roomId: value })}
                options={roomOptions}
                placeholder={t('fields.room')}
              />
            </label>
            <label className="flex flex-col gap-1 text-caption">
              {t('fields.scheduleKind')}
              <Select
                value={form.scheduleKind}
                onValueChange={(value) =>
                  setForm({
                    ...form,
                    scheduleKind: value as ScheduleKind,
                    scheduleExpr: value === 'daily' ? '09:00' : value === 'interval' ? '120' : '',
                  })
                }
                options={kindOptions}
              />
            </label>
            <label className="flex flex-col gap-1 text-caption">
              {t('fields.scheduleExpr')}
              <Input
                value={form.scheduleExpr}
                onChange={(event) => setForm({ ...form, scheduleExpr: event.target.value })}
                placeholder={t(`exprHints.${form.scheduleKind}`)}
                data-task-form-expr
              />
              <span className="text-muted-foreground">{t(`exprHints.${form.scheduleKind}`)}</span>
            </label>
            <label className="flex flex-col gap-1 text-caption">
              {t('fields.prompt')}
              <Textarea
                value={form.prompt}
                onChange={(event) => setForm({ ...form, prompt: event.target.value })}
                placeholder={t('fields.promptPlaceholder')}
                rows={4}
                data-task-form-prompt
              />
            </label>
            <div className="flex items-center gap-2">
              <Checkbox
                id="task-enabled"
                checked={form.enabled}
                onCheckedChange={(checked) => setForm({ ...form, enabled: checked === true })}
              />
              <label htmlFor="task-enabled" className="text-caption">
                {t('fields.enabled')}
              </label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="plain" onClick={() => setFormOpen(false)}>
              {t('cancel')}
            </Button>
            <Button onClick={submitForm} data-task-form-submit>
              {t('save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={costOpen}
        onOpenChange={setCostOpen}
        title={t('costTitle')}
        description={t('costDesc', { tokens: estimatedTokens })}
        confirmLabel={t('confirmSave')}
        cancelLabel={t('cancel')}
        onConfirm={confirmSave}
      />

      <ConfirmDialog
        open={Boolean(removeTarget)}
        onOpenChange={(open) => !open && setRemoveTarget(null)}
        title={t('removeTitle', { title: removeTarget?.title ?? '' })}
        description={t('removeDesc')}
        confirmLabel={t('remove')}
        variant="destructive"
        onConfirm={confirmRemove}
      />

      <Dialog open={missed.length > 0} onOpenChange={(open) => !open && void skipAllMissed()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('missedTitle', { count: missed.length })}</DialogTitle>
            <DialogDescription>{t('missedDesc')}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            {missed.map((task) => (
              <label key={task.id} className="flex items-center gap-2 text-caption">
                <Checkbox
                  checked={missedSelected.has(task.id)}
                  onCheckedChange={(checked) =>
                    setMissedSelected((prev) => {
                      const next = new Set(prev)
                      if (checked === true) next.add(task.id)
                      else next.delete(task.id)
                      return next
                    })
                  }
                />
                <span>{task.title}</span>
              </label>
            ))}
          </div>
          <DialogFooter>
            <Button variant="plain" onClick={() => void skipAllMissed()}>
              {t('skipAll')}
            </Button>
            <Button onClick={() => void replayMissed()} data-task-replay>
              {t('replaySelected')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
