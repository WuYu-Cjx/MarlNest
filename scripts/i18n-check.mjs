#!/usr/bin/env node
/**
 * i18n:check
 * Verifies locale catalogue consistency:
 *   - every locale listed in src/i18n/locales.ts has a folder and vice versa
 *   - every locale provides the same namespaces and the same key set as base (zh-CN)
 *   - placeholder names ({{name}}) match between locales for every key
 *   - no empty translations or non-string leaves
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const LOCALES_DIR = join(ROOT, 'src', 'i18n', 'locales')
const META_FILE = join(ROOT, 'src', 'i18n', 'locales.ts')
const BASE_LOCALE = 'zh-CN'
const PLACEHOLDER_PATTERN = /\{\{\s*([\w.]+)\s*\}\}/g

function listLocales() {
  if (!existsSync(LOCALES_DIR)) return []
  return readdirSync(LOCALES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
}

function readDeclaredLocales() {
  if (!existsSync(META_FILE)) return null
  const source = readFileSync(META_FILE, 'utf8')
  const codes = []
  const pattern = /code:\s*['"]([^'"]+)['"]/g
  let match = pattern.exec(source)
  while (match) {
    if (match[1]) codes.push(match[1])
    match = pattern.exec(source)
  }
  return codes
}

function readNamespaces(locale) {
  const dir = join(LOCALES_DIR, locale)
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return null
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
  const namespaces = new Map()
  for (const file of files) {
    const fullPath = join(dir, file)
    let parsed
    try {
      parsed = JSON.parse(readFileSync(fullPath, 'utf8'))
    } catch (error) {
      namespaces.set(file.replace(/\.json$/, ''), { error: `invalid JSON: ${error.message}` })
      continue
    }
    const leaves = new Map()
    flatten(parsed, '', leaves, fullPath)
    namespaces.set(file.replace(/\.json$/, ''), { leaves })
  }
  return namespaces
}

function flatten(value, prefix, leaves, filePath) {
  if (typeof value === 'string') {
    leaves.set(prefix, value)
    return
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value)) {
      flatten(child, prefix ? `${prefix}.${key}` : key, leaves, filePath)
    }
    return
  }
  leaves.set(prefix, { invalid: `non-string value at ${relative(ROOT, filePath)}`, raw: value })
}

function placeholdersOf(text) {
  const names = new Set()
  PLACEHOLDER_PATTERN.lastIndex = 0
  let match = PLACEHOLDER_PATTERN.exec(text)
  while (match) {
    if (match[1]) names.add(match[1])
    match = PLACEHOLDER_PATTERN.exec(text)
  }
  return [...names].sort()
}

const errors = []
const diskLocales = listLocales()
const declaredLocales = readDeclaredLocales()

if (diskLocales.length === 0) {
  errors.push(`no locale folders found under ${relative(ROOT, LOCALES_DIR)}`)
}
if (declaredLocales) {
  for (const code of declaredLocales) {
    if (!diskLocales.includes(code))
      errors.push(`locale "${code}" is declared in locales.ts but has no folder`)
  }
  for (const code of diskLocales) {
    if (!declaredLocales.includes(code))
      errors.push(`locale folder "${code}" is not declared in locales.ts`)
  }
} else {
  errors.push(`missing locale catalogue: ${relative(ROOT, META_FILE)}`)
}

const baseNamespaces = readNamespaces(BASE_LOCALE)
if (!baseNamespaces) {
  errors.push(`base locale "${BASE_LOCALE}" folder is missing`)
}

const stats = { locales: diskLocales.length, namespaces: 0, keys: 0 }

if (baseNamespaces) {
  stats.namespaces = baseNamespaces.size
  for (const [namespace, payload] of baseNamespaces) {
    if (payload.error) {
      errors.push(`[${BASE_LOCALE}/${namespace}] ${payload.error}`)
      continue
    }
    for (const [key, value] of payload.leaves) {
      stats.keys += 1
      if (typeof value === 'string' && value.trim() === '') {
        errors.push(`[${BASE_LOCALE}/${namespace}] empty translation for key "${key}"`)
      }
    }
  }

  for (const locale of diskLocales) {
    if (locale === BASE_LOCALE) continue
    const namespaces = readNamespaces(locale)
    if (!namespaces) continue
    for (const baseNamespace of baseNamespaces.keys()) {
      if (!namespaces.has(baseNamespace)) {
        errors.push(`[${locale}] missing namespace file "${baseNamespace}.json"`)
      }
    }
    for (const localeNamespace of namespaces.keys()) {
      if (!baseNamespaces.has(localeNamespace)) {
        errors.push(
          `[${locale}] extra namespace file "${localeNamespace}.json" not present in ${BASE_LOCALE}`,
        )
      }
    }
    for (const [namespace, basePayload] of baseNamespaces) {
      const payload = namespaces.get(namespace)
      if (!payload) continue
      if (payload.error) {
        errors.push(`[${locale}/${namespace}] ${payload.error}`)
        continue
      }
      if (basePayload.error) continue
      for (const [key, baseValue] of basePayload.leaves) {
        if (!payload.leaves.has(key)) {
          errors.push(`[${locale}/${namespace}] missing key "${key}"`)
          continue
        }
        const value = payload.leaves.get(key)
        if (typeof baseValue !== 'string') continue
        if (typeof value !== 'string') {
          errors.push(`[${locale}/${namespace}] key "${key}" is not a string`)
          continue
        }
        if (value.trim() === '') {
          errors.push(`[${locale}/${namespace}] empty translation for key "${key}"`)
        }
        const baseVars = placeholdersOf(baseValue)
        const vars = placeholdersOf(value)
        if (baseVars.join(',') !== vars.join(',')) {
          errors.push(
            `[${locale}/${namespace}] placeholder mismatch for key "${key}": expected {${baseVars.join(', ')}}, got {${vars.join(', ')}}`,
          )
        }
      }
      for (const key of payload.leaves.keys()) {
        if (!basePayload.leaves.has(key)) {
          errors.push(`[${locale}/${namespace}] extra key "${key}" not present in ${BASE_LOCALE}`)
        }
      }
    }
  }
}

if (errors.length > 0) {
  console.error(`[i18n:check] FAILED with ${errors.length} issue(s):`)
  for (const error of errors) console.error(`  - ${error}`)
  process.exit(1)
}

console.log(
  `[i18n:check] OK - ${stats.locales} locale(s), ${stats.namespaces} namespace(s), ${stats.keys} base key(s).`,
)
