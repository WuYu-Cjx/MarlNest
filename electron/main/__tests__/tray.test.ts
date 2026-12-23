/**
 * S55: tray presence follows close behavior and the floating-window switch.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { trayLabels } from '@shared/trayLabels'
import { openDatabase } from '../../services/db'
import { createRepositories } from '../../services/db/repositories'
import { initSettingsServiceWithRepo, setSetting } from '../../services/settings'
import { buildTrayTemplate, isTrayRequired } from '../tray'

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'marl-tray-'))
  const db = openDatabase(join(dir, 'test.db'))
  const repos = createRepositories(db)
  initSettingsServiceWithRepo(repos.settings)
  return { dir, db }
}

test('S55: tray appears for tray close behavior or an enabled floating window', () => {
  const ctx = setup()
  try {
    setSetting('closeBehavior', 'quit')
    setSetting('floatingEnabled', '0')
    assert.equal(isTrayRequired(), false)

    setSetting('floatingEnabled', '1')
    assert.equal(isTrayRequired(), true)

    setSetting('floatingEnabled', '0')
    setSetting('closeBehavior', 'tray')
    assert.equal(isTrayRequired(), true)
  } finally {
    ctx.db.close()
    rmSync(ctx.dir, { recursive: true, force: true })
  }
})

test('S53: tray menu labels resolve by language and include the floating action', () => {
  const zh = trayLabels('zh-CN')
  const en = trayLabels('en')
  assert.equal(zh.showFloating, '显示悬浮窗')
  assert.equal(zh.hideFloating, '关闭悬浮窗')
  assert.equal(en.showFloating, 'Show floating window')
  assert.equal(en.hideFloating, 'Hide floating window')
  assert.equal(zh.showMain, '显示主窗口')
  assert.equal(en.quit, 'Quit')
})

test('S55: tray floating item flips to close while the mini window is visible', () => {
  const ctx = setup()
  try {
    setSetting('language', 'zh-CN')
    const hidden = buildTrayTemplate(false)
    const shown = buildTrayTemplate(true)
    assert.equal(hidden[1]?.label, '显示悬浮窗')
    assert.equal(shown[1]?.label, '关闭悬浮窗')

    setSetting('language', 'en')
    assert.equal(buildTrayTemplate(false)[1]?.label, 'Show floating window')
    assert.equal(buildTrayTemplate(true)[1]?.label, 'Hide floating window')
  } finally {
    ctx.db.close()
    rmSync(ctx.dir, { recursive: true, force: true })
  }
})
