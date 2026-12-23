import type { IpcErrorCode } from '@shared/ipc'

/**
 * Errors that are safe to surface to the renderer. Anything else thrown
 * inside an IPC handler is reported to the renderer as a generic INTERNAL
 * error so stack traces and paths never leak into the UI.
 */
export class AppError extends Error {
  readonly code: IpcErrorCode

  constructor(code: IpcErrorCode, message: string) {
    super(message)
    this.name = 'AppError'
    this.code = code
  }
}
