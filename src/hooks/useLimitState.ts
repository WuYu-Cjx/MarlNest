import { useEffect, useState } from 'react'
import type { LimitState } from '@shared/dashboard'
import { reportIpcError, unwrap } from '@/lib/ipc'

/**
 * Global token quota state, kept live through `limit:state` broadcasts.
 * Returns `null` until the main process answers the initial query.
 */
export function useLimitState(): LimitState | null {
  const [state, setState] = useState<LimitState | null>(null)

  useEffect(() => {
    const bridge = window.marl?.dashboard
    if (!bridge) return
    void unwrap(bridge.getLimitState()).then(setState).catch(reportIpcError)
    return bridge.onLimitChanged(setState)
  }, [])

  return state
}
