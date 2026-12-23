import type { IpcResult } from '@shared/ipc'
import i18n from '@/i18n'
import { toast } from '@/stores/toast'

/**
 * Renderer-side helpers for the `IpcResult` envelope (S12).
 * `unwrap` turns `{ ok: false, error }` into a typed exception so callers can
 * `try/catch` normally; `reportIpcError` surfaces a toast for fire-and-forget
 * calls (setting writes, etc.).
 */
export class IpcCallError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'IpcCallError'
    this.code = code
  }
}

export async function unwrap<T>(pending: Promise<IpcResult<T>>): Promise<T> {
  const result = await pending
  if (result.ok) return result.data
  throw new IpcCallError(result.error.code, result.error.message)
}

export function reportIpcError(error: unknown): void {
  const description =
    error instanceof IpcCallError
      ? error.message
      : error instanceof Error
        ? error.message
        : undefined
  toast({
    title: i18n.t('errors.requestFailed', { ns: 'common' }),
    description,
    variant: 'error',
  })
}
