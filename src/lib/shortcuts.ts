/**
 * Keyboard shortcut table + matcher (S15). Single source of truth for the
 * About page table, the quick-reference sheet and the AppShell dispatcher.
 *
 * Matching uses `KeyboardEvent.code` (physical key) and exact modifier state
 * so shortcuts do not fire with extra modifiers held, and are independent of
 * the active keyboard layout. Pure — unit-tested from Electron.
 */
export type ShortcutScope = 'global' | 'chat' | 'team' | 'hint'

export type ShortcutId =
  | 'nav'
  | 'settings'
  | 'about'
  | 'toggleSidebar'
  | 'toggleFloating'
  | 'toggleTheme'
  | 'quickSwitch'
  | 'send'
  | 'newline'
  | 'pauseResume'
  | 'cancelRun'
  | 'newChat'
  | 'newTeam'
  | 'newTask'
  | 'summarizeNow'
  | 'shortcutSheet'

export interface KeyCombo {
  code: string
  ctrl?: boolean
  shift?: boolean
  alt?: boolean
  meta?: boolean
}

export interface ShortcutDef {
  id: ShortcutId
  scope: ShortcutScope
  /** Display label split on " + " into keycaps. */
  keys: string
  combos: KeyCombo[]
  implemented: boolean
}

/** Ctrl+1..9 order (PLAN 5.11). */
export const NAV_ROUTES = [
  '/',
  '/chat',
  '/team',
  '/tasks',
  '/members',
  '/providers',
  '/skills',
  '/floating',
  '/settings',
] as const

const NAV_COMBOS: KeyCombo[] = NAV_ROUTES.map((_, index) => ({
  code: `Digit${index + 1}`,
  ctrl: true,
}))

export const SHORTCUTS: readonly ShortcutDef[] = [
  // Global
  { id: 'nav', scope: 'global', keys: 'Ctrl + 1…9', combos: NAV_COMBOS, implemented: true },
  {
    id: 'settings',
    scope: 'global',
    keys: 'Ctrl + ,',
    combos: [{ code: 'Comma', ctrl: true }],
    implemented: true,
  },
  { id: 'about', scope: 'global', keys: 'F1', combos: [{ code: 'F1' }], implemented: true },
  {
    id: 'toggleSidebar',
    scope: 'global',
    keys: 'Ctrl + B',
    combos: [{ code: 'KeyB', ctrl: true }],
    implemented: true,
  },
  {
    id: 'toggleFloating',
    scope: 'global',
    keys: 'Ctrl + Shift + F',
    combos: [{ code: 'KeyF', ctrl: true, shift: true }],
    implemented: false,
  },
  {
    id: 'toggleTheme',
    scope: 'global',
    keys: 'Ctrl + Shift + T',
    combos: [{ code: 'KeyT', ctrl: true, shift: true }],
    implemented: true,
  },
  {
    id: 'quickSwitch',
    scope: 'global',
    keys: 'Ctrl + K',
    combos: [{ code: 'KeyK', ctrl: true }],
    implemented: false,
  },
  // Chat (composer / run control — arrives with E/F phases)
  { id: 'send', scope: 'chat', keys: 'Enter', combos: [{ code: 'Enter' }], implemented: true },
  {
    id: 'newline',
    scope: 'chat',
    keys: 'Shift + Enter',
    combos: [{ code: 'Enter', shift: true }],
    implemented: true,
  },
  {
    id: 'pauseResume',
    scope: 'chat',
    keys: 'Esc',
    combos: [{ code: 'Escape' }],
    implemented: true,
  },
  {
    id: 'cancelRun',
    scope: 'chat',
    keys: 'Ctrl + Shift + Backspace',
    combos: [{ code: 'Backspace', ctrl: true, shift: true }],
    implemented: true,
  },
  {
    id: 'newChat',
    scope: 'chat',
    keys: 'Ctrl + N',
    combos: [{ code: 'KeyN', ctrl: true }],
    implemented: true,
  },
  // Team
  {
    id: 'newTeam',
    scope: 'team',
    keys: 'Ctrl + Shift + N',
    combos: [{ code: 'KeyN', ctrl: true, shift: true }],
    implemented: false,
  },
  {
    id: 'newTask',
    scope: 'team',
    keys: 'Ctrl + L',
    combos: [{ code: 'KeyL', ctrl: true }],
    implemented: false,
  },
  {
    id: 'summarizeNow',
    scope: 'team',
    keys: 'Ctrl + Shift + Enter',
    combos: [{ code: 'Enter', ctrl: true, shift: true }],
    implemented: false,
  },
  // Hint
  {
    id: 'shortcutSheet',
    scope: 'hint',
    keys: 'Ctrl + /',
    combos: [{ code: 'Slash', ctrl: true }],
    implemented: true,
  },
]

export interface KeyEventLike {
  code: string
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
  metaKey: boolean
  isComposing?: boolean
}

export function matchesCombo(event: KeyEventLike, combo: KeyCombo): boolean {
  return (
    event.code === combo.code &&
    event.ctrlKey === Boolean(combo.ctrl) &&
    event.shiftKey === Boolean(combo.shift) &&
    event.altKey === Boolean(combo.alt) &&
    event.metaKey === Boolean(combo.meta)
  )
}

export interface ShortcutHit {
  def: ShortcutDef
  combo: KeyCombo
}

export function matchShortcut(
  event: KeyEventLike,
  options: { implementedOnly?: boolean } = {},
): ShortcutHit | null {
  if (event.isComposing) return null
  for (const def of SHORTCUTS) {
    if (options.implementedOnly && !def.implemented) continue
    for (const combo of def.combos) {
      if (matchesCombo(event, combo)) return { def, combo }
    }
  }
  return null
}

/** Route for a `Ctrl + Digit1..9` combo, or null. */
export function routeForNavCombo(code: string): string | null {
  const match = /^Digit([1-9])$/.exec(code)
  if (!match?.[1]) return null
  return NAV_ROUTES[Number(match[1]) - 1] ?? null
}

/** Group the table by scope in display order. */
export function shortcutsByScope(): Array<{ scope: ShortcutScope; items: ShortcutDef[] }> {
  const order: ShortcutScope[] = ['global', 'chat', 'team', 'hint']
  return order.map((scope) => ({
    scope,
    items: SHORTCUTS.filter((item) => item.scope === scope),
  }))
}
