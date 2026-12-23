import { join } from 'node:path'
import { app, BrowserWindow } from 'electron'
import { APP_NAME, MIN_WINDOW_HEIGHT, MIN_WINDOW_WIDTH } from '@shared/constants'
import { IPC_CHANNELS } from '@shared/ipc'
import { getSetting } from '../services/settings'
import { getAppIconPath } from './appIcon'
import { syncFloatingWithMain } from './floating'
import { logger } from './logger'
import { hardenWebContents } from './security'
import { loadWindowState, saveWindowState, type PersistedWindowState } from './windowState'

let mainWindow: BrowserWindow | null = null
let quitting = false

export function getMainWindow(): BrowserWindow | null {
  return mainWindow
}

/** Called from `before-quit` so the close interceptor lets the app exit. */
export function markQuitting(): void {
  quitting = true
}

export function broadcastToAll(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(channel, payload)
  }
}

export function createMainWindow(options: { startHidden?: boolean } = {}): BrowserWindow {
  const state = loadWindowState()
  const window = new BrowserWindow({
    x: state.x,
    y: state.y,
    width: state.width,
    height: state.height,
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    show: false,
    title: APP_NAME,
    // Explicit icon so the taskbar and window chrome use the shipped artwork.
    icon: getAppIconPath(),
    // Frameless so the title bar and content share one background (S70/HIG).
    // Rounded corners are drawn by the renderer; no OS chrome seam.
    frame: false,
    transparent: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false,
    },
  })
  mainWindow = window
  window.removeMenu()

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  const isDev = !app.isPackaged && typeof devUrl === 'string' && devUrl.length > 0
  const prodIndexPath = join(__dirname, '../renderer/index.html')
  const allowedUrl = isDev && devUrl ? devUrl : `file:///${prodIndexPath.replace(/\\/g, '/')}`

  hardenWebContents(window.webContents, { isDev, allowedUrl })

  window.once('ready-to-show', () => {
    if (state.maximized) window.maximize()
    if (!options.startHidden) window.show()
  })

  if (isDev && devUrl) {
    void window.loadURL(devUrl)
  } else {
    void window.loadFile(prodIndexPath)
  }

  let saveTimer: NodeJS.Timeout | undefined
  const persistState = (): void => {
    if (window.isDestroyed()) return
    const bounds = window.getNormalBounds()
    const snapshot: PersistedWindowState = {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      maximized: window.isMaximized(),
    }
    saveWindowState(snapshot)
  }
  const schedulePersist = (): void => {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(persistState, 250)
  }

  window.on('resize', schedulePersist)
  window.on('move', schedulePersist)
  const broadcastMaximized = (): void => {
    if (!window.isDestroyed()) {
      broadcastToAll(IPC_CHANNELS.windowMaximizedChanged, window.isMaximized())
    }
  }
  window.on('maximize', () => {
    schedulePersist()
    broadcastMaximized()
  })
  window.on('unmaximize', () => {
    schedulePersist()
    broadcastMaximized()
  })
  window.on('show', () => syncFloatingWithMain(true))
  window.on('hide', () => syncFloatingWithMain(false))
  window.on('close', (event) => {
    if (saveTimer) clearTimeout(saveTimer)
    persistState()
    // S55: default closes the whole app (including the floating window);
    // "tray" only hides the main window and keeps the process alive.
    if (quitting) return
    if (getSetting('closeBehavior') === 'tray') {
      event.preventDefault()
      window.hide()
      return
    }
    // Prevent the window from disappearing while `app.quit()` tears down the
    // floating window and in-flight work; otherwise Electron can end up with a
    // live process and only the floating window left.
    event.preventDefault()
    app.quit()
  })
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null
  })

  window.webContents.on('render-process-gone', (_event, details) => {
    logger.error('renderer process gone', details)
  })
  window.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedUrl) => {
    logger.error('page failed to load', { errorCode, errorDescription, validatedUrl })
  })

  return window
}

export function showMainWindow(): void {
  const window = mainWindow && !mainWindow.isDestroyed() ? mainWindow : createMainWindow()
  if (window.isMinimized()) window.restore()
  if (!window.isVisible()) window.show()
  window.focus()
}
