/**
 * Direct-chat prompt assembly (S22/S26/S29–S31).
 *
 * Pure functions: no Electron/DB imports, so the context window trimming,
 * quote-prefix formatting, attachment blocks and token breakdown can be
 * unit-tested directly.
 *
 * - The system prompt is assembled by `buildSystemPrompt` (S39) and passed in
 *   as `system`; this module only budgets and formats history around it.
 * - History is trimmed oldest-first against the model's context window while
 *   always keeping the latest exchange (and any quote it carries).
 * - Attachments arrive pre-formatted as `PromptAttachment`s from the
 *   attachment service: extracted text blocks append to the user message,
 *   inline media (images / video keyframes) become multimodal content parts.
 * - Token numbers are estimates (same estimator as the adapters); the actual
 *   prompt tokens used by a request come from the upstream usage report.
 */
import type { ChatMessage, ContentPart } from '../adapters/types'
import { estimateTokens } from '../adapters/estimate'
import {
  normalizeBreakdown,
  truncateChars,
  REPLY_CONTENT_MAX,
  type ContextCategory,
  type PromptAttachment,
  type PromptMediaPart,
  type ReplySnapshot,
} from '@shared/chat'

export const CONTINUE_PROMPT =
  'Continue directly from the exact point where your previous answer stopped. ' +
  'Do not repeat any text that was already written. Output only the continuation.'

export const MESSAGE_OVERHEAD_TOKENS = 4
export const DEFAULT_MAX_OUTPUT_TOKENS = 4096
export const MAX_HISTORY_MESSAGES = 200

export interface PromptHistoryMessage {
  role: 'user' | 'assistant'
  content: string
  reply?: ReplySnapshot | null
  /** Attachments bound to this message, pre-formatted by the attachment service. */
  attachments?: PromptAttachment[]
}

export interface DirectContextInput {
  system: string
  /** Messages in chronological order (the current user message included). */
  history: PromptHistoryMessage[]
  /**
   * Existing assistant text to continue from (S24 resume). When non-empty an
   * assistant prefix + continuation instruction are appended; when empty the
   * history is sent unchanged.
   */
  continuation?: string
  ctxWindow: number
  /** Tokens reserved for the answer when ctxWindow is known. */
  reserveTokens?: number
  /**
   * Employee-memory block embedded in `system` (S39/S41): its tokens are
   * reported under the `memory` breakdown category instead of `system`.
   */
  memory?: { tokens: number; count: number } | null
  /** Progressive skill-body tokens loaded by `use_skill` (S59). */
  skills?: { tokens: number; count: number } | null
}

export interface BuiltDirectContext {
  system: string
  messages: ChatMessage[]
  breakdown: ContextCategory[]
  estimatedInputTokens: number
  trimmedCount: number
}

/** Quote block prepended to the user message sent to the model (S26). */
export function buildQuotePrefix(reply: ReplySnapshot | null | undefined): string {
  if (!reply) return ''
  const speaker = reply.role === 'user' ? 'User' : reply.speaker || 'Assistant'
  const original = truncateChars(reply.content || reply.excerpt, REPLY_CONTENT_MAX)
  return `[Quoted message from ${speaker}]\n${original}\n[End of quoted message]\n\n`
}

/** Final text sent upstream for a user message (quote prefix + current text). */
export function formatPromptUserContent(content: string, reply?: ReplySnapshot | null): string {
  const prefix = buildQuotePrefix(reply)
  if (!prefix) return content
  return `${prefix}[Current message]\n${content}`
}

/**
 * Assemble the text part of a user message: quote prefix, user text and the
 * `[附件: 文件名]` text blocks of any attachments. Media-only messages (no
 * typed text) still carry their attachment blocks so the model knows what it
 * received.
 */
export function formatPromptUserAttachments(
  content: string,
  reply?: ReplySnapshot | null,
  attachments?: PromptAttachment[] | null,
): string {
  const blocks = (attachments ?? [])
    .map((attachment) => attachment.textBlock.trim())
    .filter((block) => block.length > 0)
  const hasAttachments = Boolean(attachments && attachments.length > 0)
  if (!hasAttachments) return formatPromptUserContent(content, reply)
  const attachmentText = blocks.join('\n\n')
  if (!content.trim()) {
    const prefix = buildQuotePrefix(reply)
    return `${prefix}${attachmentText}`
  }
  const base = formatPromptUserContent(content, reply)
  return attachmentText ? `${base}\n\n${attachmentText}` : base
}

interface PreparedMessage {
  role: 'user' | 'assistant'
  /** Base text without quote prefix or attachment blocks (history category). */
  base: string
  reply: ReplySnapshot | null
  attachments: PromptAttachment[]
  media: PromptMediaPart[]
  /** Full text sent for this message (with quote prefix and attachment blocks). */
  text: string
  baseTokens: number
  refTokens: number
  attTokens: number
  attCount: number
  mediaTokens: number
  mediaCount: number
  totalTokens: number
}

function plainPrepared(
  role: 'user' | 'assistant',
  content: string,
  reply: ReplySnapshot | null,
): PreparedMessage {
  const text = role === 'user' && reply ? formatPromptUserContent(content, reply) : content
  const baseTokens = estimateTokens(content) + MESSAGE_OVERHEAD_TOKENS
  const refTokens = reply ? estimateTokens(buildQuotePrefix(reply)) : 0
  return {
    role,
    base: content,
    reply,
    attachments: [],
    media: [],
    text,
    baseTokens,
    refTokens,
    attTokens: 0,
    attCount: 0,
    mediaTokens: 0,
    mediaCount: 0,
    totalTokens: baseTokens + refTokens,
  }
}

function prepare(message: PromptHistoryMessage): PreparedMessage {
  const attachments = message.attachments ?? []
  if (attachments.length === 0) {
    return plainPrepared(message.role, message.content, message.reply ?? null)
  }
  if (message.role !== 'user') {
    // Attachments only make sense on user turns; ignore them elsewhere.
    return plainPrepared(message.role, message.content, null)
  }
  const reply = message.reply ?? null
  const text = formatPromptUserAttachments(message.content, reply, attachments)
  const baseTokens = estimateTokens(message.content) + MESSAGE_OVERHEAD_TOKENS
  const refTokens = reply ? estimateTokens(buildQuotePrefix(reply)) : 0
  let attTokens = 0
  let attCount = 0
  let mediaTokens = 0
  let mediaCount = 0
  const media: PromptMediaPart[] = []
  for (const attachment of attachments) {
    attTokens += attachment.textTokens
    if (attachment.hasText) attCount += 1
    mediaTokens += attachment.mediaTokens
    mediaCount += attachment.mediaCount
    media.push(...attachment.media)
  }
  return {
    role: 'user',
    base: message.content,
    reply,
    attachments,
    media,
    text,
    baseTokens,
    refTokens,
    attTokens,
    attCount,
    mediaTokens,
    mediaCount,
    totalTokens: baseTokens + refTokens + attTokens + mediaTokens,
  }
}

function toChatMessage(item: PreparedMessage): ChatMessage {
  if (item.media.length === 0) {
    return { role: item.role, content: item.text }
  }
  const parts: ContentPart[] = [{ type: 'text', text: item.text }]
  for (const part of item.media) {
    parts.push({ type: 'image', mime: part.mime, dataBase64: part.dataBase64 })
  }
  return { role: item.role, content: parts }
}

export function buildDirectContext(input: DirectContextInput): BuiltDirectContext {
  const system = input.system
  const systemTokens = estimateTokens(system)

  // Mandatory tail: the continuation exchange when resuming.
  const tail: PreparedMessage[] = []
  if (input.continuation) {
    tail.push(plainPrepared('assistant', input.continuation, null))
    tail.push(plainPrepared('user', CONTINUE_PROMPT, null))
  }
  // When `continuation === ''` (resume requested but nothing produced yet), the
  // history is sent unchanged.

  const window = Number.isFinite(input.ctxWindow) && input.ctxWindow > 0 ? input.ctxWindow : 0
  const reserve = Math.max(
    0,
    input.reserveTokens ?? (window > 0 ? Math.min(DEFAULT_MAX_OUTPUT_TOKENS, window * 0.25) : 0),
  )
  const budget =
    window > 0 ? Math.max(0, window - reserve - systemTokens) : Number.POSITIVE_INFINITY

  const tailTokens = tail.reduce((sum, item) => sum + item.totalTokens, 0)
  const candidates = input.history.slice(-MAX_HISTORY_MESSAGES).map(prepare)
  const kept: PreparedMessage[] = []
  let used = tailTokens

  // Walk newest -> oldest; always keep at least the final history message
  // (the current user message) even when it alone exceeds the budget.
  for (let index = candidates.length - 1; index >= 0; index -= 1) {
    const item = candidates[index]
    if (!item) continue
    if (kept.length === 0 && tail.length === 0) {
      kept.unshift(item)
      used += item.totalTokens
      continue
    }
    if (used + item.totalTokens > budget) break
    kept.unshift(item)
    used += item.totalTokens
  }

  const selected = [...kept, ...tail]
  const messages: ChatMessage[] = selected.map(toChatMessage)

  let historyTokens = 0
  let historyCount = 0
  let referenceTokens = 0
  let referenceCount = 0
  let attachmentTokens = 0
  let attachmentCount = 0
  let mediaTokens = 0
  let mediaCount = 0
  for (const item of selected) {
    historyTokens += item.baseTokens
    historyCount += 1
    if (item.reply) {
      referenceTokens += item.refTokens
      referenceCount += 1
    }
    attachmentTokens += item.attTokens
    attachmentCount += item.attCount
    mediaTokens += item.mediaTokens
    mediaCount += item.mediaCount
  }

  const memoryTokens = Math.max(0, Math.round(input.memory?.tokens ?? 0))
  const memoryCount = Math.max(0, Math.round(input.memory?.count ?? 0))
  const skillsTokens = Math.max(0, Math.round(input.skills?.tokens ?? 0))
  const skillsCount = Math.max(0, Math.round(input.skills?.count ?? 0))
  const breakdown = normalizeBreakdown({
    system: { tokens: Math.max(0, systemTokens - memoryTokens - skillsTokens), count: 1 },
    skills: { tokens: skillsTokens, count: skillsCount },
    memory: { tokens: memoryTokens, count: memoryCount },
    history: { tokens: historyTokens, count: historyCount },
    reference: { tokens: referenceTokens, count: referenceCount },
    attachmentText: { tokens: attachmentTokens, count: attachmentCount },
    media: { tokens: mediaTokens, count: mediaCount },
  })

  const estimatedInputTokens =
    systemTokens + selected.reduce((sum, item) => sum + item.totalTokens, 0)
  return {
    system,
    messages,
    breakdown,
    estimatedInputTokens,
    trimmedCount: candidates.length - kept.length,
  }
}
