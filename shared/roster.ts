/**
 * Positions (岗位) and members (成员/人物) shared between main, preload and
 * renderer (S32–S34).
 *
 * Pure types/constants only: no Electron or Node imports. Display names:
 * built-in positions resolve through `nameI18nKey` in the renderer, custom
 * positions store the user's raw text in `nameRaw` verbatim.
 */
import type { ModelCapability } from './providers'

export const POSITION_NAME_MAX = 40
export const MEMBER_NAME_MAX = 40
export const POSITION_PROMPT_MAX = 20_000
export const MEMBER_ADDON_MAX = 20_000

/** Fixed palette used for custom positions and member avatars. */
export const ROSTER_COLORS = [
  '#B91C1C',
  '#C2410C',
  '#B45309',
  '#047857',
  '#0F766E',
  '#0E7490',
  '#1D4ED8',
  '#4338CA',
  '#6D28D9',
  '#A21CAF',
  '#BE185D',
  '#334155',
] as const

/** Fixed icon slugs; the renderer maps them to lucide icons. */
export const POSITION_ICON_IDS = [
  'crown',
  'compass',
  'clipboard-list',
  'boxes',
  'monitor',
  'server',
  'bug',
  'palette',
  'chart-column',
  'wrench',
  'megaphone',
  'scale',
  'calculator',
  'briefcase',
] as const
export type PositionIconId = (typeof POSITION_ICON_IDS)[number]

export interface PositionView {
  id: string
  key: string
  /** i18n key (e.g. `roles.presets.frontend.name`) for built-in presets. */
  nameI18nKey: string | null
  /** Verbatim user text for custom positions; null for built-in presets. */
  nameRaw: string | null
  systemPrompt: string
  icon: string
  color: string
  sort: number
  isBuiltin: boolean
}

export interface PositionCreateInput {
  nameRaw: string
  systemPrompt?: string
  icon?: string
  color?: string
}

export interface PositionUpdateInput {
  id: string
  nameRaw?: string
  systemPrompt?: string
  icon?: string
  color?: string
}

export interface MemberView {
  id: string
  name: string
  avatar: string
  color: string
  positionId: string
  position: PositionView
  modelId: string
  modelName: string
  providerName: string | null
  modelCapabilities: ModelCapability[]
  /** L2: optional member-specific add-on prompt (may be empty). */
  systemPromptAddon: string
  reportsTo: string | null
  canBeSecretary: boolean
  createdAt: string
}

export interface MemberCreateInput {
  name: string
  positionId: string
  modelId: string
  color?: string
  systemPromptAddon?: string
  reportsTo?: string | null
  canBeSecretary?: boolean
}

export interface MemberUpdateInput {
  id: string
  name?: string
  color?: string
  positionId?: string
  modelId?: string
  systemPromptAddon?: string
  reportsTo?: string | null
  canBeSecretary?: boolean
  /** L1: when present, persists the position's system prompt as well. */
  positionPrompt?: string
}

/**
 * i18n keys of the seven non-negotiable clauses (L0) rendered read-only on
 * the member page (S33) and later injected by `buildSystemPrompt` (S39).
 */
export const MANDATORY_CLAUSE_KEYS = [
  'prompt.mandatory.clauses.identity',
  'prompt.mandatory.clauses.obedience',
  'prompt.mandatory.clauses.identityBoundary',
  'prompt.mandatory.clauses.proactiveTasks',
  'prompt.mandatory.clauses.noEmoji',
  'prompt.mandatory.clauses.secretary',
  'prompt.mandatory.clauses.skills',
] as const
