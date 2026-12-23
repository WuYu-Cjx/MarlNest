/**
 * Direct-chat IPC handlers (S22–S26).
 *
 * Handlers stay thin: validation and persistence live in the chat service;
 * everything here just routes the whitelisted channels to it. Broadcasts are
 * emitted by the service itself so pause/resume/cancel and streaming share one
 * event path.
 */
import { IPC_CHANNELS } from '@shared/ipc'
import { getChatService } from '../services/chat'
import { registerHandler } from './handle'

export function registerChatIpc(): void {
  registerHandler(IPC_CHANNELS.roomsListDirect, () => getChatService().listDirectRooms())
  registerHandler(IPC_CHANNELS.roomsCreateDirect, (input) =>
    getChatService().createDirectRoom(input),
  )
  registerHandler(IPC_CHANNELS.roomsRename, (id, name) => getChatService().renameRoom(id, name))
  registerHandler(IPC_CHANNELS.roomsRemove, (id) => {
    getChatService().removeRoom(id)
  })
  registerHandler(IPC_CHANNELS.chatListMessages, (roomId) => getChatService().listMessages(roomId))
  registerHandler(IPC_CHANNELS.chatSend, (input) => getChatService().send(input))
  registerHandler(IPC_CHANNELS.chatDeleteMessage, (messageId) => {
    getChatService().deleteMessage(messageId)
  })
  registerHandler(IPC_CHANNELS.chatPause, (roomId) => getChatService().pause(roomId))
  registerHandler(IPC_CHANNELS.chatResume, (roomId) => getChatService().resume(roomId))
  registerHandler(IPC_CHANNELS.chatCancel, (roomId) => getChatService().cancel(roomId))
  registerHandler(IPC_CHANNELS.chatGetContext, (roomId) => getChatService().getContext(roomId))
}
