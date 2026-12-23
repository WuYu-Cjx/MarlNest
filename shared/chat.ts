/**
 * Direct-chat domain shared between main, preload and renderer (S22–S26).
 *
 * Pure types and helpers only: no Electron/Node imports so the renderer and
 * the main-process chat engine can both import it.
 */
import type { MessageStatus, RunKind, RunStatus } from './types'
import type { UsageKind } from './types'
import type { AttachmentView } from './attachments'
import type { ModelCapability } from './providers'
import type { ConversationSettings, MessageArtifact } from './conversation'

// ---------------------------------------------------------------------------
// Context composition (S25)
// ---------------------------------------------------------------------------

export const CONTEXT_CATEGORY_KEYS = [
  'system',
  'skills',
  'memory',
  'history',
  'attachmentText',
  'media',
  'reference',
] as const
export type ContextCategoryKey = (typeof CONTEXT_CATEGORY_KEYS)[number]

export interface ContextCategory {
  key: ContextCategoryKey
  tokens: number
  count: number
}

export interface ContextTotals {
  tokensIn: number
  tokensOut: number
  requests: number
  costUsd: number
  avgTtftMs: number
}

/**
 * Composer thinking strength. 0 keeps automatic routing (no forced reasoning),
 * 1/2/3 force reasoning with low/medium/high provider effort where supported.
 */
export const THINKING_EFFORTS = [0, 1, 2, 3] as const
export type ThinkingEffort = (typeof THINKING_EFFORTS)[number]

export function normalizeThinkingEffort(value: unknown): ThinkingEffort {
  const numeric = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(numeric)) return 0
  return Math.max(0, Math.min(3, Math.round(numeric))) as ThinkingEffort
}

export interface ContextUsage {
  roomId: string
  roomType: 'direct' | 'team'
  modelId: string | null
  modelName: string | null
  ctxWindow: number
  usedTokens: number
  /** Null when the model has no declared context window. */
  remainingTokens: number | null
  /** 0–100, one decimal. 0 when ctxWindow is unknown. */
  percent: number
  /** True when `usedTokens` came from a character estimate (no request yet). */
  estimated: boolean
  breakdown: ContextCategory[]
  totals: ContextTotals
  updatedAt: string | null
}

export const CONTEXT_THRESHOLD_WARN = 70
export const CONTEXT_THRESHOLD_DANGER = 90

export function contextLevel(percent: number): 'normal' | 'warn' | 'danger' {
  if (percent > CONTEXT_THRESHOLD_DANGER) return 'danger'
  if (percent >= CONTEXT_THRESHOLD_WARN) return 'warn'
  return 'normal'
}

/** Fill every category so the UI can show a stable list. */
export function normalizeBreakdown(
  partial:
    Partial<Record<ContextCategoryKey, { tokens: number; count: number }>> | null | undefined,
): ContextCategory[] {
  return CONTEXT_CATEGORY_KEYS.map((key) => {
    const item = partial?.[key]
    return {
      key,
      tokens: Math.max(0, Math.round(item?.tokens ?? 0)),
      count: Math.max(0, Math.round(item?.count ?? 0)),
    }
  })
}

// ---------------------------------------------------------------------------
// Messages & quote snapshots (S26)
// ---------------------------------------------------------------------------

export interface ReplySnapshot {
  messageId: string
  role: 'user' | 'assistant' | 'system' | 'task_card'
  /** Model display name for assistant messages; empty for user messages. */
  speaker: string
  /** Short excerpt (≤ 80 chars) rendered in the quote block. */
  excerpt: string
  /** Original text truncated to 1000 chars, sent to the model / stored as snapshot. */
  content: string
}

export const REPLY_EXCERPT_MAX = 80
export const REPLY_CONTENT_MAX = 1000

export function truncateChars(text: string, max: number): string {
  const chars = Array.from(text)
  if (chars.length <= max) return text
  return chars.slice(0, max).join('')
}

export function buildExcerpt(text: string, max = REPLY_EXCERPT_MAX): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  const chars = Array.from(flat)
  if (chars.length <= max) return flat
  return `${chars.slice(0, max - 1).join('')}…`
}

// ---------------------------------------------------------------------------
// Prompt attachments (S29–S31)
// ---------------------------------------------------------------------------

export interface PromptMediaPart {
  mime: string
  dataBase64: string
  width: number
  height: number
}

/**
 * One attachment as prepared for a model request. Contributed by the
 * attachment service so `buildDirectContext` stays a pure function.
 */
export interface PromptAttachment {
  kind: 'image' | 'video' | 'file'
  fileName: string
  /** Text block appended to the user message (carries `[附件: 文件名]` boundaries). */
  textBlock: string
  /** Inline media for vision models (images, video keyframes). Empty when degraded. */
  media: PromptMediaPart[]
  /** Estimated tokens of the text block. */
  textTokens: number
  /** Estimated tokens of all inline media parts. */
  mediaTokens: number
  /** Number of inline media parts. */
  mediaCount: number
  /** Whether `textBlock` carries extracted text (counts toward 附件文本). */
  hasText: boolean
}

export interface ChatMessageView {
  id: string
  roomId: string
  memberId: string | null
  role: 'user' | 'assistant' | 'system' | 'task_card'
  content: string
  thinking: string
  status: MessageStatus
  modelId: string | null
  modelName: string | null
  errorCode: string | null
  tokensIn: number
  tokensOut: number
  ttftMs: number
  latencyMs: number
  costUsd: number
  runId: string | null
  createdAt: string
  replyTo: string | null
  reply: ReplySnapshot | null
  replyExists: boolean
  /** Attachments bound to this message (S27). */
  attachments: AttachmentView[]
  /** Secretary aggregation answer (S44). */
  isOneAnswer: boolean
  /** Proactive task message (S63). */
  isProactive: boolean
  /** Files / folders produced by agent tools during this turn. */
  artifacts: MessageArtifact[]
}

// ---------------------------------------------------------------------------
// Rooms & runs
// ---------------------------------------------------------------------------

export interface RunStateView {
  id: string
  roomId: string
  kind: RunKind
  status: RunStatus
  updatedAt: string
  /** Assistant message owned by a direct run, when known. */
  messageId: string | null
}

export interface DirectRoomView {
  id: string
  name: string
  /** Member that owns this DM (null for legacy model-only direct chats). */
  memberId: string | null
  memberName: string | null
  settings: ConversationSettings
  modelId: string | null
  modelName: string | null
  /** Capabilities of the bound model (`image` = can view images/frames). */
  modelCapabilities: ModelCapability[]
  providerName: string | null
  createdAt: string
  updatedAt: string
  messageCount: number
  lastPreview: string
  lastMessageAt: string | null
  run: RunStateView | null
}

export interface DirectRoomCreateInput {
  modelId: string
  name?: string
}

export interface MemberDmEnsureInput {
  memberId: string
}

export interface ChatSendInput {
  roomId: string
  /** May be empty when `attachmentIds` is non-empty. */
  content: string
  replyTo?: string | null
  /** Draft attachment ids to bind to the user message (S28). */
  attachmentIds?: string[]
  /**
   * Force deep thinking for this turn. When off, the engine starts cheap and
   * escalates to thinking / stronger models only when the first answer fails.
   */
  deepThink?: boolean
  /** 0 = automatic, 1 = low, 2 = medium, 3 = high. */
  thinkingEffort?: ThinkingEffort
}

export interface ChatSendResult {
  userMessage: ChatMessageView
  assistantMessage: ChatMessageView
  run: RunStateView
}

export interface ChatDeltaEvent {
  roomId: string
  messageId: string
  runId: string
  kind: 'text' | 'thinking'
  delta: string
}

export interface ChatMessageEvent {
  roomId: string
  message: ChatMessageView
}

export interface ChatMessageRemovedEvent {
  roomId: string
  messageId: string
}

export interface RunStateEvent {
  roomId: string
  run: RunStateView | null
}

export interface ChatUsageEvent {
  roomId: string
  record: {
    id: string
    messageId: string | null
    kind: UsageKind
    tokensIn: number
    tokensOut: number
    costUsd: number
  }
}

export const CHAT_ROOM_NAME_MAX = 80
export const CHAT_USER_CONTENT_MAX = 100_000
