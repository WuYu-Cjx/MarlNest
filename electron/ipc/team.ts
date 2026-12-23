/**
 * Team room, group-chat and task-board IPC handlers (S35–S38). The service
 * itself broadcasts `team:changed`, `run:state`, `chat:*`, `team:context-update`
 * and `tasks:changed`, so handlers only route calls.
 */
import { IPC_CHANNELS } from '@shared/ipc'
import { getTeamService } from '../services/team'
import { registerHandler } from './handle'

export function registerTeamIpc(): void {
  registerHandler(IPC_CHANNELS.teamListRooms, () => getTeamService().listRooms())
  registerHandler(IPC_CHANNELS.teamCreateRoom, (input) => getTeamService().createRoom(input))
  registerHandler(IPC_CHANNELS.teamUpdateRoom, (input) => getTeamService().updateRoom(input))
  registerHandler(IPC_CHANNELS.teamRemoveRoom, (id) => {
    getTeamService().removeRoom(id)
  })
  registerHandler(IPC_CHANNELS.teamAddMember, (roomId, memberId) =>
    getTeamService().addMember(roomId, memberId),
  )
  registerHandler(IPC_CHANNELS.teamRemoveMember, (roomId, memberId) =>
    getTeamService().removeMember(roomId, memberId),
  )
  registerHandler(IPC_CHANNELS.teamSend, (input) => getTeamService().send(input))
  registerHandler(IPC_CHANNELS.teamPause, (roomId) => getTeamService().pause(roomId))
  registerHandler(IPC_CHANNELS.teamResume, (roomId) => getTeamService().resume(roomId))
  registerHandler(IPC_CHANNELS.teamCancel, (roomId) => getTeamService().cancel(roomId))
  registerHandler(IPC_CHANNELS.teamGetContext, (roomId) => getTeamService().getContext(roomId))
  registerHandler(IPC_CHANNELS.tasksList, (roomId) => getTeamService().listTasks(roomId))
  registerHandler(IPC_CHANNELS.tasksCreate, (input) => getTeamService().createTask(input))
}
