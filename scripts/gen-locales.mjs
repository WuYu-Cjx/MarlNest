#!/usr/bin/env node
/**
 * One-off locale generator for S65–S68.
 *
 * Translates the complete English catalogue into the remaining 17 locales via
 * the MyMemory public batch endpoint. Placeholders are masked before send and
 * restored afterwards so `i18n:check` parity holds. Results are cached to
 * `.locale-cache/<code>.json` so the script is resumable after rate limits.
 *
 * Usage: node scripts/gen-locales.mjs [code ...]
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..')
const LOCALES_DIR = join(ROOT, 'src', 'i18n', 'locales')
const CACHE_DIR = join(ROOT, '.locale-cache')
const SOURCE = 'en'
const API = 'https://api.mymemory.translated.net/get'

const TARGETS = {
  'zh-TW': 'zh-TW',
  ja: 'ja',
  ko: 'ko',
  de: 'de',
  fr: 'fr',
  es: 'es',
  'pt-BR': 'pt-BR',
  it: 'it',
  ru: 'ru',
  ar: 'ar',
  hi: 'hi',
  id: 'id',
  tr: 'tr',
  vi: 'vi',
  th: 'th',
  pl: 'pl',
  nl: 'nl',
}

function flatten(obj, prefix = '', out = {}) {
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (typeof value === 'string') out[path] = value
    else if (value && typeof value === 'object') flatten(value, path, out)
    else out[path] = String(value)
  }
  return out
}

function setPath(obj, path, value) {
  const parts = path.split('.')
  let cursor = obj
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (!cursor[parts[i]]) cursor[parts[i]] = {}
    cursor = cursor[parts[i]]
  }
  cursor[parts[parts.length - 1]] = value
}

function cloneShape(obj) {
  if (Array.isArray(obj))
    return obj.map((item) => (typeof item === 'string' ? '' : cloneShape(item)))
  const out = {}
  for (const [key, value] of Object.entries(obj)) {
    if (Array.isArray(value))
      out[key] = value.map((item) => (typeof item === 'string' ? '' : cloneShape(item)))
    else if (value && typeof value === 'object') out[key] = cloneShape(value)
    else out[key] = ''
  }
  return out
}

function maskPlaceholders(text) {
  const slots = []
  const masked = text.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, name) => {
    const token = `__ph${slots.length}__`
    slots.push(`{{${name}}}`)
    return token
  })
  return { masked, slots }
}

function unmaskPlaceholders(text, slots) {
  let out = text
  slots.forEach((value, index) => {
    out = out.replace(new RegExp(`__ph${index}__`, 'g'), value)
  })
  return out
}

async function translateBatch(texts, target) {
  const masked = texts.map(maskPlaceholders)
  const payload = masked.map((item) => item.masked).join('||')
  const url = `${API}?q=${encodeURIComponent(payload)}&langpair=${encodeURIComponent(`en|${target}`)}&de=dev%40marl.local`
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30_000) })
      const data = await response.json()
      if (data.responseStatus !== 200 || data.quotaFinished) {
        throw new Error(data.responseDetails || 'quota/status failure')
      }
      const translated = String(data.responseData?.translatedText ?? '')
      const parts = translated.split('||')
      if (parts.length !== texts.length) {
        throw new Error(`split mismatch: ${parts.length} != ${texts.length}`)
      }
      return parts.map((part, index) => unmaskPlaceholders(part, masked[index].slots))
    } catch (error) {
      if (attempt === 3) throw error
      await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)))
    }
  }
  throw new Error('unreachable')
}

async function main() {
  mkdirSync(CACHE_DIR, { recursive: true })
  const sourceNamespaces = readdirSync(join(LOCALES_DIR, SOURCE))
    .filter((name) => name.endsWith('.json'))
    .sort()
  const source = {}
  for (const file of sourceNamespaces) {
    source[file.replace(/\.json$/, '')] = JSON.parse(
      readFileSync(join(LOCALES_DIR, SOURCE, file), 'utf8'),
    )
  }
  const flat = flatten(source)
  const paths = Object.keys(flat)
  console.log(`source: ${paths.length} strings across ${sourceNamespaces.length} namespaces`)

  const only = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
  const codes = only.length > 0 ? only : Object.keys(TARGETS)
  for (const code of codes) {
    const target = TARGETS[code]
    if (!target) throw new Error(`unknown locale code: ${code}`)
    const cachePath = join(CACHE_DIR, `${code}.json`)
    const cache = existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, 'utf8')) : {}
    const reshapeOnly = process.argv.includes('--reshape-only')
    const pending = reshapeOnly ? [] : paths.filter((path) => !cache[path])
    console.log(
      `\n[${code}] ${paths.length - pending.length}/${paths.length} cached, ${pending.length} pending`,
    )
    // MyMemory caps the query at 500 chars; batch by cumulative masked length.
    let offset = 0
    while (offset < pending.length) {
      const slice = []
      let chars = 0
      while (offset + slice.length < pending.length) {
        const path = pending[offset + slice.length]
        const text = flat[path]
        const { masked } = maskPlaceholders(text)
        const added = masked.length + (slice.length ? 2 : 0)
        if (slice.length > 0 && chars + added > 450) break
        if (masked.length > 450) break // single string too long; skip below
        slice.push(path)
        chars += added
      }
      if (slice.length === 0) {
        // A single string exceeds the limit; fall back to English source.
        const path = pending[offset]
        cache[path] = flat[path]
        offset += 1
        continue
      }
      try {
        const results = await translateBatch(
          slice.map((path) => flat[path]),
          target,
        )
        slice.forEach((path, index) => {
          cache[path] = results[index]
        })
        writeFileSync(cachePath, JSON.stringify(cache, null, 2))
        offset += slice.length
        process.stdout.write(`  ${offset}/${pending.length}\r`)
      } catch (error) {
        if (String(error.message).includes('split mismatch')) {
          // Translate each string individually to avoid delimiter ambiguity.
          let failed = false
          for (const path of slice) {
            try {
              const [result] = await translateBatch([flat[path]], target)
              cache[path] = result
            } catch {
              cache[path] = flat[path]
              failed = true
            }
          }
          writeFileSync(cachePath, JSON.stringify(cache, null, 2))
          offset += slice.length
          process.stdout.write(`  ${offset}/${pending.length}${failed ? ' (partial)' : ''}\r`)
        } else {
          console.log(`\n  batch at ${offset} failed: ${error.message}`)
          // Leave the rest pending; a re-run resumes from cache.
          break
        }
      }
    }
    console.log('')

    // Build locale files from the source shape, using cache or English fallback.
    const outDir = join(LOCALES_DIR, code)
    mkdirSync(outDir, { recursive: true })
    for (const [ns, raw] of Object.entries(source)) {
      const shaped = cloneShape(raw)
      for (const path of paths) {
        if (!path.startsWith(`${ns}.`)) continue
        const key = path.slice(ns.length + 1)
        const translated = cache[path] ?? flat[path]
        setPath(shaped, key, translated || flat[path])
      }
      writeFileSync(join(outDir, `${ns}.json`), `${JSON.stringify(shaped, null, 2)}\n`)
    }
    console.log(`[${code}] wrote ${sourceNamespaces.length} namespace files`)
  }
}

await main()
