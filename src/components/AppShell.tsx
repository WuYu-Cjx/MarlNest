import { useEffect } from 'react'
import { Outlet, useNavigate } from 'react-router-dom'
import { FirstRunLanguageDialog } from '@/components/FirstRunLanguageDialog'
import { LimitDialog } from '@/components/dashboard/LimitDialog'
import { ShortcutSheet } from '@/components/ShortcutSheet'
import { Sidebar } from '@/components/Sidebar'
import { TopBar } from '@/components/TopBar'
import { matchShortcut, routeForNavCombo } from '@/lib/shortcuts'
import { useShellStore } from '@/stores/shell'
import { useShortcutStore } from '@/stores/shortcut'
import { useThemeStore } from '@/stores/theme'

/**
 * Two layers: the content layer scrolls full height, and the functional layer
 * (sidebar and toolbar) floats above it on Liquid Glass. The toolbar is
 * transparent to layout, so content passes beneath it as it scrolls.
 *
 * The shell also owns the app-level shortcut dispatcher (S15): only
 * implemented shortcuts are intercepted; the rest stay listed in the sheet
 * as "coming soon" and never swallow normal key input.
 */
export function AppShell() {
  const navigate = useNavigate()
  const toggleCollapsed = useShellStore((state) => state.toggleCollapsed)
  const toggleTheme = useThemeStore((state) => state.toggleTheme)
  const toggleSheet = useShortcutStore((state) => state.toggle)

  useEffect(() => {
    const closeSheet = (): void => useShortcutStore.getState().setOpen(false)

    const handleKeyDown = (event: KeyboardEvent): void => {
      const hit = matchShortcut(event, { implementedOnly: true })
      if (!hit) return
      switch (hit.def.id) {
        case 'nav': {
          const route = routeForNavCombo(hit.combo.code)
          if (!route) return
          event.preventDefault()
          closeSheet()
          navigate(route)
          return
        }
        case 'settings':
          event.preventDefault()
          closeSheet()
          navigate('/settings')
          return
        case 'about':
          event.preventDefault()
          closeSheet()
          navigate('/about')
          return
        case 'toggleSidebar':
          event.preventDefault()
          toggleCollapsed()
          return
        case 'toggleTheme':
          event.preventDefault()
          toggleTheme()
          return
        case 'shortcutSheet':
          event.preventDefault()
          toggleSheet()
          return
        default:
          return
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [navigate, toggleCollapsed, toggleSheet, toggleTheme])

  return (
    <div
      className="flex h-full w-full overflow-hidden bg-background text-foreground"
      data-app-shell
    >
      <Sidebar />
      <div className="relative flex min-w-0 flex-1 flex-col">
        <main className="min-h-0 flex-1 overflow-y-auto pt-toolbar">
          <Outlet />
        </main>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-toolbar z-10 h-4 scroll-edge-top"
        />
        <TopBar />
      </div>
      <ShortcutSheet />
      <LimitDialog />
      <FirstRunLanguageDialog />
    </div>
  )
}
