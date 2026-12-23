import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Keyboard, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { ALL_NAV } from '@/components/navigation'
import { Button, Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui'
import { WindowControls } from '@/components/WindowControls'
import { useShellStore } from '@/stores/shell'
import { useShortcutStore } from '@/stores/shortcut'

/**
 * The frameless window's single top bar (S70/HIG). It is the functional layer:
 * leading edge holds sidebar toggle + view title, trailing edge holds actions
 * and the three system-style window controls. The whole bar is a drag region;
 * buttons opt out with `no-drag`. It shares the content background so there is
 * no seam between chrome and content.
 */
export function TopBar() {
  const location = useLocation()
  const { t: tNav } = useTranslation('nav')
  const { t: tCommon } = useTranslation('common')
  const { t: tAbout } = useTranslation('about')
  const collapsed = useShellStore((state) => state.collapsed)
  const toggleCollapsed = useShellStore((state) => state.toggleCollapsed)
  const toggleSheet = useShortcutStore((state) => state.toggle)
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    document.documentElement.dataset.maximized = String(maximized)
  }, [maximized])

  useEffect(() => {
    const bridge = window.marl?.windowChrome
    if (!bridge) return
    let cancelled = false
    void bridge
      .isMaximized()
      .then((result) => !cancelled && result.ok && setMaximized(result.data))
      .catch(() => undefined)
    const off = bridge.onMaximizedChanged((value) => setMaximized(value))
    return () => {
      cancelled = true
      off()
    }
  }, [])

  const activeItem = ALL_NAV.find((item) =>
    item.to === '/'
      ? location.pathname === '/'
      : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`),
  )
  const title = location.pathname.startsWith('/dev/')
    ? tCommon('devPreview')
    : activeItem
      ? tNav(activeItem.key)
      : ''

  const sidebarLabel = collapsed ? tNav('expandSidebar') : tNav('collapseSidebar')
  const sheetLabel = tAbout('shortcutSheet.open')

  return (
    <header
      className={`absolute inset-x-0 top-0 z-20 flex h-toolbar shrink-0 items-center gap-1.5 border-b border-border px-3 bg-background ${maximized ? '' : 'window-drag'}`}
      data-app-titlebar
    >
      <div className="window-no-drag flex items-center gap-1.5">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="plain"
              size="icon"
              aria-label={sidebarLabel}
              aria-pressed={collapsed}
              onClick={toggleCollapsed}
            >
              {collapsed ? (
                <PanelLeftOpen size={16} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <PanelLeftClose size={16} strokeWidth={1.5} aria-hidden="true" />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{sidebarLabel}</TooltipContent>
        </Tooltip>
        <h1 className="min-w-0 truncate text-headline font-semibold">{title}</h1>
      </div>
      <div className="window-no-drag ms-auto flex items-center gap-1">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="plain" size="icon" aria-label={sheetLabel} onClick={toggleSheet}>
              <Keyboard size={16} strokeWidth={1.5} aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{sheetLabel}</TooltipContent>
        </Tooltip>
        <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />
        <WindowControls />
      </div>
    </header>
  )
}
