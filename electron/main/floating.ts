/**
 * Floating window owner (S52–S55).
 *
 * The floating renderer uses a separate preload with a narrow bridge; it is a
 * second BrowserWindow over the same renderer bundle, addressed by the
 * `/floating-mini` hash route. Bounds live in the `floatingBounds` setting so
 * they survive restarts and are shared with the settings UI.
 */
import { join } from 'node:path'
import { app, BrowserWindow, screen } from 'electron'
import {
  FLOATING_MIN_HEIGHT,
  FLOATING_MIN_WIDTH,
  clampFloatingOpacity,
  clampFloatingWidth,
  type FloatingBounds,
  type FloatingDisplayArea,
} from '@shared/floating'
import { getSetting, setSetting } from '../services/settings'
import { logger } from './logger'
import { hardenWebContents } from './security'
import {
  clampFloatingBounds,
  defaultFloatingBounds,
  parseFloatingBounds,
  snapFloatingBounds,
} from './floatingGeometry'

let floatingWindow: BrowserWindow | null = null
let persistTimer: NodeJS.Timeout | undefined
let displayListenerInstalled = false
let applying = false
let quitting = false

/** Subscribers notified only when the mini window's actual visibility flips. */
const visibilityListeners = new Set<() => void>()
let lastNotifiedVisible = false

export function onFloatingVisibilityChanged(listener: () => void): () => void {
  visibilityListeners.add(listener)
  return () => {
    visibilityListeners.delete(listener)
  }
}

function notifyVisibilityChanged(): void {
  const visible = isFloatingVisible()
  if (visible === lastNotifiedVisible) return
  lastNotifiedVisible = visible
  for (const listener of visibilityListeners) {
    try {
      listener()
    } catch (error) {
      logger.warn('floating visibility listener failed', error)
    }
  }
}

function displayAreas(): FloatingDisplayArea[] {
  return screen.getAllDisplays().map((display) => display.workArea)
}

function readBounds(): FloatingBounds | null {
  return parseFloatingBounds(getSetting('floatingBounds'))
}

function writeBounds(bounds: FloatingBounds): void {
  setSetting('floatingBounds', JSON.stringify(bounds))
  setSetting('floatingWidth', String(Math.round(bounds.width)))
}

function schedulePersist(window: BrowserWindow): void {
  if (persistTimer) clearTimeout(persistTimer)
  persistTimer = setTimeout(() => {
    persistTimer = undefined
    if (applying || window.isDestroyed()) return
    const { x, y, width, height } = window.getBounds()
    writeBounds({ x, y, width, height })
  }, 250)
}

function createWindow(): BrowserWindow {
  const areas = displayAreas()
  const area = screen.getPrimaryDisplay().workArea
  const saved = readBounds()
  const bounds = clampFloatingBounds(saved ?? defaultFloatingBounds(area), areas)
  const width = clampFloatingWidth(getSetting('floatingWidth'), area.width)
  bounds.width = Math.min(
    Math.max(width, FLOATING_MIN_WIDTH),
    Math.max(area.width, FLOATING_MIN_WIDTH),
  )
  bounds.height = Math.max(bounds.height, FLOATING_MIN_HEIGHT)

  const window = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: Math.min(bounds.height, Math.max(area.height, FLOATING_MIN_HEIGHT)),
    minWidth: FLOATING_MIN_WIDTH,
    minHeight: FLOATING_MIN_HEIGHT,
    // Same frameless, shadowless frame as the main window: the renderer draws
    // one shell with four identical rounded corners (S70/HIG consistency).
    frame: false,
    transparent: true,
    hasShadow: false,
    alwaysOnTop: getSetting('floatingAlwaysOnTop') !== '0',
    skipTaskbar: true,
    resizable: true,
    show: false,
    opacity: clampFloatingOpacity(getSetting('floatingOpacity')),
    backgroundColor: '#00000000',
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
  floatingWindow = window
  window.removeMenu()

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  const isDev = !app.isPackaged && typeof devUrl === 'string' && devUrl.length > 0
  const prodIndexPath = join(__dirname, '../renderer/index.html')
  const allowedUrl =
    isDev && devUrl
      ? `${devUrl}#/floating-mini`
      : `file:///${prodIndexPath.replace(/\\/g, '/')}#/floating-mini`
  hardenWebContents(window.webContents, { isDev, allowedUrl })

  if (isDev && devUrl) void window.loadURL(`${devUrl}#/floating-mini`)
  else void window.loadFile(prodIndexPath, { hash: '/floating-mini' })

  const onMoved = (): void => schedulePersist(window)
  const onResized = (): void => schedulePersist(window)
  window.on('moved', onMoved)
  window.on('resized', onResized)
  window.on('close', (event) => {
    if (persistTimer) clearTimeout(persistTimer)
    persistTimer = undefined
    if (quitting || window.isDestroyed() || !app.isReady()) return
    if (getSetting('floatingEnabled') === '0') return
    // Keep the setting authoritative: closing the mini window disables it.
    event.preventDefault()
    setSetting('floatingEnabled', '0')
    if (!window.isDestroyed()) window.hide()
  })
  window.on('closed', () => {
    if (floatingWindow === window) floatingWindow = null
  })
  window.webContents.on('render-process-gone', (_event, details) => {
    logger.error('floating renderer process gone', details)
  })
  window.webContents.on('did-fail-load', (_event, code, description, url) => {
    logger.error('floating page failed to load', { code, description, url })
  })
  return window
}

function applyFloatingSettings(): void {
  const window = floatingWindow
  if (!window || window.isDestroyed()) return
  applying = true
  try {
    window.setOpacity(clampFloatingOpacity(getSetting('floatingOpacity')))
    window.setAlwaysOnTop(getSetting('floatingAlwaysOnTop') !== '0', 'floating')

    const areas = displayAreas()
    const saved = readBounds()
    const current = window.getBounds()
    const base = saved ?? { ...current }
    const width = clampFloatingWidth(getSetting('floatingWidth'), areas[0]?.width)
    const clamped = clampFloatingBounds({ ...base, width, height: current.height }, areas)
    const area = areas.find(
      (item) =>
        clamped.x >= item.x &&
        clamped.y >= item.y &&
        clamped.x < item.x + item.width &&
        clamped.y < item.y + item.height,
    )
    const next =
      getSetting('floatingSnapEdges') === '0' || !area ? clamped : snapFloatingBounds(clamped, area)
    const normalized = clampFloatingBounds(next, areas)
    if (
      normalized.x !== current.x ||
      normalized.y !== current.y ||
      normalized.width !== current.width ||
      normalized.height !== current.height
    ) {
      window.setBounds(normalized)
    }
    writeBounds(normalized)
  } finally {
    applying = false
  }
}

/** Create/show or destroy the floating window to match `floatingEnabled`. */
export function syncFloatingWindow(): void {
  if (getSetting('floatingEnabled') !== '1') {
    destroyFloatingWindow()
    return
  }
  const window = floatingWindow && !floatingWindow.isDestroyed() ? floatingWindow : createWindow()
  floatingWindow = window
  applyFloatingSettings()
  if (!window.isVisible()) window.show()
  notifyVisibilityChanged()
}

export function showFloatingWindow(): void {
  if (getSetting('floatingEnabled') !== '1') setSetting('floatingEnabled', '1')
  else syncFloatingWindow()
  const window = floatingWindow
  if (!window || window.isDestroyed()) return
  if (window.isMinimized()) window.restore()
  if (!window.isVisible()) window.show()
  window.focus()
  notifyVisibilityChanged()
}

export function hideFloatingWindow(): void {
  if (floatingWindow && !floatingWindow.isDestroyed()) floatingWindow.hide()
  notifyVisibilityChanged()
}

export function destroyFloatingWindow(): void {
  if (persistTimer) clearTimeout(persistTimer)
  persistTimer = undefined
  const window = floatingWindow
  floatingWindow = null
  if (window && !window.isDestroyed()) window.destroy()
  notifyVisibilityChanged()
}

export function isFloatingVisible(): boolean {
  return Boolean(floatingWindow && !floatingWindow.isDestroyed() && floatingWindow.isVisible())
}

/** Called from `before-quit` so the mini window's close interceptor stands down. */
export function markFloatingQuitting(): void {
  quitting = true
}

/** Called by the main window's show/hide handlers for `floatingFollowMainHidden`. */
export function syncFloatingWithMain(visible: boolean): void {
  if (getSetting('floatingFollowMainHidden') !== '1') return
  if (getSetting('floatingEnabled') !== '1') return
  if (visible) showFloatingWindow()
  else hideFloatingWindow()
}

/** Register display listeners once, after the app and screen are ready. */
export function initFloatingWindow(): void {
  if (displayListenerInstalled) return
  displayListenerInstalled = true
  const reflow = (): void => {
    if (!floatingWindow || floatingWindow.isDestroyed()) return
    applyFloatingSettings()
  }
  screen.on('display-metrics-changed', reflow)
  screen.on('display-added', reflow)
  screen.on('display-removed', reflow)
}
