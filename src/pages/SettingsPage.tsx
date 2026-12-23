import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AppWindow,
  Brain,
  Database,
  FolderOpen,
  Link2,
  Palette,
  Paperclip,
  Power,
  RefreshCw,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import {
  FONT_SCALES,
  THEME_PREFERENCES,
  type FontScale,
  type ThemePreference,
} from '@shared/constants'
import type { BrowserInfo } from '@shared/ipc'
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
  Tabs,
  TabsList,
  TabsTrigger,
} from '@/components/ui'
import type { CleanupPreview, CleanupScope } from '@shared/cleanup'
import { useSetting } from '@/hooks/useSetting'
import { setLocale } from '@/i18n'
import { LOCALES } from '@/i18n/locales'
import { unwrap } from '@/lib/ipc'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast'
import { useThemeStore } from '@/stores/theme'

const CURRENCIES = ['USD', 'CNY', 'EUR', 'JPY', 'GBP', 'HKD'] as const
const LIMIT_PERIODS = ['day', 'month', 'total'] as const
const LIMIT_PRESETS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 100_000, label: '100K' },
  { value: 1_000_000, label: '1M' },
  { value: 10_000_000, label: '10M' },
]

// ---------------------------------------------------------------------------
// Layout primitives
// ---------------------------------------------------------------------------

function SettingsSection({
  id,
  title,
  icon: Icon,
  children,
}: {
  id: string
  title: string
  icon: LucideIcon
  children: ReactNode
}) {
  const headingId = `settings-${id}`
  return (
    <section
      aria-labelledby={headingId}
      className="rounded-2xl border border-border bg-card text-card-foreground"
    >
      <header className="flex items-center gap-2 px-5 pt-4 pb-1">
        <Icon size={16} strokeWidth={1.5} className="text-muted-foreground" aria-hidden="true" />
        <h2 id={headingId} className="text-headline font-semibold">
          {title}
        </h2>
      </header>
      <div className="flex flex-col px-5 pb-2">{children}</div>
    </section>
  )
}

function SettingRow({
  label,
  description,
  footer,
  control,
}: {
  label: string
  description?: string
  footer?: ReactNode
  control: ReactNode
}) {
  return (
    <div className="flex flex-col gap-3 border-t border-border py-4 first:border-t-0 sm:flex-row sm:items-center sm:justify-between sm:gap-8">
      <div className="min-w-0">
        <div className="text-body font-medium text-foreground">{label}</div>
        {description ? (
          <p className="mt-0.5 text-callout leading-relaxed text-muted-foreground">{description}</p>
        ) : null}
        {footer}
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  )
}

/** Numeric setting: free typing, commits on blur / Enter, rejects out-of-range input. */
function NumberSetting({
  settingKey,
  min,
  max,
  integer = false,
  ariaLabel,
  className,
}: {
  settingKey: string
  min: number
  max: number
  integer?: boolean
  ariaLabel: string
  className?: string
}) {
  const { t } = useTranslation('settings')
  const { value, set } = useSetting(settingKey)
  const committed = value ?? ''
  const [draft, setDraft] = useState(committed)

  useEffect(() => {
    setDraft(committed)
  }, [committed])

  const trimmed = draft.trim()
  const parsed = trimmed === '' ? Number.NaN : Number(trimmed)
  const valid =
    Number.isFinite(parsed) &&
    parsed >= min &&
    parsed <= max &&
    (!integer || Number.isInteger(parsed))

  const commit = (): void => {
    if (!valid) {
      setDraft(committed)
      toast({ title: t('cost.invalid', { min, max }), variant: 'error' })
      return
    }
    const canonical = String(parsed)
    setDraft(canonical)
    if (canonical !== committed) set(canonical)
  }

  return (
    <Input
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
      }}
      invalid={trimmed !== '' && !valid}
      inputMode={integer ? 'numeric' : 'decimal'}
      aria-label={ariaLabel}
      className={cn('w-32 text-end tabular-nums', className)}
    />
  )
}

// ---------------------------------------------------------------------------
// Appearance
// ---------------------------------------------------------------------------

function AppearanceSection() {
  const { t } = useTranslation('settings')
  const { t: tCommon } = useTranslation('common')
  const preference = useThemeStore((state) => state.preference)
  const fontScale = useThemeStore((state) => state.fontScale)
  const setPreference = useThemeStore((state) => state.setPreference)
  const setFontScale = useThemeStore((state) => state.setFontScale)
  const { value: language, set: setLanguage } = useSetting('language')

  const languageOptions = useMemo(
    () => LOCALES.map((locale) => ({ value: locale.code, label: locale.label })),
    [],
  )

  return (
    <SettingsSection id="appearance" title={t('section.appearance')} icon={Palette}>
      <SettingRow
        label={t('appearance.theme.label')}
        description={t('appearance.theme.description')}
        control={
          <Tabs
            value={preference}
            onValueChange={(next) => {
              if ((THEME_PREFERENCES as readonly string[]).includes(next)) {
                setPreference(next as ThemePreference)
              }
            }}
          >
            <TabsList aria-label={t('appearance.theme.label')}>
              {THEME_PREFERENCES.map((option) => (
                <TabsTrigger key={option} value={option}>
                  {tCommon(`appearance.theme.${option}`)}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        }
      />
      <SettingRow
        label={t('appearance.fontScale.label')}
        description={t('appearance.fontScale.description')}
        control={
          <Tabs
            value={fontScale}
            onValueChange={(next) => {
              if ((FONT_SCALES as readonly string[]).includes(next)) {
                setFontScale(next as FontScale)
              }
            }}
          >
            <TabsList aria-label={t('appearance.fontScale.label')}>
              {FONT_SCALES.map((option) => (
                <TabsTrigger key={option} value={option}>
                  {tCommon(`appearance.font.${option}`)}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        }
      />
      <SettingRow
        label={t('appearance.language.label')}
        description={t('appearance.language.description')}
        control={
          <Select
            className="w-44"
            value={language}
            options={languageOptions}
            aria-label={t('appearance.language.label')}
            onValueChange={(code) => {
              setLanguage(code)
              void setLocale(code)
            }}
          />
        }
      />
    </SettingsSection>
  )
}

// ---------------------------------------------------------------------------
// Links (browser detection)
// ---------------------------------------------------------------------------

function LinkSection() {
  const { t } = useTranslation('settings')
  const { value: linkBrowser, set: setLinkBrowser } = useSetting('linkBrowser')
  const [browsers, setBrowsers] = useState<BrowserInfo[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  const load = useCallback(
    async (refresh: boolean): Promise<void> => {
      const bridge = window.marl?.system
      if (!bridge) return
      setRefreshing(true)
      try {
        const list = await unwrap(bridge.getBrowsers(refresh ? { refresh: true } : undefined))
        setBrowsers(list)
        setFailed(false)
        if (refresh) toast({ title: t('link.refreshed'), variant: 'success' })
      } catch {
        setBrowsers([])
        setFailed(true)
        toast({ title: t('link.loadFailed'), variant: 'error' })
      } finally {
        setRefreshing(false)
      }
    },
    [t],
  )

  useEffect(() => {
    void load(false)
  }, [load])

  const selected = linkBrowser ?? 'system'
  const options = useMemo(
    () => [
      { value: 'system', label: t('link.system') },
      ...(browsers ?? []).map((browser) => ({ value: browser.id, label: browser.name })),
    ],
    [browsers, t],
  )
  const missing =
    browsers !== null && selected !== 'system' && !browsers.some((item) => item.id === selected)
  const effectiveValue = missing ? 'system' : selected

  let footer: ReactNode = null
  if (failed) {
    footer = <p className="mt-1 text-footnote text-warning">{t('link.loadFailed')}</p>
  } else if (missing) {
    footer = <p className="mt-1 text-footnote text-warning">{t('link.missing')}</p>
  } else if (browsers !== null && browsers.length === 0) {
    footer = <p className="mt-1 text-footnote text-muted-foreground">{t('link.none')}</p>
  }

  return (
    <SettingsSection id="link" title={t('section.link')} icon={Link2}>
      <SettingRow
        label={t('link.browser.label')}
        description={t('link.browser.description')}
        footer={footer}
        control={
          <div className="flex items-center gap-2">
            <Select
              className="w-56"
              value={effectiveValue}
              options={options}
              disabled={browsers === null}
              aria-label={t('link.browser.label')}
              onValueChange={setLinkBrowser}
            />
            <Button
              variant="glass"
              size="icon"
              loading={refreshing}
              aria-label={t('link.refresh')}
              onClick={() => void load(true)}
            >
              {refreshing ? null : <RefreshCw size={16} strokeWidth={1.5} aria-hidden="true" />}
            </Button>
          </div>
        }
      />
    </SettingsSection>
  )
}

// ---------------------------------------------------------------------------
// Startup & window
// ---------------------------------------------------------------------------

function StartupSection() {
  const { t } = useTranslation('settings')
  const { value: autoStart, set: setAutoStart } = useSetting('autoStart')
  const enabled = autoStart === '1'

  return (
    <SettingsSection id="startup" title={t('section.startup')} icon={Power}>
      <SettingRow
        label={t('startup.autoStart.label')}
        description={t('startup.autoStart.description')}
        control={
          <Switch
            checked={enabled}
            aria-label={t('startup.autoStart.label')}
            onCheckedChange={(checked) => {
              setAutoStart(checked ? '1' : '0')
              toast({
                title: checked ? t('startup.onToast') : t('startup.offToast'),
                variant: 'success',
              })
            }}
          />
        }
      />
    </SettingsSection>
  )
}

function WindowSection() {
  const { t } = useTranslation('settings')
  const { value: closeBehavior, set: setCloseBehavior } = useSetting('closeBehavior')
  const behavior = closeBehavior === 'tray' ? 'tray' : 'quit'

  return (
    <SettingsSection id="window" title={t('section.window')} icon={AppWindow}>
      <SettingRow
        label={t('window.closeBehavior.label')}
        description={t('window.closeBehavior.description')}
        control={
          <Tabs
            value={behavior}
            onValueChange={(next) => {
              if (next === 'quit' || next === 'tray') setCloseBehavior(next)
            }}
          >
            <TabsList aria-label={t('window.closeBehavior.label')}>
              <TabsTrigger value="quit">{t('window.quit')}</TabsTrigger>
              <TabsTrigger value="tray">{t('window.tray')}</TabsTrigger>
            </TabsList>
          </Tabs>
        }
      />
    </SettingsSection>
  )
}

// ---------------------------------------------------------------------------
// Cost & usage limit
// ---------------------------------------------------------------------------

function CostSection() {
  const { t } = useTranslation('settings')
  const { value: currency, set: setCurrency } = useSetting('currency')
  const { value: limitEnabled, set: setLimitEnabled } = useSetting('tokenLimitEnabled')
  const { value: limitPeriod, set: setLimitPeriod } = useSetting('tokenLimitPeriod')
  const { set: setLimitValue } = useSetting('tokenLimitValue')
  const limitOn = limitEnabled === '1'
  const period = (LIMIT_PERIODS as readonly string[]).includes(limitPeriod ?? '')
    ? (limitPeriod as string)
    : 'day'

  const currencyOptions = useMemo(
    () => CURRENCIES.map((code) => ({ value: code, label: code })),
    [],
  )
  const periodOptions = useMemo(
    () => [
      { value: 'day', label: t('cost.limit.periodDay') },
      { value: 'month', label: t('cost.limit.periodMonth') },
      { value: 'total', label: t('cost.limit.periodTotal') },
    ],
    [t],
  )

  return (
    <SettingsSection id="cost" title={t('section.cost')} icon={Wallet}>
      <SettingRow
        label={t('cost.currency.label')}
        description={t('cost.currency.description')}
        control={
          <Select
            className="w-32"
            value={currency}
            options={currencyOptions}
            aria-label={t('cost.currency.label')}
            onValueChange={setCurrency}
          />
        }
      />
      <SettingRow
        label={t('cost.fxRate.label')}
        description={t('cost.fxRate.description')}
        control={
          <NumberSetting
            settingKey="fxRate"
            min={0.0001}
            max={1000}
            ariaLabel={t('cost.fxRate.label')}
          />
        }
      />
      <SettingRow
        label={t('cost.dailyBudget.label')}
        description={t('cost.dailyBudget.description')}
        control={
          <NumberSetting
            settingKey="dailyBudget"
            min={0}
            max={1_000_000_000}
            ariaLabel={t('cost.dailyBudget.label')}
          />
        }
      />
      <SettingRow
        label={t('cost.concurrency.label')}
        description={t('cost.concurrency.description')}
        control={
          <NumberSetting
            settingKey="concurrency"
            min={1}
            max={10}
            integer
            ariaLabel={t('cost.concurrency.label')}
          />
        }
      />
      <SettingRow
        label={t('cost.timeout.label')}
        description={t('cost.timeout.description')}
        control={
          <NumberSetting
            settingKey="memberTimeoutSec"
            min={10}
            max={600}
            integer
            ariaLabel={t('cost.timeout.label')}
          />
        }
      />
      <SettingRow
        label={t('cost.limit.label')}
        description={t('cost.limit.description')}
        control={
          <Switch
            checked={limitOn}
            aria-label={t('cost.limit.label')}
            onCheckedChange={(checked) => {
              setLimitEnabled(checked ? '1' : '0')
              toast({
                title: checked ? t('cost.limit.enabledToast') : t('cost.limit.disabledToast'),
                variant: 'success',
              })
            }}
          />
        }
      />
      {limitOn ? (
        <>
          <SettingRow
            label={t('cost.limit.value')}
            control={
              <div className="flex flex-wrap items-center justify-end gap-2">
                <NumberSetting
                  settingKey="tokenLimitValue"
                  min={1}
                  max={1_000_000_000_000}
                  integer
                  ariaLabel={t('cost.limit.value')}
                  className="w-40"
                />
                <div
                  className="flex items-center gap-1"
                  role="group"
                  aria-label={t('cost.limit.quick')}
                >
                  {LIMIT_PRESETS.map((preset) => (
                    <Button
                      key={preset.value}
                      variant="glass"
                      size="sm"
                      onClick={() => setLimitValue(String(preset.value))}
                    >
                      {preset.label}
                    </Button>
                  ))}
                </div>
              </div>
            }
          />
          <SettingRow
            label={t('cost.limit.period')}
            control={
              <Select
                className="w-36"
                value={period}
                options={periodOptions}
                aria-label={t('cost.limit.period')}
                onValueChange={setLimitPeriod}
              />
            }
          />
        </>
      ) : null}
    </SettingsSection>
  )
}

// ---------------------------------------------------------------------------
// Attachments (S27-S31 limits)
// ---------------------------------------------------------------------------

function AttachmentsSection() {
  const { t } = useTranslation('settings')

  const rows = [
    { settingKey: 'attachImageMaxMb', key: 'imageMaxMb', min: 1, max: 2048 },
    { settingKey: 'attachVideoMaxMb', key: 'videoMaxMb', min: 1, max: 4096 },
    { settingKey: 'attachFileMaxMb', key: 'fileMaxMb', min: 1, max: 4096 },
    { settingKey: 'attachMaxImages', key: 'maxImages', min: 1, max: 50 },
    { settingKey: 'attachMaxVideos', key: 'maxVideos', min: 1, max: 20 },
    { settingKey: 'attachMaxFiles', key: 'maxFiles', min: 1, max: 50 },
    { settingKey: 'maxAttachmentChars', key: 'maxChars', min: 1000, max: 500000 },
  ]

  return (
    <SettingsSection id="attachments" title={t('section.attachments')} icon={Paperclip}>
      <p className="pt-3 text-callout text-muted-foreground">{t('attachments.desc')}</p>
      {rows.map((row) => (
        <SettingRow
          key={row.settingKey}
          label={t(`attachments.${row.key}.label`)}
          description={t(`attachments.${row.key}.description`)}
          control={
            <NumberSetting
              settingKey={row.settingKey}
              min={row.min}
              max={row.max}
              integer
              ariaLabel={t(`attachments.${row.key}.label`)}
            />
          }
        />
      ))}
    </SettingsSection>
  )
}

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** S64: three-scope chat cleanup with export, opt-in flags and delete gate. */
function CleanupDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation('settings')
  const bridge = window.marl?.data
  const [preview, setPreview] = useState<CleanupPreview | null>(null)
  const [scope, setScope] = useState<CleanupScope>({ kind: 'all' })
  const [clearUsage, setClearUsage] = useState(false)
  const [clearMemory, setClearMemory] = useState(false)
  const [acknowledged, setAcknowledged] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open || !bridge) return
    let cancelled = false
    void unwrap(bridge.preview())
      .then((value) => {
        if (cancelled) return
        setPreview(value)
        setScope({ kind: 'all' })
        setClearUsage(false)
        setClearMemory(false)
        setAcknowledged(false)
      })
      .catch(() => toast({ title: t('data.cleanup.loadFailed'), variant: 'error' }))
    return () => {
      cancelled = true
    }
  }, [open, bridge, t])

  const exportBackup = async (): Promise<void> => {
    if (!bridge) return
    try {
      const result = await unwrap(bridge.exportBackup())
      toast({
        title: t(result ? 'data.cleanup.exportDone' : 'data.cleanup.exportCancelled'),
        variant: result ? 'success' : 'default',
      })
    } catch {
      toast({ title: t('data.cleanup.exportFailed'), variant: 'error' })
    }
  }

  const doClear = async (): Promise<void> => {
    if (!bridge) return
    setBusy(true)
    try {
      const result = await unwrap(
        bridge.clearChats({ scope, clearUsage, clearMemory, acknowledged: true }),
      )
      onOpenChange(false)
      setConfirmOpen(false)
      toast({
        title: t('data.cleanup.done', {
          rooms: result.roomsDeleted,
          messages: result.messagesDeleted,
        }),
        variant: 'success',
      })
      if (result.skippedActiveRooms.length > 0) {
        toast({
          title: t('data.cleanup.skipped', { count: result.skippedActiveRooms.length }),
          variant: 'warning',
        })
      }
    } catch {
      toast({ title: t('data.cleanup.failed'), variant: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const selected = preview?.targets.find(
    (target) => JSON.stringify(target.scope) === JSON.stringify(scope),
  )
  const canConfirm =
    acknowledged && Boolean(selected) && selected?.active !== true && (selected?.roomCount ?? 0) > 0

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('data.cleanup.title')}</DialogTitle>
            <DialogDescription>{t('data.cleanup.warning')}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <Button variant="glass" onClick={() => void exportBackup()} data-cleanup-export>
              {t('data.cleanup.exportFirst')}
            </Button>

            <div className="flex flex-col gap-2">
              <span className="text-caption font-medium">{t('data.cleanup.scopeLabel')}</span>
              {preview?.targets.length === 0 ? (
                <p className="text-caption text-muted-foreground">{t('data.cleanup.empty')}</p>
              ) : (
                preview?.targets.map((target) => (
                  <label
                    key={target.key}
                    className={`flex flex-col gap-1 rounded-xl border p-3 text-caption ${
                      JSON.stringify(target.scope) === JSON.stringify(scope)
                        ? 'border-primary bg-primary/5'
                        : 'border-border'
                    }`}
                    data-cleanup-target={target.key}
                  >
                    <span className="flex items-center gap-2">
                      <Checkbox
                        checked={JSON.stringify(target.scope) === JSON.stringify(scope)}
                        onCheckedChange={() => setScope(target.scope)}
                        disabled={target.active}
                      />
                      <span className="font-medium">
                        {target.scope.kind === 'all'
                          ? t('data.cleanup.scopeAll')
                          : target.scope.kind === 'room'
                            ? t('data.cleanup.scopeRoom', { name: target.label })
                            : t('data.cleanup.scopeModel', { name: target.label })}
                      </span>
                      {target.active ? (
                        <Badge variant="warning">{t('data.cleanup.active')}</Badge>
                      ) : null}
                    </span>
                    <span className="ps-6 text-muted-foreground">
                      {t('data.cleanup.rooms', { count: target.roomCount })} ·{' '}
                      {t('data.cleanup.messages', { count: target.messageCount })} ·{' '}
                      {t('data.cleanup.attachments', { size: formatBytes(target.attachmentBytes) })}
                    </span>
                  </label>
                ))
              )}
            </div>

            <div className="flex flex-col gap-2">
              <label className="flex items-center gap-2 text-caption">
                <Checkbox checked={clearUsage} onCheckedChange={(v) => setClearUsage(v === true)} />
                {t('data.cleanup.clearUsage')}
              </label>
              <label className="flex items-center gap-2 text-caption">
                <Checkbox
                  checked={clearMemory}
                  onCheckedChange={(v) => setClearMemory(v === true)}
                />
                {t('data.cleanup.clearMemory')}
              </label>
              <label className="flex items-center gap-2 text-caption font-medium">
                <Checkbox
                  checked={acknowledged}
                  onCheckedChange={(v) => setAcknowledged(v === true)}
                  data-cleanup-ack
                />
                {t('data.cleanup.acknowledge')}
              </label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="plain" onClick={() => onOpenChange(false)}>
              {t('common:cancel')}
            </Button>
            <Button
              variant="destructive"
              disabled={!canConfirm}
              onClick={() => setConfirmOpen(true)}
              data-cleanup-confirm
            >
              {t('data.cleanup.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t('data.cleanup.confirmTitle')}
        description={t('data.cleanup.warning')}
        confirmLabel={t('data.cleanup.confirm')}
        variant="destructive"
        loading={busy}
        onConfirm={doClear}
      />
    </>
  )
}

function DataSection() {
  const { t } = useTranslation('settings')
  const [cleanupOpen, setCleanupOpen] = useState(false)

  const openDataDir = (): void => {
    const bridge = window.marl?.app
    if (!bridge) return
    void unwrap(bridge.openDataDir()).catch(() => {
      toast({ title: t('data.openDir.failed'), variant: 'error' })
    })
  }

  const exportBackup = (): void => {
    const bridge = window.marl?.data
    if (!bridge) return
    void unwrap(bridge.exportBackup())
      .then((result) =>
        toast({
          title: t(result ? 'data.cleanup.exportDone' : 'data.cleanup.exportCancelled'),
          variant: result ? 'success' : 'default',
        }),
      )
      .catch(() => toast({ title: t('data.cleanup.exportFailed'), variant: 'error' }))
  }

  const soon = (
    <Badge variant="outline" className="me-2">
      {t('data.comingSoon')}
    </Badge>
  )

  return (
    <SettingsSection id="data" title={t('section.data')} icon={Database}>
      <SettingRow
        label={t('data.openDir.label')}
        description={t('data.openDir.description')}
        control={
          <Button variant="glass" onClick={openDataDir}>
            <FolderOpen size={16} strokeWidth={1.5} aria-hidden="true" />
            {t('data.openDir.button')}
          </Button>
        }
      />
      <SettingRow
        label={t('data.export.label')}
        description={t('data.export.description')}
        control={
          <Button variant="glass" onClick={exportBackup} data-export-backup>
            {t('data.export.label')}
          </Button>
        }
      />
      <SettingRow
        label={t('data.clearChats.label')}
        description={t('data.clearChats.description')}
        control={
          <Button variant="glass" onClick={() => setCleanupOpen(true)} data-clear-chats>
            {t('data.clearChats.label')}
          </Button>
        }
      />
      <CleanupDialog open={cleanupOpen} onOpenChange={setCleanupOpen} />
      <SettingRow
        label={t('data.resetAll.label')}
        description={t('data.resetAll.description')}
        control={
          <span className="flex items-center">
            {soon}
            <Button variant="destructive" disabled>
              {t('data.resetAll.label')}
            </Button>
          </span>
        }
      />
    </SettingsSection>
  )
}

// ---------------------------------------------------------------------------
// Employee memory (S40-S41)
// ---------------------------------------------------------------------------

function MemorySection() {
  const { t } = useTranslation('settings')
  const { value: autoExtract, set: setAutoExtract } = useSetting('memoryAutoExtract')
  const autoOn = autoExtract !== '0'

  return (
    <SettingsSection id="memory" title={t('section.memory')} icon={Brain}>
      <SettingRow
        label={t('memory.autoExtract.label')}
        description={t('memory.autoExtract.description')}
        control={
          <Switch
            checked={autoOn}
            aria-label={t('memory.autoExtract.label')}
            data-setting-memoryAutoExtract
            onCheckedChange={(checked) => {
              setAutoExtract(checked ? '1' : '0')
            }}
          />
        }
      />
      <SettingRow
        label={t('memory.topK.label')}
        description={t('memory.topK.description')}
        control={
          <NumberSetting
            settingKey="memoryTopK"
            min={1}
            max={100}
            integer
            ariaLabel={t('memory.topK.label')}
          />
        }
      />
      <SettingRow
        label={t('memory.maxPerMember.label')}
        description={t('memory.maxPerMember.description')}
        control={
          <NumberSetting
            settingKey="memoryMaxPerMember"
            min={1}
            max={1000}
            integer
            ariaLabel={t('memory.maxPerMember.label')}
          />
        }
      />
    </SettingsSection>
  )
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function SettingsPage() {
  const { t } = useTranslation('settings')

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 p-6 pb-16">
      <header className="space-y-1">
        <h1 className="text-title-1 font-semibold tracking-tight">{t('title')}</h1>
        <p className="text-callout text-muted-foreground">{t('description')}</p>
      </header>
      <AppearanceSection />
      <LinkSection />
      <StartupSection />
      <WindowSection />
      <CostSection />
      <AttachmentsSection />
      <MemorySection />
      <DataSection />
    </div>
  )
}
