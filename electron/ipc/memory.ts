/**
 * Employee memory IPC (S40–S41). Validation and persistence live in the
 * memory service; broadcasts are emitted there on every mutation.
 */
import { IPC_CHANNELS } from '@shared/ipc'
import { getMemoryService } from '../services/memory'
import { registerHandler } from './handle'

export function registerMemoryIpc(): void {
  registerHandler(IPC_CHANNELS.memoryList, (memberId) => getMemoryService().list(memberId))
  registerHandler(IPC_CHANNELS.memoryCreate, (memberId, input) =>
    getMemoryService().create(memberId, input),
  )
  registerHandler(IPC_CHANNELS.memoryUpdate, (id, input) => getMemoryService().update(id, input))
  registerHandler(IPC_CHANNELS.memoryRemove, (id) => {
    getMemoryService().remove(id)
  })
  registerHandler(IPC_CHANNELS.memoryClear, (memberId) => getMemoryService().clear(memberId))
}
