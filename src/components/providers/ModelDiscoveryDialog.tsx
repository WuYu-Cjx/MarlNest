import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { RefreshCw } from 'lucide-react'
import type { DiscoveredModel, LlmErrorCode, ProviderView } from '@shared/providers'
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui'
import { DiscoveryList } from '@/components/providers/DiscoveryList'
import { describeDiscoveryError } from '@/components/providers/discovery'
import { unwrap } from '@/lib/ipc'
import { toast } from '@/stores/toast'

export interface ModelDiscoveryDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Provider whose stored base URL and key are used for discovery. */
  provider: ProviderView | null
}

type DiscoveryState =
  | { status: 'loading' }
  | { status: 'ok'; models: DiscoveredModel[] }
  | { status: 'error'; code: LlmErrorCode | null }

/**
 * Lists every model the provider's API exposes for the stored key, and adds
 * the ones the user ticks to this provider. Already-registered keys are locked.
 */
export function ModelDiscoveryDialog({ open, onOpenChange, provider }: ModelDiscoveryDialogProps) {
  const { t } = useTranslation('providers')
  const [state, setState] = useState<DiscoveryState>({ status: 'loading' })
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [adding, setAdding] = useState(false)
  const requestSeq = useRef(0)

  const existingKeys = useMemo(
    () => new Set((provider?.models ?? []).map((model) => model.modelKey)),
    [provider],
  )

  const detect = useCallback(async (): Promise<void> => {
    const bridge = window.marl?.llm
    if (!provider || !bridge) return
    const seq = requestSeq.current + 1
    requestSeq.current = seq
    setSelected(new Set())
    setState({ status: 'loading' })
    try {
      const result = await unwrap(
        bridge.listModels({
          kind: provider.kind,
          baseUrl: provider.baseUrl,
          providerId: provider.id,
        }),
      )
      if (requestSeq.current !== seq) return
      if (result.ok) {
        setState({ status: 'ok', models: result.models })
      } else {
        setState({ status: 'error', code: result.errorCode })
      }
    } catch {
      if (requestSeq.current !== seq) return
      setState({ status: 'error', code: null })
    }
  }, [provider])

  useEffect(() => {
    if (!open || !provider) return
    void detect()
    return () => {
      // Invalidate in-flight responses when the dialog closes.
      requestSeq.current += 1
    }
  }, [open, provider, detect])

  const models = useMemo(() => (state.status === 'ok' ? state.models : []), [state])
  const selectableKeys = useMemo(
    () => models.map((model) => model.modelKey).filter((key) => !existingKeys.has(key)),
    [models, existingKeys],
  )

  const toggle = (modelKey: string): void => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(modelKey)) next.delete(modelKey)
      else next.add(modelKey)
      return next
    })
  }

  const selectAll = (): void => {
    setSelected(new Set(selectableKeys))
  }

  const handleAdd = async (): Promise<void> => {
    if (!provider) return
    const bridge = window.marl?.models
    if (!bridge) return
    const chosen = models.filter(
      (model) => selected.has(model.modelKey) && !existingKeys.has(model.modelKey),
    )
    if (chosen.length === 0) {
      toast({ title: t('detect.nothingSelected'), variant: 'warning' })
      return
    }
    setAdding(true)
    let added = 0
    let failed = 0
    for (const model of chosen) {
      try {
        await unwrap(
          bridge.create({
            providerId: provider.id,
            modelKey: model.modelKey,
            displayName: model.displayName,
            ctxWindow: model.ctxWindow,
            priceIn: model.priceIn,
            priceOut: model.priceOut,
            capabilities: model.capabilities,
            enabled: true,
          }),
        )
        added += 1
      } catch {
        failed += 1
      }
    }
    setAdding(false)
    if (added > 0) toast({ title: t('detect.addedToast', { count: added }), variant: 'success' })
    if (failed > 0) {
      toast({
        title: t('detect.partialAddFailed', { count: failed }),
        variant: failed === chosen.length ? 'error' : 'warning',
      })
    }
    if (added > 0) onOpenChange(false)
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!adding) onOpenChange(next)
      }}
    >
      <DialogContent className="max-w-2xl" data-model-discovery-dialog>
        <DialogHeader>
          <DialogTitle>{t('detect.title')}</DialogTitle>
          <DialogDescription>
            {t('detect.description')}
            {provider ? (
              <span className="mt-1 block text-foreground">
                <bdi>{provider.name}</bdi>
                {' · '}
                <bdi className="text-muted-foreground">{provider.baseUrl}</bdi>
              </span>
            ) : null}
          </DialogDescription>
        </DialogHeader>

        {state.status === 'loading' ? (
          <div className="flex flex-col gap-2" aria-hidden="true" data-discovery-loading>
            <div className="h-9 w-full animate-pulse rounded-lg bg-muted/60" />
            <div className="h-48 w-full animate-pulse rounded-xl bg-muted/60" />
            <p className="text-footnote text-muted-foreground">{t('detect.detecting')}</p>
          </div>
        ) : state.status === 'error' ? (
          <div className="flex flex-col items-start gap-3 rounded-xl border border-border bg-muted/30 p-4" role="alert">
            <p className="text-callout text-destructive">
              {t('detect.failed', { reason: describeDiscoveryError(state.code, t) })}
            </p>
            <Button variant="glass" size="sm" onClick={() => void detect()}>
              <RefreshCw size={16} strokeWidth={1.5} aria-hidden="true" />
              {t('detect.retry')}
            </Button>
          </div>
        ) : state.models.length === 0 ? (
          <p className="rounded-xl border border-border bg-muted/30 p-4 text-callout text-muted-foreground">
            {t('detect.empty')}
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-callout text-muted-foreground">
                {t('detect.found', { count: state.models.length })}
              </p>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="glass"
                  size="sm"
                  disabled={selectableKeys.length === 0}
                  onClick={selectAll}
                >
                  {t('detect.selectAll')}
                </Button>
                <Button
                  variant="glass"
                  size="sm"
                  disabled={selected.size === 0}
                  onClick={() => setSelected(new Set())}
                >
                  {t('detect.clear')}
                </Button>
              </div>
            </div>
            <DiscoveryList
              models={state.models}
              selected={selected}
              existingKeys={existingKeys}
              onToggle={toggle}
            />
          </div>
        )}

        <DialogFooter>
          <Button variant="glass" disabled={adding} onClick={() => onOpenChange(false)}>
            {t('actions.cancel')}
          </Button>
          <Button
            variant="prominent"
            loading={adding}
            disabled={state.status !== 'ok' || selected.size === 0}
            onClick={() => void handleAdd()}
          >
            {t('detect.addSelected', { count: selected.size })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
