/**
 * SQLite connection + migration runner (S08).
 *
 * - better-sqlite3 (synchronous, WAL mode)
 * - `PRAGMA user_version` based migrator; each step runs in a transaction
 * - foreign keys enforced
 * - idempotent: running twice applies nothing the second time
 * - a failing step rolls back atomically and throws (startup aborts)
 */
import Database from 'better-sqlite3'
import { MIGRATIONS, type Migration } from './migrations'

export type MarlDatabase = Database.Database

let db: MarlDatabase | null = null

/** Current schema version. Equals the highest applied migration version. */
export function currentVersion(handle: MarlDatabase): number {
  return handle.pragma('user_version', { simple: true }) as number
}

function applyMigration(handle: MarlDatabase, migration: Migration): void {
  const exec = handle.transaction(() => {
    handle.exec(migration.sql)
    handle.pragma(`user_version = ${migration.version}`)
  })
  if (migration.fkOff) {
    // SQLite ignores PRAGMA foreign_keys inside a transaction, so toggle it
    // around the transaction for table rebuilds that drop an FK-referenced table.
    handle.pragma('foreign_keys = OFF')
    try {
      exec()
    } finally {
      handle.pragma('foreign_keys = ON')
    }
  } else {
    exec()
  }
}

/** Open (or create) the database and bring it up to the latest schema. */
export function openDatabase(path: string): MarlDatabase {
  const handle = new Database(path)
  try {
    handle.pragma('journal_mode = WAL')
    handle.pragma('foreign_keys = ON')

    const version = currentVersion(handle)
    const pending = MIGRATIONS.filter((m) => m.version > version)

    for (const migration of pending) {
      try {
        applyMigration(handle, migration)
      } catch (error) {
        // The transaction inside applyMigration already rolled back. Re-throw
        // with context so the caller can surface it and refuse to boot.
        throw new Error(
          `migration v${migration.version} (${migration.name}) failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        )
      }
    }
    return handle
  } catch (error) {
    handle.close()
    throw error
  }
}

/** Open the configured app database (singleton for the process lifetime). */
export function getDb(): MarlDatabase {
  if (!db) throw new Error('database not initialised: call initDb() first')
  return db
}

/** Initialise the singleton connection. Call once during app bootstrap. */
export function initDb(path: string): MarlDatabase {
  if (db) return db
  db = openDatabase(path)
  return db
}

/** Close the singleton (used in tests and before quit). */
export function closeDb(): void {
  if (db) {
    db.close()
    db = null
  }
}
