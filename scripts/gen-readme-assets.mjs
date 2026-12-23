#!/usr/bin/env node
/**
 * gen-readme-assets
 * Builds the README artwork from the app's own icon:
 *   - assets/readme/icon.png        transparent cutout of the app icon (512)
 *   - assets/readme/rule.svg        constellation divider (echoes the icon orbits)
 *   - assets/readme/badge-*.svg     small dark pills in the brand palette
 *
 * Text widths in the SVG badges are measured by rasterising each run with
 * sharp, so the pills hug their labels on any machine that regenerates them.
 */
import { mkdirSync, copyFileSync, writeFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import sharp from 'sharp'

const ROOT = resolve(import.meta.dirname, '..')
const OUT = join(ROOT, 'assets', 'readme')
const ICON_SRC = join(ROOT, 'src', 'public', 'app-icon.png')

const FONT =
  "'Segoe UI', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', 'Noto Sans', Arial, sans-serif"

const BADGES = [
  { file: 'badge-license.svg', label: 'LICENSE', value: 'AGPL-3.0-only' },
  { file: 'badge-data.svg', label: 'DATA', value: 'Local-first' },
  { file: 'badge-platform.svg', label: 'PLATFORM', value: 'Windows x64' },
  { file: 'badge-runtime.svg', label: 'RUNTIME', value: 'Electron 33' },
  { file: 'badge-languages.svg', label: 'UI LANGUAGES', value: '19 (RTL)' },
]

const H = 26
const LABEL_SIZE = 9
const VALUE_SIZE = 10.5
const LABEL_TRACK = 1.1
const PAD_L = 12
const DOT_R = 2.5
const GAP_DOT_TEXT = 7
const GAP_LABEL_VALUE = 9
const PAD_R = 14

async function measure(text, size, weight, tracking = 0) {
  const probe = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="60"><text x="8" y="42" font-family="${FONT}" font-size="${size}" font-weight="${weight}" letter-spacing="${tracking}" fill="#fff">${text}</text></svg>`
  const { data, info } = await sharp(Buffer.from(probe)).raw().toBuffer({ resolveWithObject: true })
  let minX = info.width
  let maxX = -1
  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      const alpha = data[(y * info.width + x) * info.channels + 3]
      if (alpha > 16) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
      }
    }
  }
  return maxX >= minX ? maxX - minX + 1 : 0
}

async function buildBadge({ file, label, value }) {
  const labelW = await measure(label, LABEL_SIZE, 600, LABEL_TRACK)
  const valueW = await measure(value, VALUE_SIZE, 600, 0)
  const labelX = PAD_L + DOT_R * 2 + GAP_DOT_TEXT
  const dividerX = labelX + labelW + GAP_LABEL_VALUE / 2
  const valueX = dividerX + GAP_LABEL_VALUE / 2
  const width = Math.ceil(valueX + valueW + PAD_R)
  const baseline = 16.9
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${H}" viewBox="0 0 ${width} ${H}" role="img" aria-label="${label}: ${value}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0E2438"/>
      <stop offset="1" stop-color="#081524"/>
    </linearGradient>
  </defs>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${H - 1}" rx="7" fill="url(#bg)" stroke="#1D4159" stroke-width="1"/>
  <rect x="8" y="1" width="${width - 16}" height="1" rx="0.5" fill="#FFFFFF" opacity="0.06"/>
  <circle cx="${PAD_L + DOT_R}" cy="${H / 2}" r="${DOT_R}" fill="#5AD7F2"/>
  <circle cx="${PAD_L + DOT_R}" cy="${H / 2}" r="5.5" fill="#5AD7F2" opacity="0.14"/>
  <text x="${labelX}" y="${baseline}" font-family="${FONT}" font-size="${LABEL_SIZE}" font-weight="600" letter-spacing="${LABEL_TRACK}" fill="#86A9C0">${label}</text>
  <line x1="${dividerX}" y1="8" x2="${dividerX}" y2="${H - 8}" stroke="#1D4159" stroke-width="1"/>
  <text x="${valueX}" y="${baseline}" font-family="${FONT}" font-size="${VALUE_SIZE}" font-weight="600" fill="#ECF5FC">${value}</text>
</svg>
`
  writeFileSync(join(OUT, file), svg, 'utf8')
  return { file, width }
}

function buildRule() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="16" viewBox="0 0 520 16" role="presentation">
  <defs>
    <linearGradient id="l" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#5AD7F2" stop-opacity="0"/>
      <stop offset="0.5" stop-color="#5AD7F2" stop-opacity="0.55"/>
      <stop offset="1" stop-color="#5AD7F2" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#5AD7F2" stop-opacity="0.35"/>
      <stop offset="1" stop-color="#5AD7F2" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect x="0" y="7.5" width="520" height="1" fill="url(#l)"/>
  <circle cx="110" cy="8" r="1.6" fill="#5AD7F2" opacity="0.55"/>
  <circle cx="410" cy="8" r="1.6" fill="#5AD7F2" opacity="0.55"/>
  <circle cx="260" cy="8" r="7" fill="url(#glow)"/>
  <circle cx="260" cy="8" r="2.6" fill="#5AD7F2"/>
</svg>
`
  writeFileSync(join(OUT, 'rule.svg'), svg, 'utf8')
}

async function main() {
  if (!existsSync(ICON_SRC)) throw new Error(`Missing icon source: ${ICON_SRC}`)
  mkdirSync(OUT, { recursive: true })
  copyFileSync(ICON_SRC, join(OUT, 'icon.png'))
  buildRule()
  const built = []
  for (const badge of BADGES) built.push(await buildBadge(badge))
  for (const item of built) console.log(`${item.file.padEnd(24)} ${item.width}px`)
  console.log('README artwork written to assets/readme')
}

void main()
