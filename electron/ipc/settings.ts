import { IPC_CHANNELS } from '@shared/ipc'
import { SETTINGS_DEFAULTS } from '@shared/defaults'
import { AppError } from '../services/errors'
import { getAllSettings, getSetting, resetSetting, setSetting } from '../services/settings'
import { registerHandler } from './handle'
import { assertString } from './result'

const MAX_VALUE_LENGTH = 8192

function assertKnownKey(value: unknown): string {
  const key = assertString(value, 'key')
  if (!Object.prototype.hasOwnProperty.call(SETTINGS_DEFAULTS, key)) {
    throw new AppError('UNKNOWN_SETTING', `unknown setting key: ${key}`)
  }
  return key
}

function assertValue(value: unknown): string {
  const text = assertString(value, 'value')
  if (text.length > MAX_VALUE_LENGTH) {
    throw new AppError('INVALID_ARGUMENT', 'setting value is too long')
  }
  return text
}

export function registerSettingsIpc(): void {
  registerHandler(IPC_CHANNELS.settingsGet, (key) => getSetting(assertKnownKey(key)))

  registerHandler(IPC_CHANNELS.settingsGetAll, () => getAllSettings())

  registerHandler(IPC_CHANNELS.settingsSet, (key, value) => {
    setSetting(assertKnownKey(key), assertValue(value))
  })

  registerHandler(IPC_CHANNELS.settingsReset, (key) => {
    resetSetting(assertKnownKey(key))
  })
}
