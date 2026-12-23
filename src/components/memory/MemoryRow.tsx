import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Pencil, Pin, PinOff, Trash2 } from 'lucide-react'
import type { MemoryKind } from '@shared/types'
import { MEMORY_CONTENT_MAX, MEMORY_KINDS, type MemoryView } from '@shared/memory'
import { Badge, Button, Input, Select, type BadgeVariant } from '@/components/ui'
import { unwrap } from '@/lib/ipc'
import { describeMemoryError, formatMemoryTime } from '@/lib/memory'
import { toast } from '@/stores/toast'

const KIND_VARIANT: Record<MemoryKind, BadgeVariant> = {
  fact: 'secondary',
  preference: 'default',
  instruction: 'warning',
}

export interface MemoryRowProps {
  memory: MemoryView
  locale: string
  onChanged: () => Promise<void> | void
  onError: (message: string) => void
  onJumpToSource: (roomId: string, messageId: string, roomType: 'direct' | 'team' | null) => void
}

/** One editable memory. Shared by the member dialog and the memory page. */
export function MemoryRow({ memory, locale, onChanged, onError, onJumpToSource }: MemoryRowProps) {
  const { t } = useTranslation('memory')
  const [editing, setEditing] = useState(false)
  const [editContent, setEditContent] = useState(memory.content)
  const [editKind, setEditKind] = useState<MemoryKind>(memory.kind)
  const [saving, setSaving] = useState(false)
  const [busy, setBusy] = useState(false)

  const kindOptions = MEMORY_KINDS.map((kind) => ({ value: kind, label: t(`kind.${kind}`) }))

  const togglePin = async (): Promise<void> => {
    const bridge = window.marl?.memory
    if (!bridge || busy) return
    setBusy(true)
    onError('')
    try {
      await unwrap(bridge.update(memory.id, { pinned: !memory.pinned }))
      toast({
        title: t(memory.pinned ? 'toasts.unpinned' : 'toasts.pinned'),
        variant: 'success',
      })
      await onChanged()
    } catch (caught) {
      onError(describeMemoryError(caught, t))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (): Promise<void> => {
    const bridge = window.marl?.memory
    if (!bridge || busy) return
    setBusy(true)
    onError('')
    try {
      await unwrap(bridge.remove(memory.id))
      toast({ title: t('toasts.removed'), variant: 'success' })
      await onChanged()
    } catch (caught) {
      onError(describeMemoryError(caught, t))
    } finally {
      setBusy(false)
    }
  }

  const saveEdit = async (): Promise<void> => {
    const bridge = window.marl?.memory
    if (!bridge || saving) return
    const content = editContent.trim()
    if (!content) {
      onError(t('add.emptyError'))
      return
    }
    if (Array.from(content).length > MEMORY_CONTENT_MAX) {
      onError(t('add.tooLongError'))
      return
    }
    setSaving(true)
    onError('')
    try {
      await unwrap(bridge.update(memory.id, { content, kind: editKind }))
      toast({ title: t('toasts.updated'), variant: 'success' })
      setEditing(false)
      await onChanged()
    } catch (caught) {
      onError(describeMemoryError(caught, t))
    } finally {
      setSaving(false)
    }
  }

  return (
    <li
      className="flex flex-col gap-1.5 rounded-xl border border-border bg-card px-3 py-2.5"
      data-memory-item
      data-memory-id={memory.id}
      data-memory-kind={memory.kind}
      data-memory-pinned={memory.pinned ? 'true' : undefined}
      data-memory-superseded={memory.superseded ? 'true' : undefined}
    >
      {editing ? (
        <div className="flex flex-col gap-2">
          <Input
            value={editContent}
            onChange={(event) => setEditContent(event.target.value)}
            aria-label={t('add.contentLabel')}
            data-memory-edit-input
          />
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-36" data-memory-edit-kind>
              <Select
                size="sm"
                value={editKind}
                onValueChange={(value) => setEditKind(value as MemoryKind)}
                options={kindOptions}
                aria-label={t('add.kindLabel')}
              />
            </div>
            <Button
              variant="glass"
              size="sm"
              disabled={saving}
              onClick={() => {
                setEditing(false)
                setEditContent(memory.content)
                setEditKind(memory.kind)
                onError('')
              }}
              data-memory-edit-cancel
            >
              {t('item.cancel')}
            </Button>
            <Button
              variant="prominent"
              size="sm"
              loading={saving}
              onClick={() => void saveEdit()}
              data-memory-edit-save
            >
              {t('item.save')}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-start gap-2">
            <p
              className={
                memory.superseded
                  ? 'min-w-0 flex-1 text-footnote break-words text-muted-foreground line-through'
                  : 'min-w-0 flex-1 text-footnote break-words text-foreground'
              }
              data-memory-content
            >
              <bdi>{memory.content}</bdi>
            </p>
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
              <Badge variant={KIND_VARIANT[memory.kind]} data-memory-kind-badge>
                {t(`kind.${memory.kind}`)}
              </Badge>
              {memory.pinned ? (
                <Badge variant="warning" data-memory-pinned-badge>
                  <Pin size={10} strokeWidth={1.75} aria-hidden="true" />
                  {t('item.pinned')}
                </Badge>
              ) : null}
              {memory.superseded ? (
                <Badge variant="outline" data-memory-superseded-badge>
                  {t('item.superseded')}
                </Badge>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted-foreground">
            <span data-memory-use-count>{t('item.usedTimes', { count: memory.useCount })}</span>
            <span>{t('item.updatedAt', { time: formatMemoryTime(memory.updatedAt, locale) })}</span>
            {memory.sourceMessageId ? (
              memory.sourceExists && memory.sourceRoomId ? (
                <button
                  type="button"
                  onClick={() =>
                    onJumpToSource(
                      memory.sourceRoomId!,
                      memory.sourceMessageId!,
                      memory.sourceRoomType,
                    )
                  }
                  className="inline-flex items-center gap-1 text-primary transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  data-memory-source
                >
                  {t('item.source')}
                </button>
              ) : (
                <span data-memory-source-missing>{t('item.sourceMissing')}</span>
              )
            ) : (
              <span data-memory-no-source>{t('item.noSource')}</span>
            )}
            <span className="ms-auto flex items-center gap-0.5">
              <Button
                variant="plain"
                size="icon"
                disabled={busy}
                onClick={() => void togglePin()}
                aria-label={t(memory.pinned ? 'item.unpin' : 'item.pin')}
                title={t(memory.pinned ? 'item.unpin' : 'item.pin')}
                data-memory-pin
              >
                {memory.pinned ? (
                  <PinOff size={14} strokeWidth={1.6} aria-hidden="true" />
                ) : (
                  <Pin size={14} strokeWidth={1.6} aria-hidden="true" />
                )}
              </Button>
              <Button
                variant="plain"
                size="icon"
                disabled={busy}
                onClick={() => {
                  setEditContent(memory.content)
                  setEditKind(memory.kind)
                  setEditing(true)
                }}
                aria-label={t('item.edit')}
                title={t('item.edit')}
                data-memory-edit
              >
                <Pencil size={14} strokeWidth={1.6} aria-hidden="true" />
              </Button>
              <Button
                variant="plain"
                size="icon"
                disabled={busy}
                onClick={() => void remove()}
                aria-label={t('item.delete')}
                title={t('item.delete')}
                data-memory-delete
              >
                <Trash2 size={14} strokeWidth={1.6} aria-hidden="true" />
              </Button>
            </span>
          </div>
        </>
      )}
    </li>
  )
}
