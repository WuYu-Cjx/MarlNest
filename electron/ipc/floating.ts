/** Window-control IPC for the floating renderer (S52). */
import { IPC_CHANNELS } from '@shared/ipc'
import { hideFloatingWindow, showFloatingWindow } from '../main/floating'
import { showMainWindow } from '../main/window'
import { registerHandler } from './handle'

export function registerFloatingIpc(): void {
  registerHandler(IPC_CHANNELS.floatingShow, () => {
    showFloatingWindow()
  })
  registerHandler(IPC_CHANNELS.floatingHide, () => {
    hideFloatingWindow()
  })
  registerHandler(IPC_CHANNELS.floatingFocusMain, () => {
    showMainWindow()
  })
}
