import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { RefreshCw } from 'lucide-react'
import {
  MODEL_CAPABILITIES,
  type DiscoveredModel,
  type LlmErrorCode,
  type ModelCapability,
  type ModelView,
  type ProviderView,
} from '@shared/providers'
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Switch,
} from '@/components/ui'
import { DiscoveryList } from '@/components/providers/DiscoveryList'
import { describeDiscoveryError } from '@/components/providers/discovery'
import { unwrap } from '@/lib/ipc'
import { toast } from '@/stores/toast'

export interface ModelFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  provider: ProviderView | null
  model?: ModelView | null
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

function parseNumber(raw: string): number | null {
  const trimmed = raw.trim()
  if (trimmed === '') return 0
  const value = Number(trimmed)
  if (!Number.isFinite(value) || value < 0) return null
  return value
}

const DEFAULT_CAPS: Record<ModelCapability, boolean> = {
  text: true,
  image: false,
  thinking: false,
  tools: false,
}

type DetectState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ok'; models: DiscoveredModel[] }
  | { status: 'error'; code: LlmErrorCode | null }

export function ModelFormDialog({
  open,
  onOpenChange,
  provider,
  model = null,
  onSaved,
}: ModelFormDialogProps) {
  const { t } = useTranslation('providers')
  const idPrefix = useId()
  const editing = Boolean(model)

  const [modelKey, setModelKey] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [ctxWindow, setCtxWindow] = useState('0')
  const [priceIn, setPriceIn] = useState('0')
  const [priceOut, setPriceOut] = useState('0')
  const [caps, setCaps] = useState<Record<ModelCapability, boolean>>(DEFAULT_CAPS)
  const [enabled, setEnabled] = useState(true)
  const [errors, setErrors] = useState<Record<string, string | undefined>>({})
  const [busy, setBusy] = useState(false)
  const [detect, setDetect] = useState<DetectState>({ status: 'idle' })
  const requestSeq = useRef(0)

  const providerId = provider?.id ?? ''

  const existingKeys = useMemo(
    () => new Set((provider?.models ?? []).map((item) => item.modelKey)),
    [provider],
  )

  const runDetect = useCallback(async (): Promise<void> => {
    const bridge = window.marl?.llm
    if (!provider || !bridge) return
    const seq = requestSeq.current + 1
    requestSeq.current = seq
    setDetect({ status: 'loading' })
    try {
      const result = await unwrap(
        bridge.listModels({
          kind: provider.kind,
          baseUrl: provider.baseUrl,
          providerId: provider.id,
        }),
      )
      if (requestSeq.current !== seq) return
      if (result.ok) setDetect({ status: 'ok', models: result.models })
      else setDetect({ status: 'error', code: result.errorCode })
    } catch {
      if (requestSeq.current !== seq) return
      setDetect({ status: 'error', code: null })
    }
  }, [provider])

  useEffect(() => {
    if (!open) return
    setErrors({})
    setDetect({ status: 'idle' })
    requestSeq.current += 1
    if (model) {
      setModelKey(model.modelKey)
      setDisplayName(model.displayName)
      setCtxWindow(String(model.ctxWindow))
      setPriceIn(String(model.priceIn))
      setPriceOut(String(model.priceOut))
      setCaps({
        text: true,
        image: model.capabilities.includes('image'),
        thinking: model.capabilities.includes('thinking'),
        tools: model.capabilities.includes('tools'),
      })
      setEnabled(model.enabled)
      return
    }
    setModelKey('')
    setDisplayName('')
    setCtxWindow('128000')
    setPriceIn('0')
    setPriceOut('0')
    setCaps(DEFAULT_CAPS)
    setEnabled(true)
    if (provider) void runDetect()
  }, [open, model, provider, runDetect])

  const applyDiscovered = (picked: DiscoveredModel): void => {
    setModelKey(picked.modelKey)
    setDisplayName(picked.displayName)
    setCtxWindow(String(picked.ctxWindow))
    setPriceIn(String(picked.priceIn))
    setPriceOut(String(picked.priceOut))
    setCaps({
      text: true,
      image: picked.capabilities.includes('image'),
      thinking: picked.capabilities.includes('thinking'),
      tools: picked.capabilities.includes('tools'),
    })
    setErrors((prev) => ({ ...prev, modelKey: undefined }))
  }

  const handlePick = (key: string): void => {
    const picked = detect.status === 'ok' ? detect.models.find((m) => m.modelKey === key) : undefined
    if (picked) applyDiscovered(picked)
  }

  const numberError = t('modelDialog.numberInvalid')

  const handleSave = async (): Promise<void> => {
    const key = modelKey.trim()
    const nextErrors: Record<string, string | undefined> = {}
    if (!key || /\s/.test(key)) nextErrors.modelKey = t('modelDialog.modelKeyRequired')
    const ctx = parseNumber(ctxWindow)
    if (ctx === null || !Number.isInteger(ctx) || ctx > 100_000_000)
      nextErrors.ctxWindow = numberError
    const pin = parseNumber(priceIn)
    if (pin === null) nextErrors.priceIn = numberError
    const pout = parseNumber(priceOut)
    if (pout === null) nextErrors.priceOut = numberError
    setErrors(nextErrors)
    if (Object.values(nextErrors).some(Boolean)) return

    const capabilities = MODEL_CAPABILITIES.filter((cap) => caps[cap])
    const bridge = window.marl
    if (!bridge || !provider) return
    setBusy(true)
    try {
      if (model) {
        await unwrap(
          bridge.models.update({
            id: model.id,
            modelKey: key,
            displayName: displayName.trim() || undefined,
            ctxWindow: ctx as number,
            priceIn: pin as number,
            priceOut: pout as number,
            capabilities,
            enabled,
          }),
        )
        toast({ title: t('toast.modelUpdated'), variant: 'success' })
      } else {
        await unwrap(
          bridge.models.create({
            providerId,
            modelKey: key,
            displayName: displayName.trim() || undefined,
            ctxWindow: ctx as number,
            priceIn: pin as number,
            priceOut: pout as number,
            capabilities,
            enabled,
          }),
        )
        toast({ title: t('toast.modelCreated'), variant: 'success' })
      }
      onOpenChange(false)
      onSaved()
    } catch (error) {
      toast({
        title: t('modelDialog.saveFailed'),
        description: t('errors.failed', {
          message: error instanceof Error ? error.message : String(error),
        }),
        variant: 'error',
      })
    } finally {
      setBusy(false)
    }
  }

  const selectedKeys = useMemo(() => new Set(modelKey ? [modelKey] : []), [modelKey])
  const detectedModels = detect.status === 'ok' ? detect.models : []
  const selectedIsExisting = selectedKeys.size > 0 && existingKeys.has(modelKey)

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next)
      }}
    >
      <DialogContent className="max-w-xl" data-model-form-dialog>
        <DialogHeader>
          <DialogTitle>
            {editing ? t('modelDialog.editTitle') : t('modelDialog.createTitle')}
          </DialogTitle>
          <DialogDescription>
            {editing ? t('modelDialog.editDescription') : t('modelDialog.createDescription')}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          {!editing && provider ? (
            <div className="flex flex-col gap-2" data-model-detect>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-body font-medium text-foreground">
                    {t('modelDialog.pickTitle')}
                  </div>
                  <p className="text-footnote text-muted-foreground">
                    {t('modelDialog.pickHint')}
                  </p>
                </div>
                <Button
                  variant="glass"
                  size="sm"
                  loading={detect.status === 'loading'}
                  onClick={() => void runDetect()}
                >
                  {detect.status === 'loading' ? null : (
                    <RefreshCw size={16} strokeWidth={1.5} aria-hidden="true" />
                  )}
                  {detect.status === 'loading' ? t('detect.detecting') : t('detect.retry')}
                </Button>
              </div>

              {detect.status === 'loading' ? (
                <div className="h-28 w-full animate-pulse rounded-xl bg-muted/60" aria-hidden="true" />
              ) : detect.status === 'error' ? (
                <p className="rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-footnote text-destructive" role="alert">
                  {t('detect.failed', { reason: describeDiscoveryError(detect.code, t) })}
                </p>
              ) : detect.status === 'ok' && detectedModels.length === 0 ? (
                <p className="rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-footnote text-muted-foreground">
                  {t('modelDialog.noDetected')}
                </p>
              ) : detect.status === 'ok' ? (
                <DiscoveryList
                  models={detectedModels}
                  selected={selectedKeys}
                  existingKeys={existingKeys}
                  onToggle={handlePick}
                />
              ) : null}
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={t('modelDialog.modelKey')}
              htmlFor={`${idPrefix}-model-key`}
              error={errors.modelKey}
              hint={!editing ? t('modelDialog.manualFallback') : undefined}
            >
              <Input
                id={`${idPrefix}-model-key`}
                value={modelKey}
                onChange={(event) => {
                  setModelKey(event.target.value)
                  if (errors.modelKey) setErrors((prev) => ({ ...prev, modelKey: undefined }))
                }}
                placeholder={t('modelDialog.modelKeyPlaceholder')}
                invalid={Boolean(errors.modelKey)}
                spellCheck={false}
                autoComplete="off"
                dir="ltr"
              />
            </Field>
            <Field label={t('modelDialog.displayName')} htmlFor={`${idPrefix}-display-name`}>
              <Input
                id={`${idPrefix}-display-name`}
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                placeholder={t('modelDialog.displayNamePlaceholder')}
                maxLength={120}
                autoComplete="off"
              />
            </Field>
          </div>

          <Field
            label={t('modelDialog.ctxWindow')}
            htmlFor={`${idPrefix}-ctx`}
            error={errors.ctxWindow}
          >
            <Input
              id={`${idPrefix}-ctx`}
              value={ctxWindow}
              onChange={(event) => setCtxWindow(event.target.value)}
              invalid={Boolean(errors.ctxWindow)}
              inputMode="numeric"
              className="w-full tabular-nums sm:w-48"
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={t('modelDialog.priceIn')}
              htmlFor={`${idPrefix}-price-in`}
              error={errors.priceIn}
            >
              <Input
                id={`${idPrefix}-price-in`}
                value={priceIn}
                onChange={(event) => setPriceIn(event.target.value)}
                invalid={Boolean(errors.priceIn)}
                inputMode="decimal"
                className="tabular-nums"
              />
            </Field>
            <Field
              label={t('modelDialog.priceOut')}
              htmlFor={`${idPrefix}-price-out`}
              error={errors.priceOut}
            >
              <Input
                id={`${idPrefix}-price-out`}
                value={priceOut}
                onChange={(event) => setPriceOut(event.target.value)}
                invalid={Boolean(errors.priceOut)}
                inputMode="decimal"
                className="tabular-nums"
              />
            </Field>
          </div>
          <p className="-mt-1 text-footnote leading-relaxed text-muted-foreground">
            {t('modelDialog.pricesHint')}
          </p>

          <div className="space-y-2">
            <div className="text-body font-medium">{t('modelDialog.capabilities')}</div>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {MODEL_CAPABILITIES.map((cap) => (
                <Checkbox
                  key={cap}
                  label={t(`model.capabilities.${cap}`)}
                  checked={caps[cap]}
                  disabled={cap === 'text' || busy}
                  onCheckedChange={(checked) =>
                    setCaps((prev) => ({ ...prev, [cap]: checked === true }))
                  }
                />
              ))}
            </div>
            <p className="text-footnote leading-relaxed text-muted-foreground">
              {t('modelDialog.capabilitiesHint')}
            </p>
          </div>

          <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-muted/40 px-3.5 py-2.5">
            <span className="text-body font-medium">{t('modelDialog.enabled')}</span>
            <Switch
              checked={enabled}
              aria-label={t('modelDialog.enabled')}
              onCheckedChange={setEnabled}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="glass" disabled={busy} onClick={() => onOpenChange(false)}>
            {t('actions.cancel')}
          </Button>
          <Button
            variant="prominent"
            loading={busy}
            disabled={!editing && selectedIsExisting}
            onClick={() => void handleSave()}
          >
            {busy ? t('actions.saving') : t('actions.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
