/**
 * Settings service (S11).
 *
 * - All keys and defaults live in `shared/defaults.ts` (single source of truth)
 * - In-memory cache: `get` never touches disk; `set` writes DB + cache + broadcasts
 * - Unknown keys resolve to their default (or `undefined` if not declared)
 * - Change events are broadcast to all windows on `settings:changed`
 */
import type { MarlDatabase } from './db'
import { createSettingRepository, type SettingRepository } from './db/repositories/settings'
import { SETTINGS_DEFAULTS, defaultOf, type SettingKey } from '@shared/defaults'
import { IPC_CHANNELS } from '@shared/ipc'
import { broadcastToAll } from '../main/window'

type ChangeListener = (key: string, value: string) => void

let repo: SettingRepository | null = null
let cache: Record<string, string> | null = null
const listeners = new Set<ChangeListener>()

/** Initialise the settings service. Call once after the DB is open. */
export function initSettingsService(db: MarlDatabase): void {
  repo = createSettingRepository(db)
  cache = loadCache()
}

/** Initialise against a repository directly (used by tests). */
export function initSettingsServiceWithRepo(r: SettingRepository): void {
  repo = r
  cache = loadCache()
}

function loadCache(): Record<string, string> {
  if (!repo) throw new Error('settings service not initialised')
  const merged: Record<string, string> = { ...SETTINGS_DEFAULTS }
  for (const row of repo.list()) merged[row.key] = row.value
  return merged
}

function requireCache(): Record<string, string> {
  if (!cache) throw new Error('settings service not initialised')
  return cache
}

/** Raw string value for a key, falling back to its declared default. */
export function getSetting(key: SettingKey | string): string | undefined {
  const value = requireCache()[key]
  if (value !== undefined) return value
  return defaultOf(key)
}

/** All current values (defaults merged with persisted overrides). */
export function getAllSettings(): Record<string, string> {
  return { ...requireCache() }
}

/** Persist a value, update the cache, notify listeners and broadcast. */
export function setSetting(key: SettingKey | string, value: string): void {
  if (!repo) throw new Error('settings service not initialised')
  const previous = requireCache()[key]
  repo.set(key, value)
  requireCache()[key] = value
  if (previous !== value) {
    for (const listener of listeners) listener(key, value)
    broadcastToAll(IPC_CHANNELS.settingsChanged, { key, value })
  }
}

/** Remove a key, reverting it to its default. */
export function resetSetting(key: SettingKey | string): void {
  if (!repo) throw new Error('settings service not initialised')
  repo.remove(key)
  const value = defaultOf(key)
  if (value !== undefined) {
    requireCache()[key] = value
    for (const listener of listeners) listener(key, value)
    broadcastToAll(IPC_CHANNELS.settingsChanged, { key, value })
  }
}

export function onSettingChanged(listener: ChangeListener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
