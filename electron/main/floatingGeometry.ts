/**
 * Pure geometry helpers for the floating window (S52). Kept free of Electron
 * imports so they can be unit-tested without a display server.
 */
import {
  FLOATING_DEFAULT_HEIGHT,
  FLOATING_DEFAULT_WIDTH,
  FLOATING_MIN_HEIGHT,
  FLOATING_MIN_WIDTH,
  FLOATING_SNAP_MARGIN,
  type FloatingBounds,
  type FloatingDisplayArea,
} from '@shared/floating'

export function parseFloatingBounds(raw: unknown): FloatingBounds | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    const record = parsed as Record<string, unknown>
    const { x, y, width, height } = record
    if (
      ![x, y, width, height].every((value) => typeof value === 'number' && Number.isFinite(value))
    ) {
      return null
    }
    return {
      x: Math.round(x as number),
      y: Math.round(y as number),
      width: Math.round(width as number),
      height: Math.round(height as number),
    }
  } catch {
    return null
  }
}

function overlapsEnough(bounds: FloatingBounds, area: FloatingDisplayArea): boolean {
  const overlapX =
    Math.min(bounds.x + bounds.width, area.x + area.width) - Math.max(bounds.x, area.x)
  const overlapY =
    Math.min(bounds.y + bounds.height, area.y + area.height) - Math.max(bounds.y, area.y)
  return overlapX >= 60 && overlapY >= 60
}

/** Pull a window back into the visible work area of the display hosting it. */
export function clampFloatingBounds(
  bounds: FloatingBounds,
  areas: FloatingDisplayArea[],
): FloatingBounds {
  if (areas.length === 0) {
    return { x: 0, y: 0, width: FLOATING_DEFAULT_WIDTH, height: FLOATING_DEFAULT_HEIGHT }
  }
  const host = areas.find((area) => overlapsEnough(bounds, area)) ?? areas[0]
  const width = Math.min(
    Math.max(bounds.width, FLOATING_MIN_WIDTH),
    Math.max(host.width, FLOATING_MIN_WIDTH),
  )
  const height = Math.min(
    Math.max(bounds.height, FLOATING_MIN_HEIGHT),
    Math.max(host.height, FLOATING_MIN_HEIGHT),
  )
  return {
    x: Math.min(Math.max(bounds.x, host.x), host.x + Math.max(host.width - width, 0)),
    y: Math.min(Math.max(bounds.y, host.y), host.y + Math.max(host.height - height, 0)),
    width,
    height,
  }
}

/** Optional edge snapping: settle within the snap margin of a work area edge. */
export function snapFloatingBounds(
  bounds: FloatingBounds,
  area: FloatingDisplayArea,
  margin = FLOATING_SNAP_MARGIN,
): FloatingBounds {
  let { x, y } = bounds
  if (Math.abs(x - area.x) <= margin) x = area.x
  else if (Math.abs(x + bounds.width - (area.x + area.width)) <= margin) {
    x = area.x + area.width - bounds.width
  }
  if (Math.abs(y - area.y) <= margin) y = area.y
  else if (Math.abs(y + bounds.height - (area.y + area.height)) <= margin) {
    y = area.y + area.height - bounds.height
  }
  return { ...bounds, x, y }
}

export function defaultFloatingBounds(
  area: FloatingDisplayArea,
  width = FLOATING_DEFAULT_WIDTH,
): FloatingBounds {
  const safeWidth = Math.min(
    Math.max(width, FLOATING_MIN_WIDTH),
    Math.max(area.width, FLOATING_MIN_WIDTH),
  )
  const safeHeight = Math.min(FLOATING_DEFAULT_HEIGHT, Math.max(area.height, FLOATING_MIN_HEIGHT))
  const withSnap = snapFloatingBounds(
    {
      x: Math.round(area.x + area.width - safeWidth - FLOATING_SNAP_MARGIN * 2),
      y: Math.round(area.y + FLOATING_SNAP_MARGIN * 2),
      width: safeWidth,
      height: safeHeight,
    },
    area,
  )
  return withSnap
}
