import { create } from 'zustand'
import type { LimitCheckInput } from '@shared/dashboard'

/**
 * Renderer-side pending limit confirmation (S51). The send call sites store
 * the exact request that was rejected; the global dialog either confirms the
 * single pass, raises the limit, or cancels and drops the retry.
 */
export interface LimitPrompt extends LimitCheckInput {
  kind: 'confirm' | 'block'
  retry: () => void
}

interface LimitPromptState {
  prompt: LimitPrompt | null
  ask: (prompt: LimitPrompt) => void
  clear: () => void
}

export const useLimitPromptStore = create<LimitPromptState>((set) => ({
  prompt: null,
  ask: (prompt) => set({ prompt }),
  clear: () => set({ prompt: null }),
}))

export function askLimitPrompt(prompt: LimitPrompt): void {
  useLimitPromptStore.getState().ask(prompt)
}
