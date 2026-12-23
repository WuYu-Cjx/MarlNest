/**
 * Shortcut table + matcher tests (S15). The table lives in src/lib/shortcuts
 * (pure TS, no React/DOM) and is imported here so the dispatcher and the
 * About page can never disagree with what the tests check.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  NAV_ROUTES,
  SHORTCUTS,
  matchShortcut,
  matchesCombo,
  routeForNavCombo,
  shortcutsByScope,
  type KeyEventLike,
} from '../../src/lib/shortcuts'

function key(code: string, modifiers: Partial<KeyEventLike> = {}): KeyEventLike {
  return {
    code,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    isComposing: false,
    ...modifiers,
  }
}

test('S15: every implemented shortcut has at least one combo and a label', () => {
  const implemented = SHORTCUTS.filter((item) => item.implemented)
  assert.equal(implemented.length, 11)
  for (const def of SHORTCUTS) {
    assert.ok(def.keys.length > 0, `${def.id} has no key label`)
    assert.ok(def.combos.length > 0, `${def.id} has no combos`)
  }
})

test('S15: matchesCombo requires exact modifier state', () => {
  const combo = { code: 'KeyB', ctrl: true }
  assert.equal(matchesCombo(key('KeyB', { ctrlKey: true }), combo), true)
  assert.equal(matchesCombo(key('KeyB', { ctrlKey: true, shiftKey: true }), combo), false)
  assert.equal(matchesCombo(key('KeyB'), combo), false)
  assert.equal(matchesCombo(key('KeyN', { ctrlKey: true }), combo), false)
})

test('S15: Ctrl+1..9 maps to the nine primary destinations in order', () => {
  assert.equal(NAV_ROUTES.length, 9)
  assert.equal(routeForNavCombo('Digit1'), '/')
  assert.equal(routeForNavCombo('Digit4'), '/tasks')
  assert.equal(routeForNavCombo('Digit9'), '/settings')
  assert.equal(routeForNavCombo('Digit0'), null)
  assert.equal(routeForNavCombo('KeyA'), null)

  const hit = matchShortcut(key('Digit7', { ctrlKey: true }), { implementedOnly: true })
  assert.equal(hit?.def.id, 'nav')
  assert.equal(routeForNavCombo(hit?.combo.code ?? ''), '/skills')
})

test('S15: implemented dispatcher shortcuts resolve; unimplemented ones are skipped', () => {
  assert.equal(
    matchShortcut(key('Comma', { ctrlKey: true }), { implementedOnly: true })?.def.id,
    'settings',
  )
  assert.equal(matchShortcut(key('F1'), { implementedOnly: true })?.def.id, 'about')
  assert.equal(
    matchShortcut(key('KeyB', { ctrlKey: true }), { implementedOnly: true })?.def.id,
    'toggleSidebar',
  )
  assert.equal(
    matchShortcut(key('KeyT', { ctrlKey: true, shiftKey: true }), { implementedOnly: true })?.def
      .id,
    'toggleTheme',
  )
  assert.equal(
    matchShortcut(key('Slash', { ctrlKey: true }), { implementedOnly: true })?.def.id,
    'shortcutSheet',
  )

  // Announced but not wired yet: listed in the sheet, never intercepted.
  assert.equal(matchShortcut(key('KeyK', { ctrlKey: true }), { implementedOnly: true }), null)
  assert.equal(matchShortcut(key('KeyK', { ctrlKey: true }))?.def.id, 'quickSwitch')
  assert.equal(
    matchShortcut(key('KeyF', { ctrlKey: true, shiftKey: true }), { implementedOnly: true }),
    null,
  )
  // Chat shortcuts are wired by ChatPage once a conversation page is open.
  assert.equal(matchShortcut(key('Enter'), { implementedOnly: true })?.def.id, 'send')
  assert.equal(matchShortcut(key('Escape'), { implementedOnly: true })?.def.id, 'pauseResume')
  assert.equal(
    matchShortcut(key('KeyN', { ctrlKey: true }), { implementedOnly: true })?.def.id,
    'newChat',
  )
  assert.equal(
    matchShortcut(key('Backspace', { ctrlKey: true, shiftKey: true }), { implementedOnly: true })
      ?.def.id,
    'cancelRun',
  )
})

test('S15: IME composition is ignored and unmodified keys do not match', () => {
  assert.equal(matchShortcut(key('KeyB', { ctrlKey: true, isComposing: true })), null)
  assert.equal(matchShortcut(key('KeyB')), null)
  assert.equal(matchShortcut(key('Digit1')), null)
})

test('S15: the sheet groups scopes in a fixed order and keeps all 16 entries', () => {
  const groups = shortcutsByScope()
  assert.deepEqual(
    groups.map((group) => group.scope),
    ['global', 'chat', 'team', 'hint'],
  )
  const total = groups.reduce((sum, group) => sum + group.items.length, 0)
  assert.equal(total, SHORTCUTS.length)
  assert.equal(total, 16)
})
