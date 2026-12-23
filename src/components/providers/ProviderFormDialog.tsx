import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Eye, EyeOff, ListPlus } from 'lucide-react'
import {
  DEFAULT_BASE_URLS,
  OPENROUTER_PRESET_ID,
  PROVIDER_KINDS,
  PROVIDER_PRESETS,
  isProviderKind,
  isValidHttpUrl,
  normalizeBaseUrl,
  providerKindRequiresKey,
  type DiscoveredModel,
  type LlmErrorCode,
  type ProviderKind,
  type ProviderView,
} from '@shared/providers'
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Select,
  Switch,
} from '@/components/ui'
import { DiscoveryList } from '@/components/providers/DiscoveryList'
import { describeDiscoveryError } from '@/components/providers/discovery'
import { IpcCallError, unwrap } from '@/lib/ipc'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast'

export interface ProviderFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Present when editing an existing provider. */
  provider?: ProviderView | null
  /** Preset selected when creating from a quick action. */
  initialPresetId?: string
  onSaved: () => void
}

function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
}: {
  label: string
  htmlFor?: string
  hint?: ReactNode
  error?: string
  children: ReactNode
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-body font-medium text-foreground">
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-footnote text-destructive" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-footnote leading-relaxed text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  )
}

export function ProviderFormDialog({
  open,
  onOpenChange,
  provider = null,
  initialPresetId,
  onSaved,
}: ProviderFormDialogProps) {
  const { t } = useTranslation('providers')
  const idPrefix = useId()
  const editing = Boolean(provider)

  const [presetId, setPresetId] = useState('custom')
  const [kind, setKind] = useState<ProviderKind>('openai_compat')
  const [name, setName] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [enabled, setEnabled] = useState(true)
  const [clearKey, setClearKey] = useState(false)
  const [includeDefaultModel, setIncludeDefaultModel] = useState(false)
  const [nameError, setNameError] = useState<string | undefined>(undefined)
  const [baseUrlError, setBaseUrlError] = useState<string | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [detecting, setDetecting] = useState(false)
  const [detected, setDetected] = useState<DiscoveredModel[] | null>(null)
  const [detectError, setDetectError] = useState<LlmErrorCode | null>(null)
  const [selectedModels, setSelectedModels] = useState<Set<string>>(new Set())

  const preset = useMemo(
    () => PROVIDER_PRESETS.find((item) => item.id === presetId) ?? null,
    [presetId],
  )

  const applyPreset = (nextId: string): void => {
    const next = PROVIDER_PRESETS.find((item) => item.id === nextId)
    setPresetId(nextId)
    if (!next) return
    setKind(next.kind)
    setName(next.name)
    setBaseUrl(next.baseUrl)
    setIncludeDefaultModel(Boolean(next.defaultModel) && next.id === OPENROUTER_PRESET_ID)
    setNameError(undefined)
    setBaseUrlError(undefined)
    setDetected(null)
    setDetectError(null)
    setSelectedModels(new Set())
  }

  useEffect(() => {
    if (!open) return
    setNameError(undefined)
    setBaseUrlError(undefined)
    setApiKey('')
    setShowKey(false)
    setClearKey(false)
    setDetected(null)
    setDetectError(null)
    setSelectedModels(new Set())
    setDetecting(false)
    if (provider) {
      setPresetId('custom')
      setKind(provider.kind)
      setName(provider.name)
      setBaseUrl(provider.baseUrl)
      setEnabled(provider.enabled)
      setIncludeDefaultModel(false)
      return
    }
    setEnabled(true)
    applyPreset(initialPresetId ?? 'custom')
  }, [open, provider, initialPresetId])

  const kindOptions = useMemo(
    () => PROVIDER_KINDS.map((item) => ({ value: item, label: t(`kind.${item}`) })),
    [t],
  )

  const keyPlaceholder = editing
    ? t('providerDialog.apiKeyPlaceholderEdit')
    : kind === 'ollama'
      ? t('providerDialog.apiKeyPlaceholderOptional')
      : t('providerDialog.apiKeyPlaceholderCreate')

  const describeError = (error: unknown): string => {
    if (error instanceof IpcCallError && error.code === 'UNSUPPORTED') {
      return t('errors.failed', { message: 'secure storage unavailable' })
    }
    return t('errors.failed', { message: error instanceof Error ? error.message : String(error) })
  }

  const handleDetect = async (): Promise<void> => {
    const baseTrim = baseUrl.trim()
    if (baseTrim && !isValidHttpUrl(baseTrim)) {
      setBaseUrlError(t('providerDialog.baseUrlInvalid'))
      return
    }
    if (!normalizeBaseUrl(baseTrim, kind)) {
      setBaseUrlError(t('providerDialog.baseUrlRequired'))
      return
    }
    const key = apiKey.trim()
    if (providerKindRequiresKey(kind) && !key && !(provider && provider.hasKey)) {
      setDetected(null)
      setDetectError('missing_key')
      setSelectedModels(new Set())
      return
    }
    const bridge = window.marl?.llm
    if (!bridge) return
    setDetecting(true)
    setDetectError(null)
    setDetected(null)
    setSelectedModels(new Set())
    try {
      const result = await unwrap(
        bridge.listModels({
          kind,
          baseUrl: baseTrim,
          apiKey: key || undefined,
          providerId: provider?.id,
        }),
      )
      if (result.ok) {
        setDetected(result.models)
      } else {
        setDetectError(result.errorCode)
      }
    } catch {
      setDetectError('unknown')
    } finally {
      setDetecting(false)
    }
  }

  const toggleDetected = (modelKey: string): void => {
    setSelectedModels((prev) => {
      const next = new Set(prev)
      if (next.has(modelKey)) next.delete(modelKey)
      else next.add(modelKey)
      return next
    })
  }

  const selectedList = useMemo(
    () => (detected ?? []).filter((item) => selectedModels.has(item.modelKey)),
    [detected, selectedModels],
  )

  const handleSave = async (): Promise<void> => {
    const nameTrim = name.trim()
    const baseTrim = baseUrl.trim()
    let invalid = false
    if (!nameTrim) {
      setNameError(t('providerDialog.nameRequired'))
      invalid = true
    }
    if (baseTrim && !isValidHttpUrl(baseTrim)) {
      setBaseUrlError(t('providerDialog.baseUrlInvalid'))
      invalid = true
    } else if (!normalizeBaseUrl(baseTrim, kind)) {
      setBaseUrlError(t('providerDialog.baseUrlRequired'))
      invalid = true
    }
    if (invalid) return

    const bridge = window.marl
    if (!bridge) return
    setBusy(true)
    try {
      const key = apiKey.trim()
      if (provider) {
        await unwrap(
          bridge.providers.update({
            id: provider.id,
            kind,
            name: nameTrim,
            baseUrl: baseTrim,
            apiKey: key || undefined,
            clearKey: clearKey && !key ? true : undefined,
            enabled,
          }),
        )
        toast({ title: t('toast.providerUpdated'), variant: 'success' })
      } else {
        const created = await unwrap(
          bridge.providers.create({
            kind,
            name: nameTrim,
            baseUrl: baseTrim,
            apiKey: key || undefined,
            enabled,
          }),
        )
        if (selectedList.length > 0) {
          let failed = 0
          for (const picked of selectedList) {
            try {
              await unwrap(
                bridge.models.create({
                  providerId: created.id,
                  modelKey: picked.modelKey,
                  displayName: picked.displayName,
                  ctxWindow: picked.ctxWindow,
                  priceIn: picked.priceIn,
                  priceOut: picked.priceOut,
                  capabilities: picked.capabilities,
                  enabled: true,
                }),
              )
            } catch {
              failed += 1
            }
          }
          if (failed > 0) {
            toast({
              title: t('detect.partialAddFailed', { count: failed }),
              variant: 'warning',
            })
          }
        } else if (includeDefaultModel && preset?.defaultModel) {
          try {
            await unwrap(
              bridge.models.create({
                providerId: created.id,
                modelKey: preset.defaultModel.modelKey,
                displayName: preset.defaultModel.displayName,
                ctxWindow: preset.defaultModel.ctxWindow,
                priceIn: preset.defaultModel.priceIn,
                priceOut: preset.defaultModel.priceOut,
                capabilities: preset.defaultModel.capabilities,
                enabled: true,
              }),
            )
          } catch {
            toast({ title: t('providerDialog.defaultModelFailed'), variant: 'warning' })
          }
        }
        toast({ title: t('toast.providerCreated'), variant: 'success' })
      }
      onOpenChange(false)
      onSaved()
    } catch (error) {
      toast({
        title: t('providerDialog.saveFailed'),
        description: describeError(error),
        variant: 'error',
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next)
      }}
    >
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {editing ? t('providerDialog.editTitle') : t('providerDialog.createTitle')}
          </DialogTitle>
          <DialogDescription>
            {editing ? t('providerDialog.editDescription') : t('providerDialog.createDescription')}
          </DialogDescription>
        </DialogHeader>

        {!editing ? (
          <div className="space-y-2">
            <div className="text-callout font-medium text-muted-foreground">
              {t('providerDialog.presetLabel')}
            </div>
            <div
              role="radiogroup"
              aria-label={t('providerDialog.presetLabel')}
              className="grid grid-cols-2 gap-1.5 sm:grid-cols-3"
            >
              {PROVIDER_PRESETS.map((item) => {
                const selected = item.id === presetId
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => applyPreset(item.id)}
                    className={cn(
                      'flex h-control-md items-center justify-between gap-1.5 rounded-lg border px-2.5 text-callout transition-colors duration-150 outline-none',
                      'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                      selected
                        ? 'border-primary bg-primary/12 font-medium text-foreground'
                        : 'border-border bg-control-fill text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <span className="truncate">
                      {item.id === 'custom' ? t('providerDialog.presetCustom') : item.name}
                    </span>
                    {item.id === OPENROUTER_PRESET_ID ? (
                      <Badge variant="default" className="shrink-0">
                        {t('providerDialog.presetOneClick')}
                      </Badge>
                    ) : null}
                  </button>
                )
              })}
            </div>
          </div>
        ) : null}

        <div className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('providerDialog.name')} htmlFor={`${idPrefix}-name`} error={nameError}>
              <Input
                id={`${idPrefix}-name`}
                value={name}
                onChange={(event) => {
                  setName(event.target.value)
                  if (nameError) setNameError(undefined)
                }}
                placeholder={t('providerDialog.namePlaceholder')}
                invalid={Boolean(nameError)}
                maxLength={80}
                autoComplete="off"
              />
            </Field>
            <Field label={t('providerDialog.kind')} htmlFor={`${idPrefix}-kind`}>
              <Select
                id={`${idPrefix}-kind`}
                value={kind}
                options={kindOptions}
                aria-label={t('providerDialog.kind')}
                onValueChange={(next) => {
                  if (!isProviderKind(next)) return
                  setKind(next)
                  if (!baseUrl.trim()) setBaseUrl(DEFAULT_BASE_URLS[next] ?? '')
                }}
              />
            </Field>
          </div>

          <Field
            label={t('providerDialog.baseUrl')}
            htmlFor={`${idPrefix}-base-url`}
            hint={t('providerDialog.baseUrlHint')}
            error={baseUrlError}
          >
            <Input
              id={`${idPrefix}-base-url`}
              value={baseUrl}
              onChange={(event) => {
                setBaseUrl(event.target.value)
                if (baseUrlError) setBaseUrlError(undefined)
              }}
              placeholder={t('providerDialog.baseUrlPlaceholder')}
              invalid={Boolean(baseUrlError)}
              spellCheck={false}
              autoComplete="off"
              dir="ltr"
            />
          </Field>

          <Field
            label={t('providerDialog.apiKey')}
            htmlFor={`${idPrefix}-api-key`}
            hint={
              <>
                {t('providerDialog.apiKeyHint')}
                {provider?.hasKey ? (
                  <span className="ms-1 text-foreground">
                    {t('providerDialog.apiKeySaved', { hint: provider.keyHint ?? '****' })}
                  </span>
                ) : null}
              </>
            }
          >
            <div className="relative">
              <Input
                id={`${idPrefix}-api-key`}
                type={showKey ? 'text' : 'password'}
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                placeholder={keyPlaceholder}
                autoComplete="off"
                spellCheck={false}
                dir="ltr"
                className="pe-11"
              />
              <button
                type="button"
                aria-label={showKey ? t('providerDialog.hideKey') : t('providerDialog.showKey')}
                onClick={() => setShowKey((value) => !value)}
                className="absolute end-0.5 top-1/2 inline-flex size-control-md -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {showKey ? (
                  <EyeOff size={16} strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <Eye size={16} strokeWidth={1.5} aria-hidden="true" />
                )}
              </button>
            </div>
          </Field>

          {!editing ? (
            <div className="flex flex-col gap-2" data-provider-detect>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-body font-medium text-foreground">
                    {t('detect.button')}
                  </div>
                  <p className="text-footnote text-muted-foreground">{t('detect.formHint')}</p>
                </div>
                <Button
                  variant="glass"
                  size="sm"
                  loading={detecting}
                  onClick={() => void handleDetect()}
                >
                  {detecting ? null : (
                    <ListPlus size={16} strokeWidth={1.5} aria-hidden="true" />
                  )}
                  {detecting
                    ? t('detect.detecting')
                    : detected
                      ? t('detect.retry')
                      : t('detect.button')}
                </Button>
              </div>

              {detectError ? (
                <p
                  className="rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-footnote text-destructive"
                  role="alert"
                >
                  {t('detect.failed', { reason: describeDiscoveryError(detectError, t) })}
                </p>
              ) : null}

              {detected && detected.length === 0 ? (
                <p className="rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-footnote text-muted-foreground">
                  {t('detect.empty')}
                </p>
              ) : null}

              {detected && detected.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-footnote text-muted-foreground">
                      {t('detect.found', { count: detected.length })}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="glass"
                        size="sm"
                        onClick={() =>
                          setSelectedModels(new Set(detected.map((item) => item.modelKey)))
                        }
                      >
                        {t('detect.selectAll')}
                      </Button>
                      <Button
                        variant="glass"
                        size="sm"
                        disabled={selectedModels.size === 0}
                        onClick={() => setSelectedModels(new Set())}
                      >
                        {t('detect.clear')}
                      </Button>
                    </div>
                  </div>
                  <DiscoveryList
                    models={detected}
                    selected={selectedModels}
                    onToggle={toggleDetected}
                  />
                </div>
              ) : null}
            </div>
          ) : null}

          {editing && provider?.hasKey ? (
            <Checkbox
              label={t('providerDialog.clearKey')}
              checked={clearKey}
              disabled={Boolean(apiKey.trim())}
              onCheckedChange={(checked) => setClearKey(checked === true)}
            />
          ) : null}

          {!editing && preset?.defaultModel && detected === null ? (
            <Checkbox
              label={t('providerDialog.addDefaultModel', {
                model: preset.defaultModel.modelKey,
              })}
              checked={includeDefaultModel}
              onCheckedChange={(checked) => setIncludeDefaultModel(checked === true)}
            />
          ) : null}

          <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-muted/40 px-3.5 py-2.5">
            <span className="text-body font-medium">{t('providerDialog.enabled')}</span>
            <Switch
              checked={enabled}
              aria-label={t('providerDialog.enabled')}
              onCheckedChange={setEnabled}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="glass" disabled={busy} onClick={() => onOpenChange(false)}>
            {t('actions.cancel')}
          </Button>
          <Button variant="prominent" loading={busy} onClick={() => void handleSave()}>
            {busy ? t('actions.saving') : t('actions.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
