#!/usr/bin/env node
/**
 * Generates every app icon from `build/logo-source.png` — the single source of
 * truth. There is no mark drawn in code; the artwork is the shipped asset.
 *
 * Outputs:
 *   build/icon.ico            Windows exe / installer / taskbar (Vista+ PNG entries)
 *   build/icon.png            electron-builder generic icon (256)
 *   src/public/app-icon.png   in-app logo + BrowserWindow icon (512)
 *   src/public/tray-16.png    tray @1x
 *   src/public/tray-32.png    tray @2x
 *
 * Vite copies `src/public` into `out/renderer`, which is also where the bundled
 * main process resolves icons from (`join(__dirname, '../renderer', ...)`), so
 * one generated set serves both processes in dev and in the packaged app.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..')
const BUILD = join(ROOT, 'build')
const PUBLIC = join(ROOT, 'src', 'public')
const SOURCE = join(BUILD, 'logo-source.png')
// The artwork is a sphere on a dark square backdrop; measurements along radial
// scans show the blue-tinted sphere ends at ~588px from the centre (1536px
// source), where the neutral backdrop begins. Keep the circle, cut the square.
const CIRCLE_RADIUS_RATIO = 588 / 1536
const EDGE_FEATHER = 4

/** Cut the square backdrop away, leaving a soft-edged circular RGBA artwork. */
async function cutOutArtwork() {
  const { data, info } = await sharp(SOURCE)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const { width, height, channels } = info
  const cx = width / 2
  const cy = height / 2
  const radius = width * CIRCLE_RADIUS_RATIO
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * channels
      const distance = Math.hypot(x + 0.5 - cx, y + 0.5 - cy)
      const circle = Math.min(1, Math.max(0, (radius - distance) / EDGE_FEATHER + 0.5))
      // A few bright-blue robot details (earpieces) protrude ~10px past the
      // sphere. Keep those without pulling the dark backdrop back in.
      const red = data[offset]
      const blue = data[offset + 2]
      const luminance = red * 0.299 + data[offset + 1] * 0.587 + blue * 0.114
      const detail =
        distance > radius + 14
          ? 0
          : Math.min(1, Math.max(0, (blue - red - 45) / 20)) *
            Math.min(1, Math.max(0, (luminance - 55) / 25))
      data[offset + 3] = Math.round(Math.max(circle, detail) * 255)
    }
  }
  return sharp(data, { raw: { width, height, channels } }).png().toBuffer()
}

/** Wrap PNG buffers in an ICO container (Vista+ PNG entries). */
function makeIco(images) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)
  const entries = []
  let offset = 6 + images.length * 16
  for (const { size, png } of images) {
    const entry = Buffer.alloc(16)
    entry[0] = size >= 256 ? 0 : size
    entry[1] = size >= 256 ? 0 : size
    entry[2] = 0
    entry[3] = 0
    entry.writeUInt16LE(1, 4)
    entry.writeUInt16LE(32, 6)
    entry.writeUInt32LE(png.length, 8)
    entry.writeUInt32LE(offset, 12)
    entries.push(entry)
    offset += png.length
  }
  return Buffer.concat([header, ...entries, ...images.map((image) => image.png)])
}

async function main() {
  mkdirSync(BUILD, { recursive: true })
  mkdirSync(PUBLIC, { recursive: true })

  const artwork = await cutOutArtwork()
  const sizes = [16, 32, 48, 64, 128, 256]
  const images = []
  for (const size of sizes) {
    const png = await sharp(artwork)
      .resize(size, size, { fit: 'cover', kernel: 'lanczos3' })
      .png({ compressionLevel: 9 })
      .toBuffer()
    images.push({ size, png })
  }
  const bySize = new Map(images.map((image) => [image.size, image.png]))

  writeFileSync(join(BUILD, 'icon.ico'), makeIco(images))
  writeFileSync(join(BUILD, 'icon.png'), bySize.get(256))
  writeFileSync(
    join(PUBLIC, 'app-icon.png'),
    await sharp(artwork)
      .resize(512, 512, { fit: 'cover', kernel: 'lanczos3' })
      .png({ compressionLevel: 9 })
      .toBuffer(),
  )
  writeFileSync(join(PUBLIC, 'tray-16.png'), bySize.get(16))
  writeFileSync(join(PUBLIC, 'tray-32.png'), bySize.get(32))

  console.log(`generated build/icon.ico (${sizes.join(', ')}), build/icon.png and src/public icons`)
}

await main()
