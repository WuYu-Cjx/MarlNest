/**
 * S52: pure floating-window geometry. No Electron window is created here.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  FLOATING_DEFAULT_HEIGHT,
  FLOATING_MIN_HEIGHT,
  FLOATING_MIN_WIDTH,
  FLOATING_OPACITY_MAX,
  FLOATING_OPACITY_MIN,
  FLOATING_SNAP_MARGIN,
  clampFloatingOpacity,
  clampFloatingWidth,
} from '@shared/floating'
import {
  clampFloatingBounds,
  defaultFloatingBounds,
  parseFloatingBounds,
  snapFloatingBounds,
} from '../floatingGeometry'

test('S52: parseFloatingBounds rejects malformed persisted values', () => {
  assert.equal(parseFloatingBounds(''), null)
  assert.equal(parseFloatingBounds('not json'), null)
  assert.equal(parseFloatingBounds('{"x":1,"y":2,"width":3}'), null)
  assert.equal(parseFloatingBounds('{"x":"1","y":2,"width":3,"height":4}'), null)
  assert.deepEqual(parseFloatingBounds('{"x":10.4,"y":20.6,"width":320,"height":420}'), {
    x: 10,
    y: 21,
    width: 320,
    height: 420,
  })
})

test('S52: clampFloatingBounds pulls an off-screen window back to its host display', () => {
  const primary = { x: 0, y: 0, width: 1920, height: 1080 }
  const secondary = { x: 1920, y: 0, width: 1280, height: 800 }
  const clamped = clampFloatingBounds({ x: 3000, y: 700, width: 320, height: 420 }, [
    primary,
    secondary,
  ])
  assert.deepEqual(clamped, { x: 1920 + 1280 - 320, y: 800 - 420, width: 320, height: 420 })

  const nowhere = clampFloatingBounds({ x: -5000, y: -5000, width: 320, height: 420 }, [primary])
  assert.deepEqual(nowhere, { x: 0, y: 0, width: 320, height: 420 })
  assert.equal(clampFloatingBounds({ x: 0, y: 0, width: 320, height: 420 }, []).width, 320)
})

test('S52: clampFloatingBounds enforces minimum size on tiny displays', () => {
  const tiny = { x: 0, y: 0, width: 200, height: 120 }
  const clamped = clampFloatingBounds({ x: 0, y: 0, width: 100, height: 80 }, [tiny])
  assert.equal(clamped.width, FLOATING_MIN_WIDTH)
  assert.equal(clamped.height, FLOATING_MIN_HEIGHT)
})

test('S52: snapFloatingBounds settles within the edge margin', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1080 }
  const bounds = { x: 10, y: 670, width: 320, height: 420 }
  const snapped = snapFloatingBounds(bounds, area)
  assert.equal(snapped.x, 0)
  assert.equal(snapped.y, 1080 - 420)
  assert.equal(snapFloatingBounds({ ...bounds, x: 900, y: 400 }, area).x, 900)
  assert.equal(FLOATING_SNAP_MARGIN, 16)
})

test('S52: defaults and clamps keep opacity/width usable', () => {
  const area = { x: 0, y: 0, width: 1440, height: 900 }
  const bounds = defaultFloatingBounds(area, 400)
  assert.equal(bounds.width, 400)
  assert.equal(bounds.height, FLOATING_DEFAULT_HEIGHT)
  assert.equal(bounds.y, FLOATING_SNAP_MARGIN * 2)
  assert.equal(clampFloatingOpacity('0.1'), FLOATING_OPACITY_MIN)
  assert.equal(clampFloatingOpacity(4), FLOATING_OPACITY_MAX)
  assert.equal(clampFloatingOpacity('bad'), FLOATING_OPACITY_MAX)
  assert.equal(clampFloatingWidth('120'), FLOATING_MIN_WIDTH)
  assert.equal(clampFloatingWidth('500', 400), 400)
})
