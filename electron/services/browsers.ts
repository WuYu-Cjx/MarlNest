/**
 * Installed-browser detection for the "open external links with..." setting (S14).
 *
 * Detection order (PLAN 5.10):
 *   1. Registry `Clients\StartMenuInternet` (HKLM / HKCU / WOW6432Node): the
 *      canonical list of browsers registered on Windows. Each subkey has a
 *      display name in its default value and the executable in
 *      `shell\open\command`.
 *   2. Registry `...\CurrentVersion\App Paths\<exe>` for a known list of
 *      browser executables, as a fallback for installs that skipped the
 *      StartMenuInternet registration.
 *
 * Anything not found is not shown — the list never invents entries. All
 * parsing helpers are pure so they can be unit-tested without touching the
 * real registry.
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { basename } from 'node:path'
import { logger } from '../main/logger'

export interface DetectedBrowser {
  id: string
  name: string
  exePath: string
}

const START_MENU_KEYS = [
  'HKLM\\SOFTWARE\\Clients\\StartMenuInternet',
  'HKCU\\SOFTWARE\\Clients\\StartMenuInternet',
  'HKLM\\SOFTWARE\\WOW6432Node\\Clients\\StartMenuInternet',
] as const

const APP_PATH_KEYS = [
  'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths',
  'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths',
] as const

const APP_PATH_EXES: ReadonlyArray<{ exe: string; name: string }> = [
  { exe: 'msedge.exe', name: 'Microsoft Edge' },
  { exe: 'chrome.exe', name: 'Google Chrome' },
  { exe: 'firefox.exe', name: 'Mozilla Firefox' },
  { exe: 'brave.exe', name: 'Brave' },
  { exe: 'opera.exe', name: 'Opera' },
  { exe: 'vivaldi.exe', name: 'Vivaldi' },
  { exe: '360se.exe', name: '360 Secure Browser' },
  { exe: '360chrome.exe', name: '360 Extreme Browser' },
  { exe: 'qqbrowser.exe', name: 'QQ Browser' },
  { exe: 'qqbrowserpro.exe', name: 'QQ Browser Pro' },
  { exe: 'quark.exe', name: 'Quark' },
  { exe: 'sogouexplorer.exe', name: 'Sogou Explorer' },
  { exe: '2345explorer.exe', name: '2345 Explorer' },
  { exe: 'maxthon.exe', name: 'Maxthon' },
]

const CACHE_TTL_MS = 60_000

// ---------------------------------------------------------------------------
// Pure parsing helpers
// ---------------------------------------------------------------------------

/** Extract the executable path from a `shell\open\command` registry value. */
export function parseCommandExe(command: string): string | null {
  const text = command.trim()
  if (!text) return null
  if (text.startsWith('"')) {
    const end = text.indexOf('"', 1)
    const inner = end > 1 ? text.slice(1, end).trim() : ''
    return inner.length > 0 ? inner : null
  }
  const match = /^(.+?\.exe)(?:\s|$)/i.exec(text)
  return match?.[1] ? match[1].trim() : null
}

const HIVE_ALIASES: Record<string, string> = {
  hklm: 'hkey_local_machine',
  hkcu: 'hkey_current_user',
  hkcr: 'hkey_classes_root',
  hku: 'hkey_users',
  hkcc: 'hkey_current_config',
}

/**
 * `reg query HKLM\...` echoes `HKEY_LOCAL_MACHINE\...` in its output, so both
 * sides are normalised to the long hive name before comparing.
 */
function normalizeRegPath(path: string): string {
  const lower = path.toLowerCase()
  const slash = lower.indexOf('\\')
  const root = slash === -1 ? lower : lower.slice(0, slash)
  const alias = HIVE_ALIASES[root]
  return alias ? `${alias}${lower.slice(root.length)}` : lower
}

/** List direct child key names of `parentKey` from `reg query <parentKey>` output. */
export function parseRegSubkeys(output: string, parentKey: string): string[] {
  const prefix = `${normalizeRegPath(parentKey)}\\`
  const seen = new Set<string>()
  const result: string[] = []
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const normalizedLine = normalizeRegPath(line)
    if (!normalizedLine.startsWith(prefix)) continue
    const rest = line.slice(prefix.length)
    const leaf = rest.split('\\')[0]
    if (!leaf) continue
    const key = leaf.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(leaf)
  }
  return result
}

/** Read the `(Default)` string from `reg query <key> /ve` output. */
export function parseRegDefaultValue(output: string): string | null {
  for (const rawLine of output.split(/\r?\n/)) {
    const match = /\bREG_(?:EXPAND_)?SZ\s+(.+)$/.exec(rawLine.trim())
    if (!match?.[1]) continue
    const value = match[1].trim()
    if (value) return value
  }
  return null
}

/**
 * `reg.exe` writes in the console output code page (GBK on Chinese Windows,
 * OEM 437 on English). Try strict UTF-8 first and fall back to GBK.
 */
export function decodeRegOutput(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    try {
      return new TextDecoder('gbk').decode(bytes)
    } catch {
      return Buffer.from(bytes).toString('latin1')
    }
  }
}

/** Stable browser id derived from the executable name (`chrome.exe` -> `chrome`). */
export function browserIdFromExe(exePath: string): string {
  const base = basename(exePath)
    .replace(/\.exe$/i, '')
    .toLowerCase()
  const slug = base.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return slug || 'browser'
}

/**
 * Resolve the `linkBrowser` setting against the detected list.
 * `system` (or empty) -> system default. An id that is not installed falls
 * back to the system default with `fellBack: true`.
 */
export function resolveBrowserChoice<T extends { id: string }>(
  browsers: readonly T[],
  choice: string | undefined,
): { browser: T | null; fellBack: boolean } {
  if (!choice || choice === 'system') return { browser: null, fellBack: false }
  const found = browsers.find((browser) => browser.id === choice) ?? null
  return found ? { browser: found, fellBack: false } : { browser: null, fellBack: true }
}

// ---------------------------------------------------------------------------
// Registry access
// ---------------------------------------------------------------------------

function decodeStdout(stdout: Buffer | string): string {
  return typeof stdout === 'string'
    ? stdout
    : decodeRegOutput(new Uint8Array(stdout.buffer, stdout.byteOffset, stdout.byteLength))
}

function runRegQuery(...args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      execFile(
        'reg',
        ['query', ...args],
        { windowsHide: true, timeout: 4000, maxBuffer: 8 * 1024 * 1024, encoding: 'buffer' },
        (error, stdout) => {
          if (error) {
            resolve(null)
            return
          }
          resolve(decodeStdout(stdout))
        },
      )
    } catch {
      // Some locked-down environments refuse to spawn reg.exe (EPERM). Treat it
      // as "no registry answer" so the filesystem fallback can still run.
      resolve(null)
    }
  })
}

/**
 * Last-resort fallback: well-known install locations for the major browsers.
 * Only paths whose executable actually exists are reported, so the list still
 * reflects what is installed even when registry access is unavailable or an
 * installer skipped the StartMenuInternet registration.
 */
export function filesystemBrowserCandidates(
  env: Record<string, string | undefined> = process.env,
): Array<{ name: string; exePath: string }> {
  const pf = env['ProgramFiles'] ?? 'C:\\Program Files'
  const pf86 = env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'
  const local = env['LOCALAPPDATA'] ?? ''
  const at = (...parts: string[]): string => parts.join('\\')
  const candidates: Array<{ name: string; exePath: string }> = [
    { name: 'Google Chrome', exePath: at(pf, 'Google\\Chrome\\Application\\chrome.exe') },
    { name: 'Google Chrome', exePath: at(pf86, 'Google\\Chrome\\Application\\chrome.exe') },
    { name: 'Microsoft Edge', exePath: at(pf86, 'Microsoft\\Edge\\Application\\msedge.exe') },
    { name: 'Microsoft Edge', exePath: at(pf, 'Microsoft\\Edge\\Application\\msedge.exe') },
    { name: 'Mozilla Firefox', exePath: at(pf, 'Mozilla Firefox\\firefox.exe') },
    { name: 'Mozilla Firefox', exePath: at(pf86, 'Mozilla Firefox\\firefox.exe') },
    { name: 'Brave', exePath: at(pf, 'BraveSoftware\\Brave-Browser\\Application\\brave.exe') },
    { name: 'Brave', exePath: at(pf86, 'BraveSoftware\\Brave-Browser\\Application\\brave.exe') },
    { name: 'Opera', exePath: at(pf, 'Opera\\opera.exe') },
    { name: 'QQ Browser', exePath: at(pf86, 'Tencent\\QQBrowser\\QQBrowser.exe') },
    { name: 'QQ Browser', exePath: at(pf, 'Tencent\\QQBrowser\\QQBrowser.exe') },
    { name: '360 Secure Browser', exePath: at(pf86, '360\\360se6\\Application\\360se.exe') },
    {
      name: '360 Extreme Browser',
      exePath: at(pf86, '360\\360Chrome\\Chrome\\Application\\360chrome.exe'),
    },
    { name: 'Sogou Explorer', exePath: at(pf86, 'SogouExplorer\\SogouExplorer.exe') },
    { name: 'Maxthon', exePath: at(pf, 'Maxthon\\Maxthon.exe') },
  ]
  if (local) {
    candidates.push(
      { name: 'Google Chrome', exePath: at(local, 'Google\\Chrome\\Application\\chrome.exe') },
      { name: 'Brave', exePath: at(local, 'BraveSoftware\\Brave-Browser\\Application\\brave.exe') },
      { name: 'Opera', exePath: at(local, 'Programs\\Opera\\opera.exe') },
      { name: 'Vivaldi', exePath: at(local, 'Vivaldi\\Application\\vivaldi.exe') },
      { name: 'Vivaldi', exePath: at(local, 'Programs\\Vivaldi\\Application\\vivaldi.exe') },
    )
  }
  return candidates
}

function cleanName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim()
}

async function detectInstalledBrowsers(): Promise<DetectedBrowser[]> {
  if (process.platform !== 'win32') return []
  const byExePath = new Map<string, DetectedBrowser>()

  const register = (name: string, exePath: string): void => {
    const trimmed = exePath.replace(/^"|"$/g, '').trim()
    if (!trimmed) return
    const key = trimmed.toLowerCase()
    if (byExePath.has(key)) return
    if (!existsSync(trimmed)) return
    const id = browserIdFromExe(trimmed)
    byExePath.set(key, { id, name: cleanName(name) || id, exePath: trimmed })
  }

  const startMenuTasks = START_MENU_KEYS.map(async (parent) => {
    const listing = await runRegQuery(parent)
    if (!listing) return
    for (const leaf of parseRegSubkeys(listing, parent)) {
      const subKey = `${parent}\\${leaf}`
      const [nameOut, commandOut] = await Promise.all([
        runRegQuery(subKey, '/ve'),
        runRegQuery(`${subKey}\\shell\\open\\command`, '/ve'),
      ])
      const command = commandOut ? parseRegDefaultValue(commandOut) : null
      const exePath = command ? parseCommandExe(command) : null
      if (!exePath) continue
      const name = (nameOut && parseRegDefaultValue(nameOut)) || leaf
      register(name, exePath)
    }
  })

  const appPathTasks: Array<Promise<void>> = []
  for (const parent of APP_PATH_KEYS) {
    for (const entry of APP_PATH_EXES) {
      appPathTasks.push(
        (async () => {
          const out = await runRegQuery(`${parent}\\${entry.exe}`, '/ve')
          if (!out) return
          const value = parseRegDefaultValue(out)
          if (value) register(entry.name, value)
        })(),
      )
    }
  }

  await Promise.all([...startMenuTasks, ...appPathTasks])

  // Registry unavailable or entry missing: probe the standard install folders.
  for (const candidate of filesystemBrowserCandidates()) {
    if (existsSync(candidate.exePath)) register(candidate.name, candidate.exePath)
  }

  const sorted = [...byExePath.values()].sort((a, b) =>
    a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }),
  )
  const seenIds = new Set<string>()
  const unique: DetectedBrowser[] = []
  for (const browser of sorted) {
    if (seenIds.has(browser.id)) continue
    seenIds.add(browser.id)
    unique.push(browser)
  }
  return unique
}

// ---------------------------------------------------------------------------
// Cached public API
// ---------------------------------------------------------------------------

const cache: { at: number; list: DetectedBrowser[]; pending: Promise<DetectedBrowser[]> | null } = {
  at: 0,
  list: [],
  pending: null,
}

export async function getInstalledBrowsers(
  options: { refresh?: boolean } = {},
): Promise<DetectedBrowser[]> {
  const now = Date.now()
  if (options.refresh) {
    cache.at = 0
    cache.list = []
  } else if (cache.at > 0 && now - cache.at < CACHE_TTL_MS) {
    return cache.list
  }
  if (!cache.pending) {
    cache.pending = detectInstalledBrowsers()
      .then((list) => {
        cache.list = list
        cache.at = Date.now()
        return list
      })
      .catch((error: unknown) => {
        logger.warn('browser detection failed', error)
        cache.list = []
        cache.at = Date.now()
        return []
      })
      .finally(() => {
        cache.pending = null
      })
  }
  return cache.pending
}
