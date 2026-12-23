import { create } from 'zustand'
import { settingsBridge } from '@/lib/bridges'
import { unwrap } from '@/lib/ipc'

const SETTING_KEY = 'sidebarCollapsed'

interface ShellState {
  /** Icons-only sidebar. The settings table is the source of truth. */
  collapsed: boolean
  /** User-initiated: applies immediately and persists. */
  toggleCollapsed: () => void
  setCollapsed: (collapsed: boolean) => void
  /** Applied from the settings store/broadcast — never writes back. */
  applyFromSettings: (value: string | undefined) => void
}

function parseCollapsed(value: string | undefined): boolean | null {
  return value === '1' ? true : value === '0' ? false : null
}

/** Set once the user takes control, so a late initial read can't undo a click. */
let userTouched = false

function persist(collapsed: boolean): void {
  const bridge = settingsBridge()
  if (!bridge) return
  void unwrap(bridge.set(SETTING_KEY, collapsed ? '1' : '0')).catch(() => {
    // Keep the applied value; the next launch re-syncs from the stored one.
  })
}

export const useShellStore = create<ShellState>((set, get) => ({
  collapsed: false,

  toggleCollapsed: () => {
    userTouched = true
    const next = !get().collapsed
    set({ collapsed: next })
    persist(next)
  },

  setCollapsed: (collapsed) => {
    userTouched = true
    if (get().collapsed === collapsed) return
    set({ collapsed })
    persist(collapsed)
  },

  applyFromSettings: (value) => {
    const next = parseCollapsed(value)
    if (next === null || next === get().collapsed) return
    set({ collapsed: next })
  },
}))

/** Loads the persisted sidebar state and follows settings broadcasts. */
export function initShell(): void {
  const settings = settingsBridge()
  if (!settings) return
  void unwrap(settings.getAll())
    .then((all) => {
      if (!userTouched) useShellStore.getState().applyFromSettings(all[SETTING_KEY])
    })
    .catch(() => undefined)
  settings.onChanged((change) => {
    if (change.key === SETTING_KEY) {
      useShellStore.getState().applyFromSettings(change.value)
    }
  })
}
