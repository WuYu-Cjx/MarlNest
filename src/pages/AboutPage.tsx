import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ExternalLink, FolderOpen, Keyboard, ScrollText } from 'lucide-react'
import { APP_TAGLINE } from '@shared/constants'
import type { AppInfo } from '@shared/ipc'
import { KeyCaps } from '@/components/KeyCaps'
import { Logo } from '@/components/Logo'
import { Badge, Button, Skeleton } from '@/components/ui'
import { shortcutsByScope } from '@/lib/shortcuts'
import { unwrap } from '@/lib/ipc'
import { toast } from '@/stores/toast'
import { useShortcutStore } from '@/stores/shortcut'

const ELECTRON_URL = 'https://www.electronjs.org/'

function InfoRow({ label, value, mono = true }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex flex-col gap-1 border-t border-border py-2.5 first:border-t-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
      <dt className="shrink-0 text-callout text-muted-foreground">{label}</dt>
      <dd
        className={
          mono
            ? 'min-w-0 text-callout break-all text-foreground tabular-nums sm:text-end'
            : 'min-w-0 text-callout text-foreground sm:text-end'
        }
      >
        {value}
      </dd>
    </div>
  )
}

export default function AboutPage() {
  const { t } = useTranslation('about')
  const { t: tSettings } = useTranslation('settings')
  const toggleSheet = useShortcutStore((state) => state.toggle)

  const [info, setInfo] = useState<AppInfo | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const bridge = window.marl?.app
    if (!bridge) return
    let alive = true
    void unwrap(bridge.getInfo())
      .then((data) => {
        if (alive) setInfo(data)
      })
      .catch(() => {
        if (alive) setFailed(true)
      })
    return () => {
      alive = false
    }
  }, [])

  const openDir = (which: 'data' | 'logs'): void => {
    const bridge = window.marl?.app
    if (!bridge) return
    const pending = which === 'data' ? bridge.openDataDir() : bridge.openLogsDir()
    void unwrap(pending).catch(() => {
      toast({ title: t('openDirFailed'), variant: 'error' })
    })
  }

  const openWebsite = (): void => {
    const bridge = window.marl?.system
    if (!bridge) return
    void unwrap(bridge.openExternal(ELECTRON_URL))
      .then((result) => {
        if (result.fellBack) toast({ title: tSettings('link.missing'), variant: 'warning' })
      })
      .catch(() => {
        toast({ title: t('openFailed'), variant: 'error' })
      })
  }

  const runtimeRows: Array<{ label: string; value: string }> = info
    ? [
        { label: t('runtime.electron'), value: info.electron },
        { label: t('runtime.chromium'), value: info.chrome },
        { label: t('runtime.node'), value: info.node },
        { label: t('runtime.platform'), value: info.platform },
        { label: t('runtime.dataDir'), value: info.dataDir },
      ]
    : []

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 p-6 pb-16">
      <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-6 text-card-foreground sm:flex-row sm:items-center">
        <Logo className="size-14" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-title-1 font-semibold tracking-tight">Marl</h1>
            {info ? (
              <Badge variant="secondary">{t('version', { version: info.version })}</Badge>
            ) : (
              <Skeleton className="h-5 w-20 rounded-full" />
            )}
          </div>
          <p className="mt-1 text-callout text-muted-foreground">{APP_TAGLINE}</p>
          <p className="mt-0.5 text-footnote text-muted-foreground">{t('subtitle')}</p>
        </div>
      </section>

      <section
        aria-labelledby="about-runtime"
        className="rounded-2xl border border-border bg-card p-5 text-card-foreground"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="about-runtime" className="text-headline font-semibold">
            {t('runtime.title')}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="glass" size="sm" onClick={() => openDir('data')}>
              <FolderOpen size={14} strokeWidth={1.5} aria-hidden="true" />
              {t('runtime.openDataDir')}
            </Button>
            <Button variant="glass" size="sm" onClick={() => openDir('logs')}>
              <ScrollText size={14} strokeWidth={1.5} aria-hidden="true" />
              {t('runtime.openLogsDir')}
            </Button>
          </div>
        </div>
        <dl className="mt-3">
          {info ? (
            runtimeRows.map((row) => (
              <InfoRow key={row.label} label={row.label} value={row.value} />
            ))
          ) : (
            <div className="flex flex-col gap-2 py-1">
              {failed ? (
                <p className="text-callout text-muted-foreground">-</p>
              ) : (
                <>
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-4 w-2/3" />
                </>
              )}
            </div>
          )}
        </dl>
      </section>

      <section
        aria-labelledby="about-shortcuts"
        className="rounded-2xl border border-border bg-card p-5 text-card-foreground"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="about-shortcuts" className="text-headline font-semibold">
              {t('shortcuts.title')}
            </h2>
            <p className="mt-0.5 text-callout text-muted-foreground">
              {t('shortcuts.description')}
            </p>
          </div>
          <Button variant="glass" size="sm" onClick={toggleSheet}>
            <Keyboard size={14} strokeWidth={1.5} aria-hidden="true" />
            {t('shortcuts.openSheet')}
          </Button>
        </div>
        <div className="mt-4 flex flex-col gap-4">
          {shortcutsByScope().map(({ scope, items }) => (
            <div key={scope} className="flex flex-col gap-0.5">
              <h3 className="pb-1 text-footnote font-medium text-muted-foreground">
                {t(`shortcuts.scopes.${scope}`)}
              </h3>
              <ul className="flex flex-col">
                {items.map((item) => (
                  <li
                    key={item.id}
                    className="flex flex-col gap-1.5 border-t border-border py-2 first:border-t-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
                  >
                    <span className="min-w-0 text-callout text-foreground">
                      {t(`shortcuts.actions.${item.id}`)}
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      {item.implemented ? null : (
                        <Badge variant="outline">{t('shortcuts.status.unimplemented')}</Badge>
                      )}
                      <KeyCaps keys={item.keys} />
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section
        aria-labelledby="about-license"
        className="rounded-2xl border border-border bg-card p-5 text-card-foreground"
      >
        <h2 id="about-license" className="text-headline font-semibold">
          {t('license.title')}
        </h2>
        <p className="mt-2 text-callout leading-relaxed text-muted-foreground">
          {t('license.body')}
        </p>
        <div className="mt-3">
          <Button variant="glass" size="sm" onClick={openWebsite}>
            <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />
            {t('license.electron')}
          </Button>
        </div>
      </section>
    </div>
  )
}
