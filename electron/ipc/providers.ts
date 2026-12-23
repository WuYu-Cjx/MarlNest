/**
 * Provider, model and connectivity IPC handlers (S16/S20).
 *
 * Input shapes are validated inside the services; handlers only wrap the
 * broadcast so every open window refreshes after a mutation.
 */
import { IPC_CHANNELS } from '@shared/ipc'
import { broadcastToAll } from '../main/window'
import { getLlmService } from '../services/llm'
import { getProviderService } from '../services/providers'
import { registerHandler } from './handle'

function notifyChanged<T>(result: T): T {
  broadcastToAll(IPC_CHANNELS.providersChanged, null)
  return result
}

export function registerProviderIpc(): void {
  registerHandler(IPC_CHANNELS.providersList, () => getProviderService().list())

  registerHandler(IPC_CHANNELS.providersCreate, (input) =>
    notifyChanged(getProviderService().create(input)),
  )

  registerHandler(IPC_CHANNELS.providersUpdate, (input) =>
    notifyChanged(getProviderService().update(input)),
  )

  registerHandler(IPC_CHANNELS.providersRemove, (id) => {
    getProviderService().remove(id as string)
    broadcastToAll(IPC_CHANNELS.providersChanged, null)
  })

  registerHandler(IPC_CHANNELS.modelsCreate, (input) =>
    notifyChanged(getProviderService().createModel(input)),
  )

  registerHandler(IPC_CHANNELS.modelsUpdate, (input) =>
    notifyChanged(getProviderService().updateModel(input)),
  )

  registerHandler(IPC_CHANNELS.modelsRemove, (id) =>
    notifyChanged(getProviderService().removeModel(id as string)),
  )

  registerHandler(IPC_CHANNELS.llmTestConnection, (input) => getLlmService().testConnection(input))

  registerHandler(IPC_CHANNELS.llmListModels, (input) => getLlmService().discoverModels(input))
}
