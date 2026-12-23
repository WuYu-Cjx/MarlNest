/**
 * Tray owner (S15/S52/S55). Present whenever the app must stay alive without a
 * visible main window: `closeBehavior = 'tray'` or an enabled floating window.
 * Menu: show main window, show floating window, quit.
 */
import { app, Menu, Tray, type MenuItemConstructorOptions } from 'electron'
import { APP_NAME } from '@shared/constants'
import { trayLabels } from '@shared/trayLabels'
import { getSetting } from '../services/settings'
import { buildTrayImage } from './appIcon'
import {
  hideFloatingWindow,
  isFloatingVisible,
  onFloatingVisibilityChanged,
  showFloatingWindow,
} from './floating'
import { logger } from './logger'
import { showMainWindow } from './window'

let tray: Tray | null = null

/** The floating item is a toggle: its label reflects the live window state. */
export function buildTrayTemplate(
  floatingVisible = isFloatingVisible(),
): MenuItemConstructorOptions[] {
  const labels = trayLabels(getSetting('language'))
  return [
    {
      label: labels.showMain,
      click: () => showMainWindow(),
    },
    {
      label: floatingVisible ? labels.hideFloating : labels.showFloating,
      click: () => {
        if (isFloatingVisible()) hideFloatingWindow()
        else showFloatingWindow()
      },
    },
    { type: 'separator' },
    {
      label: labels.quit,
      click: () => app.quit(),
    },
  ]
}

function buildContextMenu(): Menu {
  return Menu.buildFromTemplate(buildTrayTemplate())
}

/** Rebuild the menu so a shown mini window reads "close floating window". */
export function refreshTrayMenu(): void {
  if (!tray || tray.isDestroyed()) return
  tray.setContextMenu(buildContextMenu())
}

onFloatingVisibilityChanged(() => refreshTrayMenu())

export function isTrayRequired(): boolean {
  return getSetting('closeBehavior') === 'tray' || getSetting('floatingEnabled') === '1'
}

export function ensureTray(): Tray | null {
  if (tray && !tray.isDestroyed()) {
    tray.setContextMenu(buildContextMenu())
    tray.setToolTip(APP_NAME)
    return tray
  }
  try {
    tray = new Tray(buildTrayImage())
    tray.setToolTip(APP_NAME)
    tray.setContextMenu(buildContextMenu())
    tray.on('click', () => showMainWindow())
    tray.on('double-click', () => showMainWindow())
    return tray
  } catch (error) {
    logger.warn('failed to create tray icon', error)
    tray = null
    return null
  }
}

export function destroyTray(): void {
  if (tray && !tray.isDestroyed()) tray.destroy()
  tray = null
}

/** Create or destroy the tray so it matches the current settings. */
export function syncTray(): void {
  if (isTrayRequired()) ensureTray()
  else destroyTray()
}

export function isTrayVisible(): boolean {
  return tray !== null && !tray.isDestroyed()
}
