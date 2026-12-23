import { create } from 'zustand'
import {
  DEFAULT_FONT_SCALE,
  DEFAULT_SYSTEM_THEME,
  DEFAULT_THEME_PREFERENCE,
  FONT_SCALES,
  THEME_PREFERENCES,
  type FontScale,
  type ResolvedTheme,
  type ThemePreference,
} from '@shared/constants'
import { settingsBridge, themeBridge } from '@/lib/bridges'
import { unwrap } from '@/lib/ipc'

/**
 * Theme + font scale (S13). The `settings` table is the source of truth:
 * `theme` and `fontScale` are persisted on every change and re-applied when
 * the main process broadcasts a settings change (e.g. from another window).
 */
interface ThemeState {
  preference: ThemePreference
  resolved: ResolvedTheme
  systemTheme: ResolvedTheme
  fontScale: FontScale
  /** User-initiated: applies immediately and persists. */
  setPreference: (preference: ThemePreference) => void
  setFontScale: (fontScale: FontScale) => void
  /** Toggles between light and dark (from the current resolved theme) and persists. */
  toggleTheme: () => void
  setSystemTheme: (theme: ResolvedTheme) => void
  /** Applied from the settings store/broadcast — never writes back. */
  applyFromSettings: (values: { theme?: string; fontScale?: string }) => void
}

function resolveTheme(preference: ThemePreference, systemTheme: ResolvedTheme): ResolvedTheme {
  return preference === 'system' ? systemTheme : preference
}

function parsePreference(value: string | undefined): ThemePreference | null {
  return (THEME_PREFERENCES as readonly string[]).includes(value ?? '')
    ? (value as ThemePreference)
    : null
}

function parseFontScale(value: string | undefined): FontScale | null {
  return (FONT_SCALES as readonly string[]).includes(value ?? '') ? (value as FontScale) : null
}

function applyToDocument(state: {
  preference: ThemePreference
  resolved: ResolvedTheme
  fontScale: FontScale
}): void {
  const root = document.documentElement
  root.dataset.theme = state.preference
  root.dataset.resolvedTheme = state.resolved
  root.dataset.fontScale = state.fontScale
}

function persist(key: 'theme' | 'fontScale', value: string): void {
  const bridge = settingsBridge()
  if (!bridge) return
  void unwrap(bridge.set(key, value)).catch(() => {
    // Keep the applied value; the next launch re-syncs from the stored one.
  })
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  preference: DEFAULT_THEME_PREFERENCE,
  resolved: DEFAULT_THEME_PREFERENCE === 'light' ? 'light' : 'dark',
  systemTheme: DEFAULT_SYSTEM_THEME,
  fontScale: DEFAULT_FONT_SCALE,

  setPreference: (preference) => {
    const state = get()
    const resolved = resolveTheme(preference, state.systemTheme)
    applyToDocument({ preference, resolved, fontScale: state.fontScale })
    set({ preference, resolved })
    persist('theme', preference)
  },

  setFontScale: (fontScale) => {
    const state = get()
    applyToDocument({ preference: state.preference, resolved: state.resolved, fontScale })
    set({ fontScale })
    persist('fontScale', fontScale)
  },

  toggleTheme: () => {
    const state = get()
    const next: ThemePreference = state.resolved === 'dark' ? 'light' : 'dark'
    state.setPreference(next)
  },

  setSystemTheme: (systemTheme) => {
    const state = get()
    const resolved = resolveTheme(state.preference, systemTheme)
    applyToDocument({ preference: state.preference, resolved, fontScale: state.fontScale })
    set({ systemTheme, resolved })
  },

  applyFromSettings: (values) => {
    const state = get()
    const preference = parsePreference(values.theme) ?? state.preference
    const fontScale = parseFontScale(values.fontScale) ?? state.fontScale
    const resolved = resolveTheme(preference, state.systemTheme)
    if (
      preference === state.preference &&
      fontScale === state.fontScale &&
      resolved === state.resolved
    ) {
      return
    }
    applyToDocument({ preference, resolved, fontScale })
    set({ preference, fontScale, resolved })
  },
}))

/**
 * Applies default tokens immediately, subscribes to OS theme broadcasts and
 * keeps the store in sync with the persisted `theme` / `fontScale` settings.
 */
export function initTheme(): void {
  applyToDocument(useThemeStore.getState())

  const theme = themeBridge()
  if (theme) {
    void unwrap(theme.getSystemTheme())
      .then((value) => useThemeStore.getState().setSystemTheme(value))
      .catch(() => undefined)
    theme.onSystemThemeChanged((value) => {
      useThemeStore.getState().setSystemTheme(value)
    })
  } else {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    useThemeStore.getState().setSystemTheme(media.matches ? 'dark' : 'light')
    media.addEventListener('change', (event) => {
      useThemeStore.getState().setSystemTheme(event.matches ? 'dark' : 'light')
    })
  }

  const settings = settingsBridge()
  if (!settings) return
  void unwrap(settings.getAll())
    .then((all) => {
      useThemeStore.getState().applyFromSettings({ theme: all.theme, fontScale: all.fontScale })
    })
    .catch(() => undefined)
  settings.onChanged((change) => {
    if (change.key === 'theme') {
      useThemeStore.getState().applyFromSettings({ theme: change.value })
    } else if (change.key === 'fontScale') {
      useThemeStore.getState().applyFromSettings({ fontScale: change.value })
    }
  })
}
