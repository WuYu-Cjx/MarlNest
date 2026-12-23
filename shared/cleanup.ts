/** Data cleanup contracts (S64). */

export type CleanupScope =
  { kind: 'all' } | { kind: 'room'; roomId: string } | { kind: 'model'; modelId: string }

export interface CleanupTarget {
  /** Stable selector for the UI (room id, model id, or 'all'). */
  key: string
  scope: CleanupScope
  label: string
  roomCount: number
  messageCount: number
  /** Total on-disk attachment bytes for the matching rooms. */
  attachmentBytes: number
  /** True when a room in this target has a running/paused run. */
  active: boolean
}

export interface CleanupPreview {
  targets: CleanupTarget[]
  generatedAt: string
}

export interface ClearChatsInput {
  scope: CleanupScope
  /** Also delete usage logs belonging to the matching rooms. */
  clearUsage: boolean
  /** Also clear memories whose source room/message is being deleted. */
  clearMemory: boolean
  /** Must be true; the UI checkbox gates the confirm button. */
  acknowledged: boolean
}

export interface ClearChatsResult {
  roomsDeleted: number
  messagesDeleted: number
  attachmentsDeleted: number
  usageDeleted: number
  memoriesDeleted: number
  skippedActiveRooms: string[]
}

export interface ExportBackupResult {
  path: string
  bytes: number
}
