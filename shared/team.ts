/**
 * Team rooms, free-discussion chat, per-member context and the task board
 * (S35–S38). Pure types only.
 */
import type {
  ChatMessageView,
  ChatSendInput,
  ContextCategory,
  ContextTotals,
  RunStateView,
} from './chat'
import type { MemberView } from './roster'
import type { ModelCapability } from './providers'
import type { ConversationSettings } from './conversation'
import type { RoomMode, TaskStatus } from './types'

export interface TeamMemberView extends MemberView {
  isSecretary: boolean
}

export interface TeamRoomView {
  id: string
  name: string
  mode: RoomMode
  secretaryMemberId: string | null
  members: TeamMemberView[]
  settings: ConversationSettings
  messageCount: number
  lastPreview: string
  lastMessageAt: string | null
  createdAt: string
  updatedAt: string
  run: RunStateView | null
}

/**
 * One row of the room-creation wizard. `positionId` / `customPosition` are
 * optional overrides kept for compatibility; normal group creation omits them
 * so the member's own position (set on the member page) is used as-is.
 */
export interface TeamMemberAssignment {
  memberId: string
  positionId?: string
  customPosition?: {
    name: string
    prompt?: string
  }
}

export interface TeamRoomCreateInput {
  name?: string
  secretaryMemberId: string
  members: TeamMemberAssignment[]
}

export interface TeamRoomUpdateInput {
  roomId: string
  name?: string
  secretaryMemberId?: string
}

export interface TeamSendInput extends ChatSendInput {
  /** Explicit member ids to @mention; names in the text are also detected. */
  mentions?: string[]
  /**
   * Optional override kept for API compatibility. The UI no longer sends a
   * mode: the server picks roundtable for directed/debate messages and lets
   * the secretary decide for the rest.
   */
  mode?: RoomMode
}

export interface TeamSendResult {
  userMessage: ChatMessageView
  /** Empty at send time: member messages are created as each turn starts. */
  assistantMessages: ChatMessageView[]
  run: RunStateView
  targetMemberIds: string[]
}

export interface TeamMemberContext {
  memberId: string
  name: string
  color: string
  positionI18nKey: string | null
  positionRaw: string | null
  isSecretary: boolean
  modelId: string | null
  modelName: string | null
  ctxWindow: number
  usedTokens: number
  remainingTokens: number | null
  percent: number
  estimated: boolean
  breakdown: ContextCategory[]
  totals: ContextTotals
}

export interface TeamContextUsage {
  roomId: string
  roomType: 'team'
  members: TeamMemberContext[]
  totals: ContextTotals
  updatedAt: string | null
}

export interface TeamAddMemberInput {
  roomId: string
  memberId: string
}

export interface TaskView {
  id: string
  roomId: string
  assigneeId: string
  assigneeName: string
  title: string
  brief: string
  status: TaskStatus
  resultMessageId: string | null
  createdAt: string
  doneAt: string | null
  /** 1-based creation order number within the room (S38). */
  number: number
}

export interface TaskCreateInput {
  roomId: string
  assigneeId: string
  title: string
  brief?: string
}

export interface TasksChangedEvent {
  roomId: string
}

/** Task board columns in display order (S38). */
export const TASK_BOARD_COLUMNS: TaskStatus[] = [
  'pending',
  'running',
  'done',
  'paused',
  'cancelled',
  'failed',
]

export interface TeamMemberSummary {
  memberId: string
  name: string
  color: string
  positionI18nKey: string | null
  positionRaw: string | null
  modelName: string | null
  capabilities: ModelCapability[]
  isSecretary: boolean
}
