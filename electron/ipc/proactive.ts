/**
 * Proactive task IPC handlers (S60–S63). The service broadcasts
 * `proactive:changed`, `proactive:missed`, `proactive:limit-skipped` and
 * `proactive:notify` directly through the shared window sink; handlers only
 * route invokes.
 */
import { IPC_CHANNELS } from '@shared/ipc'
import { getProactiveService } from '../services/proactive'
import { registerHandler } from './handle'

export function registerProactiveIpc(): void {
  registerHandler(IPC_CHANNELS.proactiveList, () => getProactiveService().list())
  registerHandler(IPC_CHANNELS.proactiveGet, (id) => getProactiveService().get(id as string))
  registerHandler(IPC_CHANNELS.proactiveCreate, (input) => getProactiveService().create(input))
  registerHandler(IPC_CHANNELS.proactiveUpdate, (id, input) =>
    getProactiveService().update(id as string, input),
  )
  registerHandler(IPC_CHANNELS.proactiveRemove, (id) => {
    getProactiveService().remove(id as string)
  })
  registerHandler(IPC_CHANNELS.proactiveSetEnabled, (id, enabled) =>
    getProactiveService().setEnabled(id as string, enabled as boolean),
  )
  registerHandler(IPC_CHANNELS.proactiveAckMissed, (taskIds) =>
    getProactiveService().ackMissed(taskIds as string[]),
  )
  registerHandler(IPC_CHANNELS.proactiveRunNow, (id) => getProactiveService().runNow(id as string))
}
