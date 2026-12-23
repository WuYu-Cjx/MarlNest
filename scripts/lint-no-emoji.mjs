#!/usr/bin/env node
/**
 * lint:no-emoji
 * Scans source, locales, electron, shared and preload directories for banned
 * pictographic / emoji code points. Exits non-zero when any is found.
 *
 * Banned ranges:
 *   U+1F000-U+1FAFF (emoji & pictographs)
 *   U+2600-U+27BF   (misc symbols & dingbats)
 *   U+2B00-U+2BFF   (misc symbols and arrows)
 *   U+FE0F          (variation selector-16)
 *   U+200D          (zero width joiner)
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const DEFAULT_TARGETS = ['src', 'electron', 'shared', 'preload', 'locales']
const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.css',
  '.html',
  '.md',
  '.txt',
  '.svg',
  '.yml',
  '.yaml',
])
const SKIP_DIRS = new Set(['node_modules', 'out', 'dist', 'build', 'coverage', '.git'])
const BANNED_RANGES = [
  [0x1f000, 0x1faff],
  [0x2600, 0x27bf],
  [0x2b00, 0x2bff],
]
const BANNED_SINGLE = new Set([0xfe0f, 0x200d])

function isBanned(codePoint) {
  if (BANNED_SINGLE.has(codePoint)) return true
  for (const [start, end] of BANNED_RANGES) {
    if (codePoint >= start && codePoint <= end) return true
  }
  return false
}

function* walk(target) {
  const stats = statSync(target)
  if (stats.isFile()) {
    yield target
    return
  }
  if (!stats.isDirectory()) return
  for (const entry of readdirSync(target, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue
      yield* walk(join(target, entry.name))
    } else if (entry.isFile()) {
      if (TEXT_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
        yield join(target, entry.name)
      }
    }
  }
}

function scanFile(filePath) {
  const text = readFileSync(filePath, 'utf8')
  const findings = []
  let line = 1
  let column = 1
  for (let index = 0; index < text.length;) {
    const codePoint = text.codePointAt(index)
    if (codePoint === undefined) break
    const width = codePoint > 0xffff ? 2 : 1
    if (isBanned(codePoint)) {
      findings.push({
        file: relative(ROOT, filePath) || filePath,
        line,
        column,
        codePoint,
      })
    }
    if (codePoint === 0x0a) {
      line += 1
      column = 1
    } else {
      column += width
    }
    index += width
  }
  return findings
}

const cliTargets = process.argv.slice(2)
const targets = cliTargets.length
  ? cliTargets.map((target) => resolve(ROOT, target))
  : DEFAULT_TARGETS.map((target) => join(ROOT, target))

const existingTargets = targets.filter((target) => existsSync(target))
if (cliTargets.length && existingTargets.length !== targets.length) {
  console.error('[lint:no-emoji] One or more explicit targets do not exist.')
  process.exit(1)
}

const violations = []
let scanned = 0
for (const target of existingTargets) {
  for (const filePath of walk(target)) {
    scanned += 1
    violations.push(...scanFile(filePath))
  }
}

if (violations.length > 0) {
  console.error(`[lint:no-emoji] Found ${violations.length} forbidden character(s):`)
  for (const violation of violations) {
    const hex = violation.codePoint.toString(16).toUpperCase().padStart(4, '0')
    console.error(`  ${violation.file}:${violation.line}:${violation.column} U+${hex}`)
  }
  process.exit(1)
}

console.log(`[lint:no-emoji] OK - scanned ${scanned} file(s), no forbidden characters found.`)
