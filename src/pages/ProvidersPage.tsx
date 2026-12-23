import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Activity, Cable, ListPlus, Pencil, Plus, Trash2 } from 'lucide-react'
import {
  type ConnectionTestInput,
  type LlmErrorCode,
  type ModelView,
  type ProviderView,
} from '@shared/providers'
import { Badge, Button, ConfirmDialog, EmptyState, Switch } from '@/components/ui'
import { ModelDiscoveryDialog } from '@/components/providers/ModelDiscoveryDialog'
import { ModelFormDialog } from '@/components/providers/ModelFormDialog'
import { ProviderFormDialog } from '@/components/providers/ProviderFormDialog'
import { formatCtxWindow, formatUsd } from '@/lib/format'
import { IpcCallError, unwrap } from '@/lib/ipc'
import { toast } from '@/stores/toast'

type TestState =
  | { status: 'testing' }
  | { status: 'ok'; latencyMs: number }
  | { status: 'error'; code: LlmErrorCode }

type ProviderDialogState = {
  provider: ProviderView | null
  presetId?: string
} | null

type ModelDialogState = {
  provider: ProviderView
  model: ModelView | null
} | null

type DeleteTarget =
  | { kind: 'provider'; provider: ProviderView }
  | { kind: 'model'; provider: ProviderView; model: ModelView }
  | null

function providerTestKey(id: string): string {
  return `provider:${id}`
}

function modelTestKey(id: string): string {
  return `model:${id}`
}

function TestResult({ state }: { state?: TestState }) {
  const { t } = useTranslation('providers')
  if (!state || state.status === 'testing') return null
  if (state.status === 'ok') {
    return <Badge variant="success">{t('test.ok', { ms: state.latencyMs })}</Badge>
  }
  return (
    <Badge variant="destructive">
      {t('test.failed', { reason: t(`test.error.${state.code}`) })}
    </Badge>
  )
}

function CapabilityBadges({ model }: { model: ModelView }) {
  const { t } = useTranslation('providers')
  return (
    <>
      {model.capabilities.map((cap) => (
        <Badge key={cap} variant="outline">
          {t(`model.capabilities.${cap}`)}
        </Badge>
      ))}
    </>
  )
}

export default function ProvidersPage() {
  const { t } = useTranslation('providers')
  const [providers, setProviders] = useState<ProviderView[] | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [providerDialog, setProviderDialog] = useState<ProviderDialogState>(null)
  const [modelDialog, setModelDialog] = useState<ModelDialogState>(null)
  const [discoveryProvider, setDiscoveryProvider] = useState<ProviderView | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>(null)
  const [tests, setTests] = useState<Record<string, TestState>>({})

  const load = useCallback(async (): Promise<void> => {
    const bridge = window.marl?.providers
    if (!bridge) {
      setProviders([])
      return
    }
    try {
      const list = await unwrap(bridge.list())
      setProviders(list)
      setLoadFailed(false)
    } catch {
      setLoadFailed(true)
    }
  }, [])

  useEffect(() => {
    void load()
    const bridge = window.marl?.providers
    if (!bridge) return
    return bridge.onChanged(() => {
      void load()
    })
  }, [load])

  const describeError = useCallback(
    (error: unknown): string => {
      if (error instanceof IpcCallError) {
        if (error.code === 'CONFLICT') return t('errors.conflict')
        if (error.code === 'NOT_FOUND') return t('errors.notFound')
      }
      return t('errors.failed', {
        message: error instanceof Error ? error.message : String(error),
      })
    },
    [t],
  )

  const runTest = async (key: string, input: ConnectionTestInput): Promise<void> => {
    const bridge = window.marl?.llm
    if (!bridge) return
    setTests((prev) => ({ ...prev, [key]: { status: 'testing' } }))
    try {
      const result = await unwrap(bridge.testConnection(input))
      if (result.ok) {
        setTests((prev) => ({ ...prev, [key]: { status: 'ok', latencyMs: result.latencyMs } }))
      } else {
        setTests((prev) => ({
          ...prev,
          [key]: { status: 'error', code: result.errorCode ?? 'unknown' },
        }))
      }
    } catch {
      setTests((prev) => ({ ...prev, [key]: { status: 'error', code: 'unknown' } }))
    }
  }

  const testProvider = (provider: ProviderView): void => {
    const model = provider.models.find((item) => item.enabled)
    if (!model) return
    void runTest(providerTestKey(provider.id), {
      kind: provider.kind,
      baseUrl: provider.baseUrl,
      modelKey: model.modelKey,
      providerId: provider.id,
    })
  }

  const testModel = (provider: ProviderView, model: ModelView): void => {
    void runTest(modelTestKey(model.id), {
      kind: provider.kind,
      baseUrl: provider.baseUrl,
      modelKey: model.modelKey,
      providerId: provider.id,
    })
  }

  const toggleProvider = async (provider: ProviderView, enabled: boolean): Promise<void> => {
    const bridge = window.marl?.providers
    if (!bridge) return
    try {
      await unwrap(
        bridge.update({
          id: provider.id,
          kind: provider.kind,
          name: provider.name,
          baseUrl: provider.baseUrl,
          enabled,
        }),
      )
    } catch (error) {
      toast({ title: describeError(error), variant: 'error' })
    }
  }

  const toggleModel = async (model: ModelView, enabled: boolean): Promise<void> => {
    const bridge = window.marl?.models
    if (!bridge) return
    try {
      await unwrap(
        bridge.update({
          id: model.id,
          modelKey: model.modelKey,
          displayName: model.displayName,
          ctxWindow: model.ctxWindow,
          priceIn: model.priceIn,
          priceOut: model.priceOut,
          capabilities: model.capabilities,
          enabled,
        }),
      )
    } catch (error) {
      toast({ title: describeError(error), variant: 'error' })
    }
  }

  const confirmDelete = async (): Promise<void> => {
    if (!deleteTarget) return
    const bridge = window.marl
    if (!bridge) return
    try {
      if (deleteTarget.kind === 'provider') {
        await unwrap(bridge.providers.remove(deleteTarget.provider.id))
        toast({ title: t('toast.providerRemoved'), variant: 'success' })
      } else {
        await unwrap(bridge.models.remove(deleteTarget.model.id))
        toast({ title: t('toast.modelRemoved'), variant: 'success' })
      }
      setDeleteTarget(null)
    } catch (error) {
      toast({ title: describeError(error), variant: 'error' })
      throw error
    }
  }

  const deleteTexts = useMemo(() => {
    if (!deleteTarget) return { title: '', description: '' }
    if (deleteTarget.kind === 'provider') {
      return {
        title: t('delete.providerTitle', { name: deleteTarget.provider.name }),
        description: t('delete.providerDescription', {
          count: deleteTarget.provider.models.length,
        }),
      }
    }
    return {
      title: t('delete.modelTitle', { name: deleteTarget.model.displayName }),
      description: t('delete.modelDescription'),
    }
  }, [deleteTarget, t])

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-6 pb-16">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-title-1 font-semibold tracking-tight">{t('title')}</h1>
          <p className="text-callout text-muted-foreground">{t('description')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="prominent" onClick={() => setProviderDialog({ provider: null })}>
            <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
            {t('actions.addProvider')}
          </Button>
        </div>
      </header>

      {loadFailed ? (
        <p className="text-callout text-destructive" role="alert">
          {t('errors.failed', { message: t('errors.notFound') })}
        </p>
      ) : null}

      {providers === null ? (
        <div className="space-y-4" aria-hidden="true">
          <div className="h-44 animate-pulse rounded-2xl bg-muted/60" />
          <div className="h-44 animate-pulse rounded-2xl bg-muted/60" />
        </div>
      ) : providers.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card">
          <EmptyState
            icon={Cable}
            title={t('empty.title')}
            description={t('empty.description')}
            action={
              <Button variant="prominent" onClick={() => setProviderDialog({ provider: null })}>
                <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
                {t('actions.addProvider')}
              </Button>
            }
          />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {providers.map((provider) => {
            const testableModel = provider.models.find((item) => item.enabled)
            const providerTest = tests[providerTestKey(provider.id)]
            return (
              <article
                key={provider.id}
                className="rounded-2xl border border-border bg-card text-card-foreground"
                data-provider-id={provider.id}
              >
                <header className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4 pb-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-title-3 font-semibold">
                        <bdi>{provider.name}</bdi>
                      </h2>
                      <Badge variant="outline">{t(`kind.${provider.kind}`)}</Badge>
                      {provider.enabled ? null : (
                        <Badge variant="secondary">{t('card.disabledBadge')}</Badge>
                      )}
                      <Badge variant={provider.hasKey ? 'success' : 'warning'}>
                        {provider.hasKey
                          ? t('card.keyConfigured', { hint: provider.keyHint ?? '****' })
                          : t('card.keyMissing')}
                      </Badge>
                      <TestResult state={providerTest} />
                    </div>
                    <p className="truncate text-footnote text-muted-foreground">
                      <bdi>{provider.baseUrl}</bdi>
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="glass"
                      size="sm"
                      onClick={() => setDiscoveryProvider(provider)}
                    >
                      <ListPlus size={16} strokeWidth={1.5} aria-hidden="true" />
                      {t('detect.button')}
                    </Button>
                    <Button
                      variant="glass"
                      size="sm"
                      loading={providerTest?.status === 'testing'}
                      disabled={!testableModel}
                      title={testableModel ? undefined : t('test.noModels')}
                      onClick={() => testProvider(provider)}
                    >
                      {providerTest?.status === 'testing' ? (
                        t('test.testing')
                      ) : (
                        <>
                          <Activity size={16} strokeWidth={1.5} aria-hidden="true" />
                          {t('test.button')}
                        </>
                      )}
                    </Button>
                    <Switch
                      checked={provider.enabled}
                      aria-label={t('card.enabled')}
                      onCheckedChange={(checked) => void toggleProvider(provider, checked)}
                    />
                    <Button
                      variant="glass"
                      size="icon"
                      aria-label={t('actions.edit')}
                      onClick={() => setProviderDialog({ provider })}
                    >
                      <Pencil size={16} strokeWidth={1.5} aria-hidden="true" />
                    </Button>
                    <Button
                      variant="glass"
                      size="icon"
                      aria-label={t('actions.delete')}
                      onClick={() => setDeleteTarget({ kind: 'provider', provider })}
                    >
                      <Trash2 size={16} strokeWidth={1.5} aria-hidden="true" />
                    </Button>
                  </div>
                </header>

                <div className="border-t border-border px-5 py-1">
                  {provider.models.length === 0 ? (
                    <div className="flex flex-col items-start gap-2 py-4">
                      <p className="text-body font-medium">{t('empty.modelsTitle')}</p>
                      <p className="text-callout text-muted-foreground">
                        {t('empty.modelsDescription')}
                      </p>
                    </div>
                  ) : (
                    <ul className="flex flex-col">
                      {provider.models.map((model) => {
                        const modelTest = tests[modelTestKey(model.id)]
                        const priceUnset = model.priceIn === 0 && model.priceOut === 0
                        return (
                          <li
                            key={model.id}
                            className="flex flex-col gap-2 border-t border-border py-3 first:border-t-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                            data-model-id={model.id}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-body font-medium">
                                  <bdi>{model.displayName}</bdi>
                                </span>
                                <code className="rounded bg-muted px-1.5 py-0.5 text-footnote text-muted-foreground">
                                  <bdi>{model.modelKey}</bdi>
                                </code>
                                <CapabilityBadges model={model} />
                                {model.enabled ? null : (
                                  <Badge variant="secondary">{t('model.disabledBadge')}</Badge>
                                )}
                                <TestResult state={modelTest} />
                              </div>
                              <p className="mt-1 text-footnote text-muted-foreground">
                                {t('model.ctxWindow', {
                                  value: formatCtxWindow(model.ctxWindow),
                                })}
                                {' · '}
                                {priceUnset
                                  ? t('model.priceUnset')
                                  : t('model.price', {
                                      in: formatUsd(model.priceIn),
                                      out: formatUsd(model.priceOut),
                                    })}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <Button
                                variant="glass"
                                size="icon"
                                loading={modelTest?.status === 'testing'}
                                aria-label={t('test.button')}
                                title={t('test.button')}
                                onClick={() => testModel(provider, model)}
                              >
                                {modelTest?.status === 'testing' ? null : (
                                  <Activity size={16} strokeWidth={1.5} aria-hidden="true" />
                                )}
                              </Button>
                              <Switch
                                checked={model.enabled}
                                aria-label={t('model.enabled')}
                                onCheckedChange={(checked) => void toggleModel(model, checked)}
                              />
                              <Button
                                variant="glass"
                                size="icon"
                                aria-label={t('actions.edit')}
                                onClick={() => setModelDialog({ provider, model })}
                              >
                                <Pencil size={16} strokeWidth={1.5} aria-hidden="true" />
                              </Button>
                              <Button
                                variant="glass"
                                size="icon"
                                aria-label={t('actions.delete')}
                                onClick={() => setDeleteTarget({ kind: 'model', provider, model })}
                              >
                                <Trash2 size={16} strokeWidth={1.5} aria-hidden="true" />
                              </Button>
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                  <div className="border-t border-border py-3">
                    <Button
                      variant="glass"
                      size="sm"
                      onClick={() => setModelDialog({ provider, model: null })}
                    >
                      <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
                      {t('actions.addModel')}
                    </Button>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}

      <ProviderFormDialog
        open={providerDialog !== null}
        onOpenChange={(open) => {
          if (!open) setProviderDialog(null)
        }}
        provider={providerDialog?.provider ?? null}
        initialPresetId={providerDialog?.presetId}
        onSaved={() => void load()}
      />

      <ModelFormDialog
        open={modelDialog !== null}
        onOpenChange={(open) => {
          if (!open) setModelDialog(null)
        }}
        provider={modelDialog?.provider ?? null}
        model={modelDialog?.model ?? null}
        onSaved={() => void load()}
      />

      <ModelDiscoveryDialog
        open={discoveryProvider !== null}
        onOpenChange={(open) => {
          if (!open) setDiscoveryProvider(null)
        }}
        provider={discoveryProvider}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title={deleteTexts.title}
        description={deleteTexts.description}
        confirmLabel={t('delete.confirm')}
        variant="destructive"
        onConfirm={confirmDelete}
      />
    </div>
  )
}
