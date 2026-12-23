import { app, shell } from 'electron'
import { APP_NAME } from '@shared/constants'
import { IPC_CHANNELS, type AppInfo } from '@shared/ipc'
import { APP_PATHS } from '../main/paths'
import { getMainWindow } from '../main/window'
import { AppError } from '../services/errors'
import { registerHandler } from './handle'

async function openDirectory(path: string): Promise<void> {
  const failure = await shell.openPath(path)
  if (failure) throw new AppError('OPEN_FAILED', failure)
}

export function registerAppIpc(): void {
  registerHandler(IPC_CHANNELS.appGetInfo, (): AppInfo => ({
    name: APP_NAME,
    version: app.getVersion(),
    electron: process.versions.electron ?? '',
    chrome: process.versions.chrome ?? '',
    node: process.versions.node ?? '',
    platform: process.platform,
    windowsStore: process.windowsStore === true,
    dataDir: APP_PATHS.userData,
    logsDir: APP_PATHS.logs,
  }))

  registerHandler(IPC_CHANNELS.appOpenDataDir, () => openDirectory(APP_PATHS.userData))
  registerHandler(IPC_CHANNELS.appOpenLogsDir, () => openDirectory(APP_PATHS.logs))

  // Frameless window chrome: real native actions, never a fake close.
  registerHandler(IPC_CHANNELS.windowMinimize, () => {
    getMainWindow()?.minimize()
  })
  registerHandler(IPC_CHANNELS.windowMaximize, () => {
    const window = getMainWindow()
    if (!window) return
    if (window.isMaximized()) window.unmaximize()
    else window.maximize()
  })
  registerHandler(IPC_CHANNELS.windowClose, () => {
    getMainWindow()?.close()
  })
  registerHandler(IPC_CHANNELS.windowIsMaximized, () => Boolean(getMainWindow()?.isMaximized()))
}
