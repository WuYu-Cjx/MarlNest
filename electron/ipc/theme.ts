import { nativeTheme } from 'electron'
import { IPC_CHANNELS } from '@shared/ipc'
import type { ResolvedTheme } from '@shared/constants'
import { registerHandler } from './handle'

export function currentSystemTheme(): ResolvedTheme {
  return nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
}

export function registerThemeIpc(): void {
  registerHandler(IPC_CHANNELS.themeGetSystem, () => currentSystemTheme())
}
