import type { MarlDatabase } from '../index'
import type { SettingRow } from '@shared/types'

/**
 * Raw key/value repository for the `settings` table (S10).
 * The typed get/set semantics (defaults, typed accessors, change events) live
 * in `electron/services/settings.ts` (S11) and wrap this repository.
 */
export function createSettingRepository(db: MarlDatabase) {
  const getStmt = db.prepare('SELECT value FROM settings WHERE key = ?')
  const upsert = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  )
  const remove = db.prepare('DELETE FROM settings WHERE key = ?')
  const all = db.prepare('SELECT key, value FROM settings ORDER BY key ASC')

  return {
    get(key: string): string | undefined {
      const row = getStmt.get(key) as { value: string } | undefined
      return row?.value
    },
    set(key: string, value: string): void {
      upsert.run(key, value)
    },
    remove(key: string): boolean {
      return remove.run(key).changes > 0
    },
    list(): SettingRow[] {
      return (all.all() as Record<string, unknown>[]).map((row) => ({
        key: row.key as string,
        value: row.value as string,
      }))
    },
  }
}

export type SettingRepository = ReturnType<typeof createSettingRepository>
