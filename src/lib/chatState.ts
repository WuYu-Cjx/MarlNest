import type { RunStatus } from '@shared/types'

/** Tri-state send button model shared by every composer (S24). */
export type ComposerRunState = 'idle' | 'running' | 'paused'

export function composerRunState(status: RunStatus | null | undefined): ComposerRunState {
  if (status === 'running') return 'running'
  if (status === 'paused' || status === 'paused_limit') return 'paused'
  return 'idle'
}
