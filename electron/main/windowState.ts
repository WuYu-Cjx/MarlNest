import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { screen, type Rectangle } from 'electron'
import {
  DEFAULT_WINDOW_HEIGHT,
  DEFAULT_WINDOW_WIDTH,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
} from '@shared/constants'
import { APP_PATHS } from './paths'
import { logger } from './logger'

export interface PersistedWindowState {
  x: number
  y: number
  width: number
  height: number
  maximized: boolean
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function centeredOnPrimary(
  width: number,
  height: number,
  maximized: boolean,
): PersistedWindowState {
  const area = screen.getPrimaryDisplay().workArea
  const safeWidth = Math.min(
    Math.max(width, MIN_WINDOW_WIDTH),
    Math.max(area.width, MIN_WINDOW_WIDTH),
  )
  const safeHeight = Math.min(
    Math.max(height, MIN_WINDOW_HEIGHT),
    Math.max(area.height, MIN_WINDOW_HEIGHT),
  )
  return {
    x: Math.round(area.x + (area.width - safeWidth) / 2),
    y: Math.round(area.y + (area.height - safeHeight) / 2),
    width: safeWidth,
    height: safeHeight,
    maximized,
  }
}

function overlapsEnough(bounds: Rectangle, area: Rectangle): boolean {
  const overlapX =
    Math.min(bounds.x + bounds.width, area.x + area.width) - Math.max(bounds.x, area.x)
  const overlapY =
    Math.min(bounds.y + bounds.height, area.y + area.height) - Math.max(bounds.y, area.y)
  return overlapX >= 100 && overlapY >= 100
}

function clampToDisplays(state: PersistedWindowState): PersistedWindowState {
  const displays = screen.getAllDisplays()
  const host = displays.find((display) => overlapsEnough(state, display.workArea))
  if (!host) return centeredOnPrimary(state.width, state.height, state.maximized)

  const area = host.workArea
  const width = Math.min(
    Math.max(state.width, MIN_WINDOW_WIDTH),
    Math.max(area.width, MIN_WINDOW_WIDTH),
  )
  const height = Math.min(
    Math.max(state.height, MIN_WINDOW_HEIGHT),
    Math.max(area.height, MIN_WINDOW_HEIGHT),
  )
  const x = Math.min(Math.max(state.x, area.x), area.x + Math.max(area.width - width, 0))
  const y = Math.min(Math.max(state.y, area.y), area.y + Math.max(area.height - height, 0))
  return { x, y, width, height, maximized: state.maximized }
}

export function loadWindowState(): PersistedWindowState {
  try {
    const raw = readFileSync(APP_PATHS.windowState, 'utf8')
    const parsed: unknown = JSON.parse(raw)
    if (parsed && typeof parsed === 'object') {
      const record = parsed as Record<string, unknown>
      const { x, y, width, height, maximized } = record
      if (
        isFiniteNumber(x) &&
        isFiniteNumber(y) &&
        isFiniteNumber(width) &&
        isFiniteNumber(height)
      ) {
        return clampToDisplays({
          x: Math.round(x),
          y: Math.round(y),
          width: Math.round(width),
          height: Math.round(height),
          maximized: maximized === true,
        })
      }
    }
  } catch {
    // First launch or unreadable file: fall through to defaults.
  }
  return centeredOnPrimary(DEFAULT_WINDOW_WIDTH, DEFAULT_WINDOW_HEIGHT, false)
}

export function saveWindowState(state: PersistedWindowState): void {
  try {
    mkdirSync(APP_PATHS.userData, { recursive: true })
    const tempPath = `${APP_PATHS.windowState}.tmp`
    writeFileSync(tempPath, JSON.stringify(state, null, 2), 'utf8')
    renameSync(tempPath, APP_PATHS.windowState)
  } catch (error) {
    logger.warn('failed to persist window state', error)
  }
}
