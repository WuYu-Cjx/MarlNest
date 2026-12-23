import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ConversationSettings } from '@shared/conversation'
import { reportIpcError, unwrap } from '@/lib/ipc'
import { toast } from '@/stores/toast'

export interface WorkspacePicker {
  /** Open the native folder chooser and persist the choice for this conversation. */
  pick: () => Promise<void>
  /** Reset to the whole-computer default. */
  clear: () => Promise<void>
  busy: boolean
}

/**
 * Per-conversation task folder (workspaceDir) picker shared by direct chat and
 * team rooms. The folder lives on the composer toolbar, so this hook mirrors
 * the old settings-dialog behaviour: choose a folder, persist it immediately
 * and push the updated settings back into the room list.
 */
export function useWorkspacePicker(
  roomId: string | null | undefined,
  onUpdated: (roomId: string, settings: ConversationSettings) => void,
): WorkspacePicker {
  const { t } = useTranslation('chat')
  const [busy, setBusy] = useState(false)

  const patch = useCallback(
    async (workspaceDir: string): Promise<void> => {
      const bridge = window.marl?.conversation
      if (!bridge || !roomId) return
      try {
        const next = await unwrap(bridge.updateSettings({ roomId, workspaceDir }))
        onUpdated(roomId, next)
      } catch (error) {
        reportIpcError(error)
        toast({ title: t('settings.saveFailed'), variant: 'error' })
      }
    },
    [onUpdated, roomId, t],
  )

  const pick = useCallback(async (): Promise<void> => {
    const bridge = window.marl?.conversation
    if (!bridge || !roomId) return
    setBusy(true)
    try {
      const picked = await unwrap(bridge.pickWorkspace())
      if (picked) await patch(picked)
    } catch (error) {
      reportIpcError(error)
    } finally {
      setBusy(false)
    }
  }, [patch, roomId])

  const clear = useCallback(async (): Promise<void> => {
    setBusy(true)
    try {
      await patch('')
    } finally {
      setBusy(false)
    }
  }, [patch])

  return { pick, clear, busy }
}
