/**
 * Small helpers shared by repositories.
 */
import { randomUUID } from 'node:crypto'

export function newId(): string {
  return randomUUID()
}

/** ISO-8601 UTC timestamp string, stored in every `*_at`/`ts` TEXT column. */
export function nowIso(): string {
  return new Date().toISOString()
}

export interface Page<T> {
  items: T[]
  total: number
  offset: number
  limit: number
}

export function emptyPage<T>(offset: number, limit: number): Page<T> {
  return { items: [], total: 0, offset, limit }
}
