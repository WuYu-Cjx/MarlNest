import type { LimitCheckInput } from '@shared/dashboard'
import { IpcCallError } from './ipc'
import { askLimitPrompt } from '@/stores/limit'

/**
 * Route a rejected send into the global limit dialog. Returns false for all
 * unrelated errors so callers can keep their existing toast handling.
 */
export function handleLimitIpcError(
  error: unknown,
  input: LimitCheckInput,
  retry: () => void,
): boolean {
  if (!(error instanceof IpcCallError)) return false
  if (error.code !== 'LIMIT_CONFIRM' && error.code !== 'LIMIT_BLOCK') return false
  askLimitPrompt({
    ...input,
    kind: error.code === 'LIMIT_CONFIRM' ? 'confirm' : 'block',
    retry,
  })
  return true
}
