import { useCallback, useSyncExternalStore } from 'react'
import { SETTINGS_DEFAULTS } from '@shared/defaults'
import { settingsBridge } from '@/lib/bridges'
import { reportIpcError, unwrap } from '@/lib/ipc'

/**
 * Settings bridge backed by `window.marl.settings` (S12/S13).
 *
 * The full settings map is cached client-side and kept in sync via the
 * `settings:changed` broadcast, so every `useSetting(key)` subscription reads
 * from one shared snapshot (no per-key round-trips). Writes are optimistic and
 * surface a toast when the main process rejects them.
 */

type Listener = () => void

let snapshot: Record<string, string> = { ...SETTINGS_DEFAULTS }
let initialised = false
const listeners = new Set<Listener>()

function emit(): void {
  for (const listener of listeners) listener()
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getSnapshot(): Record<string, string> {
  return snapshot
}

/** Load all settings once and subscribe to change broadcasts. Safe to call repeatedly. */
export function initSettings(): void {
  if (initialised) return
  initialised = true

  const bridge = settingsBridge()
  if (!bridge) return

  void unwrap(bridge.getAll())
    .then((all) => {
      snapshot = { ...SETTINGS_DEFAULTS, ...all }
      emit()
    })
    .catch(reportIpcError)

  bridge.onChanged((change) => {
    snapshot = { ...snapshot, [change.key]: change.value }
    emit()
  })
}

function useSettingsSnapshot(): Record<string, string> {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

export type SettingValue = string | undefined

export interface UseSettingResult {
  value: SettingValue
  /** Set the raw string value (persists + broadcasts). */
  set: (value: string) => void
  /** Reset the key back to its default. */
  reset: () => void
}

/** Read a single setting and get a setter. Returns the default until loaded. */
export function useSetting(key: string): UseSettingResult {
  const all = useSettingsSnapshot()
  const value = all[key] ?? SETTINGS_DEFAULTS[key]

  const set = useCallback(
    (next: string) => {
      snapshot = { ...snapshot, [key]: next }
      emit()
      const bridge = settingsBridge()
      if (!bridge) return
      void unwrap(bridge.set(key, next)).catch((error: unknown) => {
        reportIpcError(error)
      })
    },
    [key],
  )

  const reset = useCallback(() => {
    const fallback = SETTINGS_DEFAULTS[key]
    const next = { ...snapshot }
    if (fallback !== undefined) next[key] = fallback
    else delete next[key]
    snapshot = next
    emit()
    const bridge = settingsBridge()
    if (!bridge) return
    void unwrap(bridge.reset(key)).catch((error: unknown) => {
      reportIpcError(error)
    })
  }, [key])

  return { value, set, reset }
}
