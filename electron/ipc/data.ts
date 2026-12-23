/** Data cleanup IPC handlers (S64). */
import { dialog } from 'electron'
import { IPC_CHANNELS } from '@shared/ipc'
import type { ExportBackupResult } from '@shared/cleanup'
import { getCleanupService } from '../services/cleanup'
import { registerHandler } from './handle'

export function registerDataIpc(): void {
  registerHandler(IPC_CHANNELS.dataPreview, () => getCleanupService().preview())
  registerHandler(IPC_CHANNELS.dataClearChats, (input) => getCleanupService().clearChats(input))
  registerHandler(IPC_CHANNELS.dataExport, async (): Promise<ExportBackupResult | null> => {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const result = await dialog.showSaveDialog({
      title: '导出 Marl 备份',
      defaultPath: `marl-backup-${stamp}.zip`,
      filters: [{ name: 'ZIP 备份', extensions: ['zip'] }],
    })
    if (result.canceled || !result.filePath) return null
    return getCleanupService().exportBackup(result.filePath)
  })
}
