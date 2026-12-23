/**
 * Employee memory domain shared between main, preload and renderer (S40–S41).
 *
 * Pure types, constants and validation helpers only: no Electron/Node imports.
 * Memories belong to one member (`member_id`), are shared across that
 * member's rooms and stay invisible to every other member.
 */
import type { MemoryKind } from './types'

export const MEMORY_CONTENT_MAX = 200
export const MEMORY_AUTO_MAX_PER_TURN = 3
export const MEMORY_KINDS = ['fact', 'preference', 'instruction'] as const

export function isMemoryKind(value: unknown): value is MemoryKind {
  return typeof value === 'string' && (MEMORY_KINDS as readonly string[]).includes(value)
}

export interface MemoryView {
  id: string
  memberId: string
  content: string
  kind: MemoryKind
  pinned: boolean
  superseded: boolean
  sourceMessageId: string | null
  sourceRoomId: string | null
  sourceRoomType: 'direct' | 'team' | null
  sourceExists: boolean
  createdAt: string
  updatedAt: string
  lastUsedAt: string | null
  useCount: number
}

export interface MemoryCreateInput {
  content: string
  kind?: MemoryKind
  pinned?: boolean
}

export interface MemoryUpdateInput {
  content?: string
  kind?: MemoryKind
  pinned?: boolean
}

export interface MemoryChangedEvent {
  memberId: string
}

/** Normalise whitespace and cap a memory entry at 200 code points (S40). */
export function normalizeMemoryText(value: string): string {
  const flat = value.replace(/\s+/g, ' ').trim()
  const chars = Array.from(flat)
  return chars.length <= MEMORY_CONTENT_MAX ? flat : chars.slice(0, MEMORY_CONTENT_MAX).join('')
}

/**
 * Detect an explicit request to remember something. Matches messages that
 * start with "记住"/"请记住"/"remember", or carry an explicit "记住：…" /
 * "remember that…" instruction (S40).
 */
export function isExplicitRemember(content: string): boolean {
  const text = content.trim()
  if (!text) return false
  const stripped = text.replace(/^(\s*@[^\s]+\s*)+/, '').trim()
  if (/^(请|請)?记住/.test(stripped)) return true
  if (/^(please\s+)?remember\b/i.test(stripped)) return true
  if (/(请|請)?记住[：:，,！!]/.test(text)) return true
  if (/\b(please\s+)?remember\s+(that|to|this|my|me)\b/i.test(text)) return true
  return false
}

/** Text stored for an explicit remember request (leading @mentions stripped). */
export function rememberedInstruction(content: string): string {
  const stripped = content
    .trim()
    .replace(/^(\s*@[^\s]+\s*)+/, '')
    .trim()
  return normalizeMemoryText(stripped)
}
