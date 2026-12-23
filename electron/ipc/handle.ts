/**
 * Typed `ipcMain.handle` wrapper (S12). Every handler is wrapped so its
 * return value travels as `IpcResult<T>` and thrown errors never reject the
 * renderer's promise; failures are logged on the main side with the real
 * cause and mapped to a safe envelope.
 */
import { ipcMain } from 'electron'
import type { IpcResult } from '@shared/ipc'
import { logger } from '../main/logger'
import { AppError } from '../services/errors'
import { ok, toIpcError } from './result'

export function registerHandler<T>(
  channel: string,
  handler: (...args: unknown[]) => T | Promise<T>,
): void {
  ipcMain.removeHandler(channel)
  ipcMain.handle(channel, async (_event, ...args: unknown[]): Promise<IpcResult<Awaited<T>>> => {
    try {
      return ok(await handler(...args))
    } catch (error) {
      const mapped = toIpcError(error)
      logger.warn(`ipc handler failed: ${channel}`, {
        code: mapped.code,
        cause: error instanceof AppError ? error.message : error,
      })
      return { ok: false, error: mapped }
    }
  })
}
