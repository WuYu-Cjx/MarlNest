/**
 * Generate the two branded bitmaps used by the NSIS assisted installer.
 *
 *   build/installerHeader.bmp  150 x 57  — MUI_HEADERIMAGE, top-right of each page
 *   build/installerSidebar.bmp 164 x 314 — MUI_WELCOMEFINISHPAGE_BITMAP, left rail
 *
 * Palette is sampled from build/icon.png: deep navy field with cyan network
 * nodes. NSIS MUI requires an uncompressed 24-bit BMP, so sharp renders the
 * artwork to raw RGBA and this script writes the BMP container by hand.
 */
import sharp from 'sharp'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..')
const build = join(root, 'build')

const NAVY = '#0b1a30'
const NAVY_LIGHT = '#122b4a'
const CYAN = '#3ac6e8'
const CYAN_DIM = '#1c6f8f'
const INK = '#eaf6fb'
const MUTED = '#8fb3c9'

const headerSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="150" height="57">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${NAVY_LIGHT}"/>
      <stop offset="1" stop-color="${NAVY}"/>
    </linearGradient>
  </defs>
  <rect width="150" height="57" fill="url(#g)"/>
  <g stroke="${CYAN_DIM}" stroke-width="1" fill="none">
    <path d="M18 38 L34 20 L54 30 M34 20 L60 12"/>
  </g>
  <circle cx="18" cy="38" r="3.2" fill="${CYAN}"/>
  <circle cx="34" cy="20" r="3.2" fill="${INK}"/>
  <circle cx="54" cy="30" r="3.2" fill="${CYAN}"/>
  <circle cx="60" cy="12" r="2" fill="${MUTED}"/>
  <text x="72" y="27" fill="${INK}" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="14" font-weight="600">Marl Nest</text>
  <text x="72" y="43" fill="${CYAN}" font-family="Segoe UI, sans-serif" font-size="9" letter-spacing="1">v1.0.0</text>
</svg>`

const sidebarSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="164" height="314">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0.6" y2="1">
      <stop offset="0" stop-color="${NAVY}"/>
      <stop offset="0.55" stop-color="${NAVY_LIGHT}"/>
      <stop offset="1" stop-color="${NAVY}"/>
    </linearGradient>
    <radialGradient id="halo" cx="0.5" cy="0.32" r="0.55">
      <stop offset="0" stop-color="${CYAN}" stop-opacity="0.22"/>
      <stop offset="1" stop-color="${CYAN}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="164" height="314" fill="url(#bg)"/>
  <rect width="164" height="314" fill="url(#halo)"/>
  <g stroke="${CYAN_DIM}" stroke-width="1.1" fill="none" opacity="0.95">
    <path d="M40 118 L82 70 L126 112 M82 70 L120 46 M40 118 L74 156 M126 112 L74 156"/>
  </g>
  <circle cx="82" cy="70" r="7" fill="${INK}"/>
  <circle cx="82" cy="70" r="3" fill="${CYAN}"/>
  <circle cx="40" cy="118" r="5" fill="${CYAN}"/>
  <circle cx="126" cy="112" r="5" fill="${CYAN}"/>
  <circle cx="74" cy="156" r="4" fill="${MUTED}"/>
  <circle cx="120" cy="46" r="3" fill="${MUTED}"/>
  <text x="82" y="206" text-anchor="middle" fill="${INK}" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="19" font-weight="600">Marl Nest</text>
  <text x="82" y="224" text-anchor="middle" fill="${MUTED}" font-family="Segoe UI, sans-serif" font-size="9">MULTIPLE AI MODELS. ONE TEAM.</text>
  <text x="82" y="237" text-anchor="middle" fill="${MUTED}" font-family="Segoe UI, sans-serif" font-size="9">ONE ANSWER.</text>
  <g font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="10" fill="${INK}">
    <text x="30" y="272"><tspan fill="${CYAN}" font-weight="600">1</tspan>  语言 / LANGUAGE</text>
    <text x="30" y="288"><tspan fill="${CYAN}" font-weight="600">2</tspan>  协议 / PRIVACY</text>
    <text x="30" y="304"><tspan fill="${CYAN}" font-weight="600">3</tspan>  位置 / LOCATION</text>
  </g>
</svg>`

/** Encode raw RGBA as an uncompressed 24-bit BMP (bottom-up BGR rows). */
function rgbaToBmp(data, width, height) {
  const rowSize = Math.floor((width * 3 + 3) / 4) * 4
  const pixelSize = rowSize * height
  const buffer = Buffer.alloc(14 + 40 + pixelSize)

  buffer.write('BM', 0, 'ascii')
  buffer.writeUInt32LE(14 + 40 + pixelSize, 2)
  buffer.writeUInt32LE(0, 6)
  buffer.writeUInt32LE(14 + 40, 10)

  buffer.writeUInt32LE(40, 14)
  buffer.writeInt32LE(width, 18)
  buffer.writeInt32LE(height, 22)
  buffer.writeUInt16LE(1, 26)
  buffer.writeUInt16LE(24, 28)
  buffer.writeUInt32LE(0, 30)
  buffer.writeUInt32LE(pixelSize, 34)
  buffer.writeInt32LE(2835, 38)
  buffer.writeInt32LE(2835, 42)
  buffer.writeUInt32LE(0, 46)
  buffer.writeUInt32LE(0, 50)

  let offset = 54
  for (let y = height - 1; y >= 0; y -= 1) {
    let written = 0
    for (let x = 0; x < width; x += 1) {
      const src = (y * width + x) * 4
      buffer[offset + written] = data[src + 2]
      buffer[offset + written + 1] = data[src + 1]
      buffer[offset + written + 2] = data[src]
      written += 3
    }
    offset += rowSize
  }
  return buffer
}

async function generate(svg, name, width, height) {
  const { data, info } = await sharp(Buffer.from(svg))
    .raw()
    .toBuffer({ resolveWithObject: true })
  if (info.width !== width || info.height !== height) {
    throw new Error(`${name}: expected ${width}x${height}, got ${info.width}x${info.height}`)
  }
  const bmp = rgbaToBmp(data, width, height)
  const path = join(build, name)
  await writeFile(path, bmp)
  console.log(`[art] wrote ${name} (${width}x${height}, ${bmp.length} bytes)`)
}

await generate(headerSvg, 'installerHeader.bmp', 150, 57)
await generate(sidebarSvg, 'installerSidebar.bmp', 164, 314)
