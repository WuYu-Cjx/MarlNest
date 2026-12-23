/**
 * Conversation-level settings and agent approvals shared between main,
 * preload and renderer.
 *
 * Every conversation (member DM or team room) carries:
 * - `taskBrief`: persistent requirements recorded for this conversation;
 * - `permissionMode`:
 *     'full'   – execute every tool call without asking;
 *     'auto'   – only sensitive operations need user confirmation;
 *     'manual' – every tool call needs user confirmation;
 * - `workspaceDir`: the working folder ('' = whole computer, default);
 * - `proactiveEnabled`: allow the agent to send proactive messages
 *   (off by default so no tokens are spent without the user's consent).
 */
import type { PermissionMode } from './types'

export type { PermissionMode }

export const PERMISSION_MODES: PermissionMode[] = ['full', 'auto', 'manual']

export interface ConversationSettings {
  taskBrief: string
  permissionMode: PermissionMode
  workspaceDir: string
  proactiveEnabled: boolean
}

export const DEFAULT_CONVERSATION_SETTINGS: ConversationSettings = {
  taskBrief: '',
  permissionMode: 'auto',
  workspaceDir: '',
  proactiveEnabled: false,
}

export function isPermissionMode(value: unknown): value is PermissionMode {
  return value === 'full' || value === 'auto' || value === 'manual'
}

export interface ConversationSettingsUpdate {
  roomId: string
  taskBrief?: string
  permissionMode?: PermissionMode
  /** Empty string resets to the whole-computer default. */
  workspaceDir?: string
  proactiveEnabled?: boolean
}

/** A file or folder produced / modified by the agent during a turn. */
export interface MessageArtifact {
  path: string
  kind: 'file' | 'directory'
}

export const MESSAGE_ARTIFACT_MAX = 50
export const TASK_BRIEF_MAX = 4000
export const WORKSPACE_DIR_MAX = 500

/** Parse `messages.artifacts_json` defensively. */
export function parseMessageArtifacts(raw: string | null | undefined): MessageArtifact[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    const result: MessageArtifact[] = []
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue
      const path = (item as { path?: unknown }).path
      const kind = (item as { kind?: unknown }).kind
      if (typeof path === 'string' && path && (kind === 'file' || kind === 'directory')) {
        result.push({ path, kind })
      }
    }
    return result.slice(0, MESSAGE_ARTIFACT_MAX)
  } catch {
    return []
  }
}

/** One tool call waiting for the user's approval. */
export interface ApprovalRequest {
  id: string
  roomId: string
  runId: string
  memberId: string | null
  memberName: string
  tool: string
  /** Short human-readable action label (localized by the renderer). */
  summary: string
  /** Detailed parameters for the confirmation card. */
  detail: string
  /** True when the operation is classified as sensitive. */
  sensitive: boolean
  createdAt: string
}

export interface ApprovalDecision {
  id: string
  approved: boolean
  /** When true, the room switches to full permission for this and later turns. */
  alwaysAllow?: boolean
}

export interface ApprovalResolvedEvent {
  id: string
  roomId: string
  approved: boolean
}

export interface ConversationChangedEvent {
  roomId: string
  kind: 'direct' | 'team'
}
