/**
 * Launch-at-login (S15). `settings.autoStart` is the source of truth; the
 * settings service notifies this module on change and startup re-applies it.
 *
 * Packaged builds register `Marl.exe --hidden` so login starts quietly; in
 * development the Electron binary with the app path is registered instead so
 * the toggle can still be verified from `npm run dev`.
 */
import { app, type Settings } from 'electron'
import { logger } from '../main/logger'
import { getSetting } from './settings'

export const AUTO_START_FLAG = '--hidden'

function buildLoginOptions(enabled: boolean): Settings {
  const args = app.isPackaged ? [AUTO_START_FLAG] : [app.getAppPath(), AUTO_START_FLAG]
  return { openAtLogin: enabled, path: process.execPath, args }
}

/** Apply the OS login item and return the state the OS reports back. */
export function applyAutoStart(enabled: boolean): boolean {
  try {
    const options = buildLoginOptions(enabled)
    app.setLoginItemSettings(options)
    const state = app.getLoginItemSettings({
      path: options.path,
      args: options.args,
    })
    if (state.openAtLogin !== enabled) {
      logger.warn('auto start state mismatch after update', {
        expected: enabled,
        actual: state.openAtLogin,
      })
    }
    return state.openAtLogin
  } catch (error) {
    logger.warn('failed to update auto start', error)
    return false
  }
}

export function syncAutoStartFromSetting(): void {
  applyAutoStart(getSetting('autoStart') === '1')
}
