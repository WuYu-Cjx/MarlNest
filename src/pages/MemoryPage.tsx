import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Brain, Plus, Trash2, X } from 'lucide-react'
import type { MemoryKind } from '@shared/types'
import { MEMORY_CONTENT_MAX, MEMORY_KINDS, type MemoryView } from '@shared/memory'
import type { MemberView } from '@shared/roster'
import { Avatar, Button, ConfirmDialog, EmptyState, Input, Select, Switch } from '@/components/ui'
import { MemoryRow } from '@/components/memory/MemoryRow'
import { unwrap } from '@/lib/ipc'
import { describeMemoryError } from '@/lib/memory'
import { toast } from '@/stores/toast'

/** Memory management page: pick a member, then add / edit / pin / delete their memories. */
export default function MemoryPage() {
  const { t, i18n } = useTranslation('memory')
  const navigate = useNavigate()
  const bridge = window.marl?.memory
  const roster = window.marl?.roster

  const [members, setMembers] = useState<MemberView[]>([])
  const [memberId, setMemberId] = useState('')
  const [memories, setMemories] = useState<MemoryView[] | null>(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [kindFilter, setKindFilter] = useState<MemoryKind | 'all'>('all')
  const [showSuperseded, setShowSuperseded] = useState(true)
  const [addContent, setAddContent] = useState('')
  const [addKind, setAddKind] = useState<MemoryKind>('fact')
  const [addPinned, setAddPinned] = useState(false)
  const [adding, setAdding] = useState(false)
  const [clearOpen, setClearOpen] = useState(false)

  useEffect(() => {
    if (!roster) return
    let active = true
    unwrap(roster.listMembers())
      .then((list) => {
        if (!active) return
        setMembers(list)
        setMemberId((prev) =>
          prev && list.some((member) => member.id === prev) ? prev : (list[0]?.id ?? ''),
        )
      })
      .catch((cause) => setError(describeMemoryError(cause, t)))
    return () => {
      active = false
    }
  }, [roster, t])

  const load = useCallback(async (): Promise<void> => {
    if (!bridge || !memberId) {
      setMemories([])
      return
    }
    try {
      setMemories(await unwrap(bridge.list(memberId)))
    } catch (cause) {
      setError(describeMemoryError(cause, t))
      setMemories((prev) => prev ?? [])
    }
  }, [bridge, memberId, t])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (!bridge || !memberId) return
    return bridge.onChanged((event) => {
      if (event.memberId === memberId) void load()
    })
  }, [bridge, memberId, load])

  const selected = useMemo(
    () => members.find((member) => member.id === memberId) ?? null,
    [members, memberId],
  )

  const kindOptions = MEMORY_KINDS.map((kind) => ({ value: kind, label: t(`kind.${kind}`) }))
  const items = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return (memories ?? []).filter((memory) => {
      if (!showSuperseded && memory.superseded) return false
      if (kindFilter !== 'all' && memory.kind !== kindFilter) return false
      return !needle || memory.content.toLowerCase().includes(needle)
    })
  }, [memories, query, kindFilter, showSuperseded])

  const addMemory = async (): Promise<void> => {
    const content = addContent.trim()
    if (!bridge || !memberId || adding) return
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
      await unwrap(bridge.create(memberId, { content, kind: addKind, pinned: addPinned }))
      toast({ title: t('toasts.added'), variant: 'success' })
      setAddContent('')
      await load()
    } catch (cause) {
      setError(describeMemoryError(cause, t))
    } finally {
      setAdding(false)
    }
  }

  const clearAll = async (): Promise<void> => {
    if (!bridge || !memberId) return
    setError('')
    try {
      await unwrap(bridge.clear(memberId))
      setClearOpen(false)
      toast({ title: t('clear.cleared'), variant: 'success' })
      await load()
    } catch (cause) {
      setError(describeMemoryError(cause, t))
      throw cause
    }
  }

  const jumpToSource = (
    roomId: string,
    messageId: string,
    roomType: 'direct' | 'team' | null,
  ): void => {
    const base = roomType === 'direct' ? '/chat' : '/team'
    navigate(`${base}?room=${encodeURIComponent(roomId)}&message=${encodeURIComponent(messageId)}`)
  }

  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto p-6" data-memory-page>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-title font-semibold text-foreground">
            <Brain size={18} strokeWidth={1.6} className="text-primary" aria-hidden="true" />
            {t('title')}
          </h1>
          <p className="mt-1 text-body text-muted-foreground">{t('page.subtitle')}</p>
          <p className="mt-1 text-caption text-warning">{t('irreversibleHint')}</p>
        </div>
        <span className="rounded-lg bg-muted px-2.5 py-1 text-caption text-muted-foreground">
          {t('count', { count: items.length })}
        </span>
      </header>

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

      {members.length === 0 ? (
        <EmptyState icon={Brain} title={t('page.noMembers')} />
      ) : (
        <>
          <section className="flex flex-col gap-2 rounded-xl border border-border bg-muted/25 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-caption text-muted-foreground">{t('page.memberLabel')}</span>
              <div className="w-52" data-memory-member-select>
                <Select
                  size="sm"
                  value={memberId}
                  onValueChange={(value) => {
                    setMemberId(value)
                    setError('')
                  }}
                  options={members.map((member) => ({
                    value: member.id,
                    label: member.name,
                  }))}
                  aria-label={t('page.memberLabel')}
                />
              </div>
              {selected ? <Avatar name={selected.name} color={selected.color} size="sm" /> : null}
              <span className="ms-auto flex items-center gap-2">
                <Switch
                  id="memory-show-superseded"
                  checked={showSuperseded}
                  onCheckedChange={(checked) => setShowSuperseded(checked === true)}
                />
                <label
                  htmlFor="memory-show-superseded"
                  className="text-caption text-muted-foreground"
                >
                  {t('page.showSuperseded')}
                </label>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('page.searchPlaceholder')}
                aria-label={t('page.searchPlaceholder')}
                className="min-w-48 flex-1"
                data-memory-search
              />
              <div className="w-36" data-memory-kind-filter>
                <Select
                  size="sm"
                  value={kindFilter}
                  onValueChange={(value) => setKindFilter(value as MemoryKind | 'all')}
                  options={[{ value: 'all', label: t('page.allKinds') }, ...kindOptions]}
                  aria-label={t('page.filterKind')}
                />
              </div>
              <Button
                variant="glass"
                size="sm"
                disabled={!memories || memories.length === 0}
                onClick={() => setClearOpen(true)}
                data-memory-clear
              >
                <Trash2 size={13} strokeWidth={1.6} aria-hidden="true" />
                {t('actions.clearAll')}
              </Button>
            </div>
          </section>

          <section className="flex flex-col gap-2 rounded-xl border border-border bg-muted/25 p-3">
            <h2 className="flex items-center gap-1.5 text-footnote font-medium text-foreground">
              <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
              {t('add.title')}
            </h2>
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
              <span className="flex items-center gap-2">
                <Switch
                  id="memory-add-pinned"
                  checked={addPinned}
                  onCheckedChange={(checked) => setAddPinned(checked === true)}
                />
                <label
                  htmlFor="memory-add-pinned"
                  className="whitespace-nowrap text-caption text-muted-foreground"
                >
                  {t('page.addPinned')}
                </label>
              </span>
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

          {memories === null ? (
            <div className="flex flex-col gap-2" aria-hidden="true" data-memory-loading>
              <div className="h-14 w-full animate-pulse rounded-xl bg-muted/60" />
              <div className="h-14 w-full animate-pulse rounded-xl bg-muted/60" />
            </div>
          ) : items.length === 0 ? (
            <div data-memory-empty>
              <EmptyState
                icon={Brain}
                title={memories.length === 0 ? t('empty') : t('page.filteredEmpty')}
              />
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
                  onJumpToSource={jumpToSource}
                />
              ))}
            </ul>
          )}
        </>
      )}

      <ConfirmDialog
        open={clearOpen}
        onOpenChange={setClearOpen}
        title={t('clear.title', { name: selected?.name ?? '' })}
        description={t('clear.description')}
        confirmLabel={t('clear.confirm')}
        variant="destructive"
        onConfirm={clearAll}
      />
    </div>
  )
}
