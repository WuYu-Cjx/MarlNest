/**
 * Floating-window constants (S52–S55). Pure values shared by main and renderer.
 */

export const FLOATING_MIN_WIDTH = 280
export const FLOATING_MIN_HEIGHT = 160
export const FLOATING_DEFAULT_WIDTH = 320
export const FLOATING_DEFAULT_HEIGHT = 420
export const FLOATING_OPACITY_MIN = 0.3
export const FLOATING_OPACITY_MAX = 1
export const FLOATING_SNAP_MARGIN = 16

/** Persisted in the `floatingBounds` setting as JSON. */
export interface FloatingBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface FloatingDisplayArea {
  x: number
  y: number
  width: number
  height: number
}

export function clampFloatingOpacity(value: unknown): number {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return FLOATING_OPACITY_MAX
  return Math.min(FLOATING_OPACITY_MAX, Math.max(FLOATING_OPACITY_MIN, parsed))
}

export function clampFloatingWidth(value: unknown, max = 1920): number {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return FLOATING_DEFAULT_WIDTH
  return Math.min(
    Math.max(max, FLOATING_MIN_WIDTH),
    Math.max(FLOATING_MIN_WIDTH, Math.round(parsed)),
  )
}
