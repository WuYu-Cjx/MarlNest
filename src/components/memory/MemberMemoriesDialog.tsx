import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Brain, Plus, Trash2, X } from 'lucide-react'
import type { MemoryKind } from '@shared/types'
import { MEMORY_CONTENT_MAX, MEMORY_KINDS, type MemoryView } from '@shared/memory'
import type { MemberView } from '@shared/roster'
import {
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Input,
  Select,
} from '@/components/ui'
import { MemoryRow } from './MemoryRow'
import { unwrap } from '@/lib/ipc'
import { describeMemoryError } from '@/lib/memory'
import { toast } from '@/stores/toast'

export interface MemberMemoriesDialogProps {
  member: MemberView
  onClose: () => void
  onJumpToSource: (roomId: string, messageId: string, roomType: 'direct' | 'team' | null) => void
}

function MemberMemoriesBody({ member, onClose, onJumpToSource }: MemberMemoriesDialogProps) {
  const { t, i18n } = useTranslation('memory')
  const [memories, setMemories] = useState<MemoryView[] | null>(null)
  const [error, setError] = useState('')
  const [addContent, setAddContent] = useState('')
  const [addKind, setAddKind] = useState<MemoryKind>('fact')
  const [adding, setAdding] = useState(false)
  const [clearOpen, setClearOpen] = useState(false)

  const load = useCallback(async (): Promise<void> => {
    const bridge = window.marl?.memory
    if (!bridge) {
      setMemories([])
      return
    }
    try {
      setMemories(await unwrap(bridge.list(member.id)))
    } catch (caught) {
      setError(describeMemoryError(caught, t))
      setMemories((prev) => prev ?? [])
    }
  }, [member.id, t])

  useEffect(() => {
    void load()
    const bridge = window.marl?.memory
    if (!bridge) return
    return bridge.onChanged((event) => {
      if (event.memberId === member.id) void load()
    })
  }, [load, member.id])

  const kindOptions = MEMORY_KINDS.map((kind) => ({ value: kind, label: t(`kind.${kind}`) }))
  const items = memories ?? []

  const addMemory = async (): Promise<void> => {
    const bridge = window.marl?.memory
    if (!bridge || adding) return
    const content = addContent.trim()
    if (!content) {
      setError(t('add.emptyError'))
      return
    }
    if (Array.from(content).length > MEMORY_CONTENT_MAX) {
      setError(t('add.tooLongError'))
      return
    }
    setAdding(true)
    setError('')
    try {
      await unwrap(bridge.create(member.id, { content, kind: addKind }))
      toast({ title: t('toasts.added'), variant: 'success' })
      setAddContent('')
      await load()
    } catch (caught) {
      setError(describeMemoryError(caught, t))
    } finally {
      setAdding(false)
    }
  }

  const clearAll = async (): Promise<void> => {
    const bridge = window.marl?.memory
    if (!bridge) return
    setError('')
    try {
      await unwrap(bridge.clear(member.id))
      setClearOpen(false)
      toast({ title: t('clear.cleared'), variant: 'success' })
      await load()
    } catch (caught) {
      setError(describeMemoryError(caught, t))
      throw caught
    }
  }

  return (
    <>
      <Dialog
        open
        onOpenChange={(next) => {
          if (!next && clearOpen) return
          if (!next) onClose()
        }}
      >
        <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto" data-memories-dialog>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Brain size={16} strokeWidth={1.75} className="text-primary" aria-hidden="true" />
              {t('dialogTitle', { name: member.name })}
            </DialogTitle>
            <DialogDescription>{t('description')}</DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-3">
            <p className="rounded-xl bg-warning/10 px-3 py-2 text-caption text-warning">
              {t('irreversibleHint')}
            </p>

            <section className="flex flex-col gap-2 rounded-xl border border-border bg-muted/25 p-3">
              <h3 className="flex items-center gap-1.5 text-footnote font-medium text-foreground">
                <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
                {t('add.title')}
              </h3>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Input
                  value={addContent}
                  onChange={(event) => setAddContent(event.target.value)}
                  placeholder={t('add.contentPlaceholder')}
                  aria-label={t('add.contentLabel')}
                  className="min-w-0 flex-1"
                  data-memory-add-input
                />
                <div className="w-32 shrink-0" data-memory-add-kind>
                  <Select
                    value={addKind}
                    onValueChange={(value) => setAddKind(value as MemoryKind)}
                    options={kindOptions}
                    aria-label={t('add.kindLabel')}
                  />
                </div>
                <Button
                  variant="prominent"
                  size="sm"
                  loading={adding}
                  onClick={() => void addMemory()}
                  data-memory-add-submit
                >
                  <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
                  {adding ? t('add.submitting') : t('add.submit')}
                </Button>
              </div>
            </section>

            {error ? (
              <p
                className="flex items-center gap-1.5 rounded-xl bg-destructive/10 px-3 py-2 text-footnote text-destructive"
                role="alert"
                data-memory-error
              >
                <X size={13} strokeWidth={1.75} aria-hidden="true" />
                {error}
              </p>
            ) : null}

            <div className="flex items-center justify-between gap-2">
              <span className="text-caption text-muted-foreground">
                {t('count', { count: items.length })}
              </span>
              <Button
                variant="glass"
                size="sm"
                disabled={items.length === 0}
                onClick={() => setClearOpen(true)}
                data-memory-clear
              >
                <Trash2 size={13} strokeWidth={1.6} aria-hidden="true" />
                {t('actions.clearAll')}
              </Button>
            </div>

            {memories === null ? (
              <div className="flex flex-col gap-2" aria-hidden="true" data-memory-loading>
                <div className="h-14 w-full animate-pulse rounded-xl bg-muted/60" />
                <div className="h-14 w-full animate-pulse rounded-xl bg-muted/60" />
              </div>
            ) : items.length === 0 ? (
              <div data-memory-empty>
                <EmptyState icon={Brain} title={t('empty')} />
              </div>
            ) : (
              <ul className="flex flex-col gap-2" data-memory-list>
                {items.map((memory) => (
                  <MemoryRow
                    key={memory.id}
                    memory={memory}
                    locale={i18n.language}
                    onChanged={load}
                    onError={setError}
                    onJumpToSource={onJumpToSource}
                  />
                ))}
              </ul>
            )}
          </div>

          <DialogFooter>
            <Button variant="glass" onClick={onClose}>
              {t('actions.close')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={clearOpen}
        onOpenChange={setClearOpen}
        title={t('clear.title', { name: member.name })}
        description={t('clear.description')}
        confirmLabel={t('clear.confirm')}
        variant="destructive"
        onConfirm={clearAll}
      />
    </>
  )
}

export function MemberMemoriesDialog({
  member,
  onClose,
  onJumpToSource,
}: MemberMemoriesDialogProps) {
  return <MemberMemoriesBody member={member} onClose={onClose} onJumpToSource={onJumpToSource} />
}
