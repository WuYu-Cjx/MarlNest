import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Cable } from 'lucide-react'
import type { DirectRoomView } from '@shared/chat'
import type { ModelView, ProviderView } from '@shared/providers'
import {
  Avatar,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
} from '@/components/ui'
import { formatCtxWindow, formatUsd } from '@/lib/format'
import { IpcCallError, unwrap } from '@/lib/ipc'
import { cn } from '@/lib/utils'

export interface NewChatDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (room: DirectRoomView) => void
}

interface ModelOption {
  model: ModelView
  provider: ProviderView
}

/** Pick an enabled model and open a new direct room bound to it. */
export function NewChatDialog({ open, onOpenChange, onCreated }: NewChatDialogProps) {
  const { t } = useTranslation('chat')
  const { t: tCommon } = useTranslation('common')
  const navigate = useNavigate()
  const [providers, setProviders] = useState<ProviderView[] | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [errorText, setErrorText] = useState('')

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setErrorText('')
    const bridge = window.marl?.providers
    if (!bridge) {
      setProviders([])
      return
    }
    void unwrap(bridge.list())
      .then((list) => {
        if (cancelled) return
        setProviders(list)
      })
      .catch(() => {
        if (!cancelled) setProviders([])
      })
    return () => {
      cancelled = true
    }
  }, [open])

  const options = useMemo<ModelOption[]>(() => {
    if (!providers) return []
    const list: ModelOption[] = []
    for (const provider of providers) {
      if (!provider.enabled) continue
      for (const model of provider.models) {
        if (model.enabled) list.push({ model, provider })
      }
    }
    return list
  }, [providers])

  useEffect(() => {
    if (!open) {
      setSelectedId(null)
      return
    }
    if (options.length === 0) return
    setSelectedId((current) =>
      current && options.some((option) => option.model.id === current)
        ? current
        : (options[0]?.model.id ?? null),
    )
  }, [open, options])

  const goProviders = (): void => {
    onOpenChange(false)
    navigate('/providers')
  }

  const handleCreate = async (): Promise<void> => {
    if (!selectedId) return
    const bridge = window.marl?.rooms
    if (!bridge) return
    setCreating(true)
    setErrorText('')
    try {
      const room = await unwrap(bridge.createDirect({ modelId: selectedId }))
      onCreated(room)
      onOpenChange(false)
    } catch (error) {
      setErrorText(
        t('newDialog.createFailed') +
          (error instanceof IpcCallError || error instanceof Error ? `: ${error.message}` : ''),
      )
    } finally {
      setCreating(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('newDialog.title')}</DialogTitle>
          <DialogDescription>{t('newDialog.description')}</DialogDescription>
        </DialogHeader>

        {providers === null ? (
          <div className="flex flex-col gap-2" aria-hidden="true">
            <div className="h-14 animate-pulse rounded-xl bg-muted/60" />
            <div className="h-14 animate-pulse rounded-xl bg-muted/60" />
          </div>
        ) : options.length === 0 ? (
          <EmptyState
            icon={Cable}
            title={t('newDialog.emptyTitle')}
            description={t('newDialog.emptyDescription')}
            action={
              <Button variant="prominent" onClick={goProviders}>
                {t('newDialog.goProviders')}
              </Button>
            }
          />
        ) : (
          <div
            className="flex max-h-72 flex-col gap-1 overflow-y-auto pe-1"
            role="listbox"
            aria-label={t('newDialog.title')}
          >
            {options.map(({ model, provider }) => {
              const selected = model.id === selectedId
              return (
                <button
                  key={model.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => setSelectedId(model.id)}
                  data-model-option={model.id}
                  className={cn(
                    'flex items-center gap-2.5 rounded-xl border px-2.5 py-2 text-start outline-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                    selected
                      ? 'border-primary/70 bg-primary/10'
                      : 'border-transparent hover:bg-accent/60',
                  )}
                >
                  <Avatar name={model.displayName} size="md" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-callout font-medium">
                      <bdi>{model.displayName}</bdi>
                    </span>
                    <span className="block truncate text-footnote text-muted-foreground">
                      {provider.name}
                      {' · '}
                      {formatCtxWindow(model.ctxWindow)}
                      {' · '}
                      {formatUsd(model.priceIn)} / {formatUsd(model.priceOut)}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        )}

        {errorText ? (
          <p className="text-footnote text-destructive" role="alert">
            {errorText}
          </p>
        ) : null}

        <DialogFooter>
          <Button variant="glass" onClick={() => onOpenChange(false)} disabled={creating}>
            {tCommon('actions.cancel')}
          </Button>
          <Button
            variant="prominent"
            disabled={!selectedId}
            loading={creating}
            onClick={() => void handleCreate()}
          >
            {t('newDialog.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
