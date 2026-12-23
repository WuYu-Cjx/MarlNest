/**
 * IPC result envelope helpers (S12). Pure — no Electron imports, so the error
 * mapping and argument guards can be unit-tested directly.
 */
import type { IpcErrorCode, IpcResult } from '@shared/ipc'
import { AppError } from '../services/errors'

export function ok<T>(data: T): IpcResult<T> {
  return { ok: true, data }
}

export function fail(code: IpcErrorCode, message: string): IpcResult<never> {
  return { ok: false, error: { code, message } }
}

/**
 * Map any thrown value to the envelope's error shape. Only `AppError` keeps
 * its code and message; everything else becomes a generic INTERNAL error so
 * stack traces, file paths and secrets never cross the bridge.
 */
export function toIpcError(error: unknown): { code: IpcErrorCode; message: string } {
  if (error instanceof AppError) return { code: error.code, message: error.message }
  return { code: 'INTERNAL', message: 'Internal error' }
}

export function assertString(value: unknown, name: string): string {
  if (typeof value !== 'string') {
    throw new AppError('INVALID_ARGUMENT', `${name} must be a string`)
  }
  return value
}
