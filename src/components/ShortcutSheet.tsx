import { useTranslation } from 'react-i18next'
import { KeyCaps } from '@/components/KeyCaps'
import {
  Badge,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui'
import { shortcutsByScope } from '@/lib/shortcuts'
import { useShortcutStore } from '@/stores/shortcut'

/**
 * Quick-reference sheet (Ctrl + /). Lists every shortcut — including the ones
 * that are announced but not wired yet ("Coming soon") — so the sheet doubles
 * as the roadmap for keyboard control.
 */
export function ShortcutSheet() {
  const { t } = useTranslation('about')
  const open = useShortcutStore((state) => state.open)
  const setOpen = useShortcutStore((state) => state.setOpen)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-xl gap-3 p-5">
        <DialogHeader>
          <DialogTitle>{t('shortcutSheet.title')}</DialogTitle>
          <DialogDescription>{t('shortcutSheet.description')}</DialogDescription>
        </DialogHeader>
        <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto pe-1">
          {shortcutsByScope().map(({ scope, items }) => (
            <section
              key={scope}
              aria-label={t(`shortcuts.scopes.${scope}`)}
              className="flex flex-col gap-0.5"
            >
              <h3 className="px-1.5 pb-1 text-footnote font-medium text-muted-foreground">
                {t(`shortcuts.scopes.${scope}`)}
              </h3>
              <ul className="flex flex-col">
                {items.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-4 rounded-lg px-1.5 py-1.5"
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
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
