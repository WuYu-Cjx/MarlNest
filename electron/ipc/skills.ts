/** Skill registry IPC (S56–S58). */
import { dialog } from 'electron'
import { IPC_CHANNELS } from '@shared/ipc'
import type { SkillImportInput } from '@shared/skills'
import { AppError } from '../services/errors'
import { getSkillService, importSkillSource } from '../services/skills'
import { getMainWindow } from '../main/window'
import { registerHandler } from './handle'

export function registerSkillIpc(): void {
  registerHandler(IPC_CHANNELS.skillsList, () => getSkillService().list())
  registerHandler(IPC_CHANNELS.skillsGet, (id) => getSkillService().get(String(id ?? '')))

  registerHandler(IPC_CHANNELS.skillsAttach, (memberId, skillId) => {
    getSkillService().attach(String(memberId ?? ''), String(skillId ?? ''))
  })
  registerHandler(IPC_CHANNELS.skillsDetach, (memberId, skillId) => {
    getSkillService().detach(String(memberId ?? ''), String(skillId ?? ''))
  })
  registerHandler(IPC_CHANNELS.skillsSetEnabled, (id, enabled) =>
    getSkillService().setEnabled(String(id ?? ''), enabled === true),
  )
  registerHandler(IPC_CHANNELS.skillsConfirmRisk, (id) =>
    getSkillService().confirmRisk(String(id ?? '')),
  )
  registerHandler(IPC_CHANNELS.skillsRemove, (id) => {
    getSkillService().remove(String(id ?? ''))
  })

  registerHandler(IPC_CHANNELS.skillsPick, async () => {
    const owner = getMainWindow()
    const options = {
      title: 'Import skill',
      properties: ['openFile', 'openDirectory'] as Array<'openFile' | 'openDirectory'>,
      filters: [
        { name: 'Skill package', extensions: ['zip', 'skill'] },
        { name: 'All files', extensions: ['*'] },
      ],
    }
    const picked =
      owner && !owner.isDestroyed()
        ? await dialog.showOpenDialog(owner, options)
        : await dialog.showOpenDialog(options)
    if (picked.canceled || picked.filePaths.length === 0) return null
    return picked.filePaths[0] ?? null
  })

  registerHandler(IPC_CHANNELS.skillsImport, async (rawInput) => {
    if (!rawInput || typeof rawInput !== 'object') {
      throw new AppError('INVALID_ARGUMENT', 'input must be an object')
    }
    const input = rawInput as Partial<SkillImportInput>
    const sourcePath = typeof input.sourcePath === 'string' ? input.sourcePath.trim() : ''
    const conflict = input.conflict === 'overwrite' ? 'overwrite' : 'rename'
    return importSkillSource(getSkillService(), sourcePath, conflict)
  })
}
