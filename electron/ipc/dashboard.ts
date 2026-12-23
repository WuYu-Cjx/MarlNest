/**
 * Dashboard and usage-limit IPC (S46–S51). Read-only aggregation plus the
 * explicit user actions on a pending limit confirmation.
 */
import { IPC_CHANNELS } from '@shared/ipc'
import type { LimitCheckInput } from '@shared/dashboard'
import { getDashboardService } from '../services/dashboard'
import { registerHandler } from './handle'

export function registerDashboardIpc(): void {
  registerHandler(IPC_CHANNELS.dashboardGet, (range) => getDashboardService().getDashboard(range))
  registerHandler(IPC_CHANNELS.limitGet, () => getDashboardService().getLimitState())
  registerHandler(IPC_CHANNELS.limitCheck, (input) =>
    getDashboardService().checkLimit(input as LimitCheckInput),
  )
  registerHandler(IPC_CHANNELS.limitConfirm, (input) =>
    getDashboardService().confirmLimit(input as LimitCheckInput),
  )
  registerHandler(IPC_CHANNELS.limitRaise, (limitValue) =>
    getDashboardService().raiseLimit(Number(limitValue)),
  )
  registerHandler(IPC_CHANNELS.limitCancel, (roomId, reservationId) => {
    getDashboardService().cancelRequest(String(roomId), reservationId as string | undefined)
  })
}
