import { app, BrowserWindow, dialog, nativeTheme } from 'electron'
import { APP_ID } from '@shared/constants'
import { IPC_CHANNELS } from '@shared/ipc'
import { registerIpc } from '../ipc'
import { currentSystemTheme } from '../ipc/theme'
import { syncAutoStartFromSetting } from '../services/autoStart'
import { closeDb, getDb, initDb } from '../services/db'
import { getAttachmentService, initAttachmentService } from '../services/attachment'
import { initChatService } from '../services/chat'
import { initConversationService } from '../services/conversation'
import { getLlmService, initLlmService } from '../services/llm'
import { initProviderService } from '../services/providers'
import { initMemoryService, getMemoryService } from '../services/memory'
import { getProactiveServiceOrNull, initProactiveService } from '../services/proactive'
import { initCleanupService } from '../services/cleanup'
import { initRosterService } from '../services/roster'
import { initSkillService } from '../services/skills'
import { initTeamService } from '../services/team'
import { getUsageService, initUsageService } from '../services/usage'
import { getDashboardService, initDashboardService } from '../services/dashboard'
import { getSetting, initSettingsService, onSettingChanged } from '../services/settings'
import { installErrorHandlers } from './errors'
import { initLogger, logger } from './logger'
import { APP_PATHS } from './paths'
import { applySessionSecurity, registerAppProtocol, registerAppScheme } from './security'
import { destroyTray, isTrayRequired, syncTray } from './tray'
import {
  destroyFloatingWindow,
  initFloatingWindow,
  markFloatingQuitting,
  syncFloatingWindow,
} from './floating'
import {
  broadcastToAll,
  createMainWindow,
  getMainWindow,
  markQuitting,
  showMainWindow,
} from './window'

registerAppScheme()
installErrorHandlers()

const gotSingleInstanceLock = app.requestSingleInstanceLock()

if (!gotSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const window = getMainWindow()
    if (window) {
      if (window.isMinimized()) window.restore()
      if (!window.isVisible()) window.show()
      window.focus()
      return
    }
    showMainWindow()
  })

  app
    .whenReady()
    .then(() => {
      app.setAppUserModelId(APP_ID)
      initLogger()
      initDb(APP_PATHS.db)
      initSettingsService(getDb())
      initDashboardService(getDb())
      initProviderService(getDb())
      initLlmService(getDb())
      initUsageService(getDb())
      initMemoryService(getDb(), getLlmService(), getUsageService())
      initAttachmentService(getDb())
      initRosterService(getDb())
      initSkillService(getDb())
      initConversationService(getDb())
      initChatService(
        getDb(),
        getLlmService(),
        getAttachmentService(),
        getDashboardService(),
        getMemoryService(),
      )
      initTeamService(
        getDb(),
        getLlmService(),
        getAttachmentService(),
        getMemoryService(),
        getDashboardService(),
      )
      initProactiveService(
        getDb(),
        getLlmService(),
        getUsageService(),
        getMemoryService(),
        getDashboardService(),
      )
      initCleanupService(getDb(), getAttachmentService())
      logger.info('app ready', {
        version: app.getVersion(),
        electron: process.versions.electron,
        chrome: process.versions.chrome,
        node: process.versions.node,
        userData: APP_PATHS.userData,
      })

      registerAppProtocol()
      applySessionSecurity(!app.isPackaged)
      registerIpc()

      // S15: apply login item + tray from persisted settings before the window exists.
      syncAutoStartFromSetting()
      const startHidden =
        process.argv.includes('--hidden') && getSetting('closeBehavior') === 'tray'
      createMainWindow({ startHidden })
      syncTray()
      initFloatingWindow()
      syncFloatingWindow()

      onSettingChanged((key) => {
        if (key === 'autoStart') syncAutoStartFromSetting()
        if (key === 'closeBehavior' || key === 'language' || key === 'floatingEnabled') syncTray()
        if (key.startsWith('floating')) syncFloatingWindow()
      })

      nativeTheme.on('updated', () => {
        broadcastToAll(IPC_CHANNELS.themeSystemChanged, currentSystemTheme())
      })

      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
        else showMainWindow()
      })
    })
    .catch((error: unknown) => {
      logger.error('failed during app bootstrap', error)
      try {
        dialog.showErrorBox('Marl 启动失败', `初始化失败，详情已写入日志：${APP_PATHS.logs}`)
      } catch {
        // ignore
      }
      app.quit()
    })

  app.on('window-all-closed', () => {
    // Tray/floating modes keep the process alive even when no window is open.
    if (process.platform !== 'darwin' && !isTrayRequired()) app.quit()
  })

  app.on('before-quit', () => {
    markQuitting()
    markFloatingQuitting()
    logger.info('app quitting')
    getProactiveServiceOrNull()?.stop()
    destroyFloatingWindow()
    destroyTray()
    closeDb()
  })
}
