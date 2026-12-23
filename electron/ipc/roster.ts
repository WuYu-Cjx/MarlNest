/**
 * Positions and members IPC handlers (S32–S34). Mutations broadcast
 * `roster:changed` so every members/team view refreshes.
 */
import { IPC_CHANNELS } from '@shared/ipc'
import { broadcastToAll } from '../main/window'
import { getRosterService } from '../services/roster'
import { registerHandler } from './handle'

function changed<T>(result: T): T {
  broadcastToAll(IPC_CHANNELS.rosterChanged, null)
  return result
}

export function registerRosterIpc(): void {
  registerHandler(IPC_CHANNELS.rosterListPositions, () => getRosterService().listPositions())
  registerHandler(IPC_CHANNELS.rosterCreatePosition, (input) =>
    changed(getRosterService().createPosition(input)),
  )
  registerHandler(IPC_CHANNELS.rosterUpdatePosition, (input) =>
    changed(getRosterService().updatePosition(input)),
  )
  registerHandler(IPC_CHANNELS.rosterRemovePosition, (id) => {
    getRosterService().removePosition(id)
    broadcastToAll(IPC_CHANNELS.rosterChanged, null)
  })
  registerHandler(IPC_CHANNELS.rosterListMembers, () => getRosterService().listMembers())
  registerHandler(IPC_CHANNELS.rosterCreateMember, (input) =>
    changed(getRosterService().createMember(input)),
  )
  registerHandler(IPC_CHANNELS.rosterUpdateMember, (input) =>
    changed(getRosterService().updateMember(input)),
  )
  registerHandler(IPC_CHANNELS.rosterRemoveMember, (id) => {
    getRosterService().removeMember(id)
    broadcastToAll(IPC_CHANNELS.rosterChanged, null)
  })
}
