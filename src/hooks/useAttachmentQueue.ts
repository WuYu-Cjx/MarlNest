import { useCallback, useEffect, useRef, useState } from 'react'
import type { AttachmentReject, AttachmentView } from '@shared/attachments'
import { attachmentsBridge } from '@/lib/bridges'
import { reportIpcError, unwrap } from '@/lib/ipc'

export interface AttachmentQueue {
  attachments: AttachmentView[]
  rejected: AttachmentReject[]
  busy: boolean
  refresh: () => Promise<void>
  pick: () => Promise<void>
  addFiles: (files: File[]) => Promise<void>
  remove: (id: string) => Promise<void>
  removeMany: (ids: string[]) => Promise<void>
  clearRejects: () => void
  /** Drop local queue state after a successful send (rows are now message-bound). */
  reset: () => void
}

function pastedFileName(file: File): string {
  if (file.name && file.name.trim()) return file.name.trim()
  const rawExt = (file.type.split('/')[1] ?? 'png').replace(/[^a-z0-9]/gi, '').slice(0, 8)
  const ext = rawExt || 'png'
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
  return `pasted-${stamp}.${ext}`
}

/**
 * Draft attachment queue for one room (S28): picks via the system dialog,
 * ingests dropped/pasted files, follows `attachments:changed` broadcasts for
 * thumbnails/keyframes and discards drafts when removed.
 */
export function useAttachmentQueue(roomId: string | null): AttachmentQueue {
  const [attachments, setAttachments] = useState<AttachmentView[]>([])
  const [rejected, setRejected] = useState<AttachmentReject[]>([])
  const [busyCount, setBusyCount] = useState(0)
  const roomRef = useRef<string | null>(roomId)

  useEffect(() => {
    roomRef.current = roomId
  }, [roomId])

  const refresh = useCallback(async (): Promise<void> => {
    const bridge = attachmentsBridge()
    const target = roomRef.current
    if (!bridge || !target) {
      setAttachments([])
      return
    }
    try {
      const list = await unwrap(bridge.listDrafts(target))
      if (roomRef.current === target) setAttachments(list)
    } catch (error) {
      if (roomRef.current === target) reportIpcError(error)
    }
  }, [])

  useEffect(() => {
    setAttachments([])
    setRejected([])
    void refresh()
  }, [roomId, refresh])

  useEffect(() => {
    const bridge = attachmentsBridge()
    if (!bridge?.onChanged) return
    return bridge.onChanged((event) => {
      if (event.roomId === roomRef.current) void refresh()
    })
  }, [refresh])

  const begin = useCallback(() => setBusyCount((count) => count + 1), [])
  const end = useCallback(() => setBusyCount((count) => Math.max(0, count - 1)), [])

  const appendAccepted = useCallback(
    (target: string, accepted: AttachmentView[], rejects: AttachmentReject[]): void => {
      if (roomRef.current !== target) return
      setAttachments((prev) => {
        const next = prev.slice()
        for (const item of accepted) {
          if (!next.some((existing) => existing.id === item.id)) next.push(item)
        }
        return next
      })
      setRejected(rejects)
    },
    [],
  )

  const addFiles = useCallback(
    async (files: File[]): Promise<void> => {
      const bridge = attachmentsBridge()
      const target = roomRef.current
      if (!bridge || !target || files.length === 0) return
      begin()
      try {
        const paths: string[] = []
        const blobs: File[] = []
        for (const file of files) {
          const path = bridge.pathForFile(file)
          if (path) paths.push(path)
          else blobs.push(file)
        }
        const accepted: AttachmentView[] = []
        const rejects: AttachmentReject[] = []
        if (paths.length > 0) {
          const result = await unwrap(bridge.addPaths(target, paths))
          accepted.push(...result.accepted)
          rejects.push(...result.rejected)
        }
        for (const file of blobs) {
          const fileName = pastedFileName(file)
          if (file.size > 250 * 1024 * 1024) {
            rejects.push({ fileName, code: 'too_large', limitMb: 200 })
            continue
          }
          const bytes = new Uint8Array(await file.arrayBuffer())
          const result = await unwrap(
            bridge.addBytes({
              roomId: target,
              fileName,
              mime: file.type || undefined,
              bytes,
            }),
          )
          accepted.push(...result.accepted)
          rejects.push(...result.rejected)
        }
        appendAccepted(target, accepted, rejects)
      } catch (error) {
        reportIpcError(error)
      } finally {
        end()
      }
    },
    [appendAccepted, begin, end],
  )

  const pick = useCallback(async (): Promise<void> => {
    const bridge = attachmentsBridge()
    const target = roomRef.current
    if (!bridge || !target) return
    begin()
    try {
      const result = await unwrap(bridge.pick(target, { multiple: true }))
      appendAccepted(target, result.accepted, result.rejected)
    } catch (error) {
      reportIpcError(error)
    } finally {
      end()
    }
  }, [appendAccepted, begin, end])

  const remove = useCallback(
    async (id: string): Promise<void> => {
      const bridge = attachmentsBridge()
      if (!bridge) return
      begin()
      try {
        await unwrap(bridge.discard(id))
        setAttachments((prev) => prev.filter((item) => item.id !== id))
      } catch (error) {
        reportIpcError(error)
        void refresh()
      } finally {
        end()
      }
    },
    [begin, end, refresh],
  )

  const removeMany = useCallback(
    async (ids: string[]): Promise<void> => {
      const bridge = attachmentsBridge()
      if (!bridge || ids.length === 0) return
      begin()
      try {
        for (const id of ids) {
          await unwrap(bridge.discard(id))
          setAttachments((prev) => prev.filter((item) => item.id !== id))
        }
      } catch (error) {
        reportIpcError(error)
        void refresh()
      } finally {
        end()
      }
    },
    [begin, end, refresh],
  )

  const clearRejects = useCallback(() => setRejected([]), [])

  const reset = useCallback(() => {
    setAttachments([])
    setRejected([])
    setRejected([])
  }, [])

  return {
    attachments,
    rejected,
    busy: busyCount > 0,
    refresh,
    pick,
    addFiles,
    remove,
    removeMany,
    clearRejects,
    reset,
  }
}
