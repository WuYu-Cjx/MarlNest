/**
 * Attachment IPC handlers (S27–S31): pick dialog, path/bytes ingest, drafts,
 * discard, explicit open/save. Previews are served by the `app://` protocol;
 * nothing here returns a real filesystem path to the renderer.
 */
import { copyFile } from 'node:fs/promises'
import { dialog, shell } from 'electron'
import { IPC_CHANNELS } from '@shared/ipc'
import type {
  AttachmentAddBytesInput,
  AttachmentAddResult,
  AttachmentPickOptions,
  AttachmentSaveResult,
} from '@shared/attachments'
import { getAttachmentService } from '../services/attachment'
import { createRepositories } from '../services/db/repositories'
import { getDb } from '../services/db'
import { AppError } from '../services/errors'
import { getMainWindow } from '../main/window'
import { registerHandler } from './handle'

function requireRoomId(roomId: unknown): string {
  if (typeof roomId !== 'string' || !roomId) {
    throw new AppError('INVALID_ARGUMENT', 'roomId is required')
  }
  const room = createRepositories(getDb()).rooms.get(roomId)
  if (!room) throw new AppError('NOT_FOUND', 'room not found')
  return room.id
}

export function registerAttachmentIpc(): void {
  registerHandler(
    IPC_CHANNELS.attachmentsPick,
    async (roomId, rawOptions): Promise<AttachmentAddResult> => {
      const id = requireRoomId(roomId)
      const options =
        rawOptions && typeof rawOptions === 'object'
          ? (rawOptions as AttachmentPickOptions)
          : ({} as AttachmentPickOptions)
      const multiple = options.multiple !== false
      const properties: Array<'openFile' | 'multiSelections'> = multiple
        ? ['openFile', 'multiSelections']
        : ['openFile']
      const owner = getMainWindow()
      const picked =
        owner && !owner.isDestroyed()
          ? await dialog.showOpenDialog(owner, { properties })
          : await dialog.showOpenDialog({ properties })
      if (picked.canceled || picked.filePaths.length === 0) {
        return { accepted: [], rejected: [] }
      }
      return getAttachmentService().addPaths(id, picked.filePaths)
    },
  )

  registerHandler(
    IPC_CHANNELS.attachmentsAddPaths,
    async (roomId, rawPaths): Promise<AttachmentAddResult> => {
      const id = requireRoomId(roomId)
      if (!Array.isArray(rawPaths)) {
        throw new AppError('INVALID_ARGUMENT', 'paths must be an array')
      }
      const paths = rawPaths.filter(
        (item): item is string => typeof item === 'string' && item.length > 0,
      )
      return getAttachmentService().addPaths(id, paths)
    },
  )

  registerHandler(
    IPC_CHANNELS.attachmentsAddBytes,
    async (rawInput): Promise<AttachmentAddResult> => {
      if (!rawInput || typeof rawInput !== 'object') {
        throw new AppError('INVALID_ARGUMENT', 'input must be an object')
      }
      const input = rawInput as AttachmentAddBytesInput
      const id = requireRoomId(input.roomId)
      const bytes =
        input.bytes instanceof Uint8Array
          ? input.bytes
          : new Uint8Array((input.bytes as ArrayBuffer | undefined) ?? new ArrayBuffer(0))
      return getAttachmentService().addBytes({
        roomId: id,
        fileName: typeof input.fileName === 'string' ? input.fileName : 'file',
        mime: typeof input.mime === 'string' ? input.mime : undefined,
        bytes,
      })
    },
  )

  registerHandler(IPC_CHANNELS.attachmentsListDrafts, (roomId) => {
    const id = requireRoomId(roomId)
    return getAttachmentService().listDrafts(id)
  })

  registerHandler(IPC_CHANNELS.attachmentsDiscard, async (id) => {
    await getAttachmentService().discard(typeof id === 'string' ? id : '')
  })

  registerHandler(IPC_CHANNELS.attachmentsOpen, async (id) => {
    const file = getAttachmentService().getStoredFile(typeof id === 'string' ? id : '')
    const failure = await shell.openPath(file.absPath)
    if (failure) throw new AppError('OPEN_FAILED', failure)
  })

  registerHandler(IPC_CHANNELS.attachmentsSave, async (id): Promise<AttachmentSaveResult> => {
    const service = getAttachmentService()
    const file = service.getStoredFile(typeof id === 'string' ? id : '')
    const owner = getMainWindow()
    const saveOptions = { defaultPath: file.fileName }
    const picked =
      owner && !owner.isDestroyed()
        ? await dialog.showSaveDialog(owner, saveOptions)
        : await dialog.showSaveDialog(saveOptions)
    if (picked.canceled || !picked.filePath) return { saved: false, path: '' }
    await copyFile(file.absPath, picked.filePath)
    return { saved: true, path: picked.filePath }
  })
}
