import { Languages } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LOCALES } from '@/i18n/locales'
import { setLocale } from '@/i18n'
import { useSetting } from '@/hooks/useSetting'
import { unwrap } from '@/lib/ipc'
import { cn } from '@/lib/utils'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/Dialog'

/**
 * First-run language picker for MSIX installs.
 *
 * Windows App Installer owns the package install UI and cannot host a custom
 * language screen, so the prompt appears once on the first app launch inside
 * the MSIX container (`process.windowsStore`). The choice is persisted as
 * `languageChosen=1`, so every later launch goes straight to the app. The
 * portable EXE already asks for a language in its own setup wizard, so the
 * prompt never appears there.
 */
export function FirstRunLanguageDialog() {
  const { t } = useTranslation('common')
  const { value: language, set: setLanguage } = useSetting('language')
  const { set: setLanguageChosen } = useSetting('languageChosen')
  const [open, setOpen] = useState(false)
  const [picking, setPicking] = useState<string | null>(null)

  useEffect(() => {
    const appBridge = window.marl?.app
    const settingsBridge = window.marl?.settings
    if (!appBridge || !settingsBridge) return
    let alive = true
    void (async () => {
      try {
        const info = await unwrap(appBridge.getInfo())
        if (!alive || !info.windowsStore) return
        const chosen = await unwrap(settingsBridge.get('languageChosen'))
        if (alive && chosen !== '1') setOpen(true)
      } catch {
        // Never block startup on the prompt check.
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  const choose = async (code: string): Promise<void> => {
    if (picking) return
    setPicking(code)
    try {
      await setLocale(code)
      setLanguage(code)
      setLanguageChosen('1')
    } finally {
      setPicking(null)
      setOpen(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={() => undefined}>
      <DialogContent
        showClose={false}
        className="max-w-xl gap-5"
        onEscapeKeyDown={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
      >
        <div className="flex flex-col items-center gap-2 text-center">
          <span className="inline-flex size-11 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Languages size={22} strokeWidth={1.5} aria-hidden="true" />
          </span>
          <DialogTitle>{t('firstRun.title')}</DialogTitle>
          <DialogDescription>{t('firstRun.hint')}</DialogDescription>
        </div>
        <div
          role="listbox"
          aria-label={t('firstRun.title')}
          className="grid max-h-[52vh] grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3"
        >
          {LOCALES.map((locale) => {
            const active = locale.code === language
            return (
              <button
                key={locale.code}
                type="button"
                role="option"
                aria-selected={active}
                disabled={picking !== null}
                onClick={() => void choose(locale.code)}
                className={cn(
                  'rounded-xl border px-3 py-2.5 text-sm transition-colors duration-150 disabled:opacity-60',
                  active
                    ? 'border-primary bg-primary/10 font-medium text-primary'
                    : 'border-border/60 bg-card/50 text-foreground hover:bg-accent',
                )}
              >
                {locale.label}
              </button>
            )
          })}
        </div>
      </DialogContent>
    </Dialog>
  )
}
