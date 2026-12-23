import type { TFunction } from 'i18next'
import { IpcCallError } from './ipc'

/** Maps memory service AppErrors onto `memory.errors.*` copy (S40–S41). */
export function describeMemoryError(error: unknown, t: TFunction): string {
  if (error instanceof IpcCallError) {
    const message = error.message
    if (error.code === 'NOT_FOUND') return t('errors.notFound')
    if (error.code === 'INVALID_ARGUMENT') {
      if (message.includes('content is required')) return t('errors.empty')
      if (message.includes('content is too long')) return t('errors.tooLong')
      if (message.includes('content has control characters')) return t('errors.control')
      if (message.includes('invalid memory kind')) return t('errors.invalidKind')
    }
    return t('errors.failed', { message })
  }
  return t('errors.failed', {
    message: error instanceof Error ? error.message : String(error),
  })
}

export function formatMemoryTime(iso: string, locale: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  try {
    return new Intl.DateTimeFormat(locale, {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date)
  } catch {
    return date.toLocaleString()
  }
}
