/**
 * Conversation settings, workspace folders and agent approval IPC handlers.
 */
import { dialog, shell } from 'electron'
import { IPC_CHANNELS } from '@shared/ipc'
import type { ApprovalDecision } from '@shared/conversation'
import { getChatService } from '../services/chat'
import { getConversationService } from '../services/conversation'
import { decideApproval, listPendingApprovals } from '../services/agentRuntime'
import { AppError } from '../services/errors'
import { getMainWindow } from '../main/window'
import { registerHandler } from './handle'

export function registerConversationIpc(): void {
  registerHandler(IPC_CHANNELS.roomsEnsureMemberDirect, (memberId) =>
    getChatService().ensureMemberRoom(memberId),
  )
  registerHandler(IPC_CHANNELS.conversationUpdateSettings, (input) =>
    getConversationService().updateSettings(input),
  )
  registerHandler(IPC_CHANNELS.conversationPickWorkspace, async (): Promise<string | null> => {
    const properties: Array<'openDirectory' | 'createDirectory'> = ['openDirectory', 'createDirectory']
    const owner = getMainWindow()
    const picked =
      owner && !owner.isDestroyed()
        ? await dialog.showOpenDialog(owner, { properties })
        : await dialog.showOpenDialog({ properties })
    if (picked.canceled || picked.filePaths.length === 0) return null
    return picked.filePaths[0] ?? null
  })
  registerHandler(IPC_CHANNELS.conversationOpenPath, async (path): Promise<void> => {
    if (typeof path !== 'string' || !path.trim()) {
      throw new AppError('INVALID_ARGUMENT', 'path is required')
    }
    const error = await shell.openPath(path.trim())
    if (error) throw new AppError('INTERNAL', error)
  })
  registerHandler(IPC_CHANNELS.agentListApprovals, (roomId) =>
    listPendingApprovals(typeof roomId === 'string' && roomId ? roomId : undefined),
  )
  registerHandler(IPC_CHANNELS.agentDecideApproval, (decision): void => {
    if (!decision || typeof decision !== 'object') {
      throw new AppError('INVALID_ARGUMENT', 'decision is required')
    }
    if (!decideApproval(decision as ApprovalDecision)) {
      throw new AppError('NOT_FOUND', 'approval not found')
    }
  })
}
