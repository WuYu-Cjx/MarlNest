import {
  Boxes,
  Briefcase,
  Bug,
  Calculator,
  ChartColumn,
  ClipboardList,
  Compass,
  Crown,
  Megaphone,
  Monitor,
  Palette,
  Scale,
  Server,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import type { TFunction } from 'i18next'
import { POSITION_NAME_MAX } from '@shared/roster'
import type { PositionView } from '@shared/roster'
import { IpcCallError } from '@/lib/ipc'

type Translate = TFunction

const POSITION_ICONS: Record<string, LucideIcon> = {
  crown: Crown,
  compass: Compass,
  'clipboard-list': ClipboardList,
  boxes: Boxes,
  monitor: Monitor,
  server: Server,
  bug: Bug,
  palette: Palette,
  'chart-column': ChartColumn,
  wrench: Wrench,
  megaphone: Megaphone,
  scale: Scale,
  calculator: Calculator,
  briefcase: Briefcase,
}

export function positionIcon(icon: string): LucideIcon {
  return POSITION_ICONS[icon] ?? Briefcase
}

/** i18n key of a built-in position (stored as `roles.presets.<key>.name`). */
export function presetKeyOf(position: Pick<PositionView, 'key' | 'nameI18nKey'>): string | null {
  const match = position.nameI18nKey
    ? /^roles\.presets\.([^.]+)\.name$/.exec(position.nameI18nKey)
    : null
  return match?.[1] ?? null
}

/**
 * Display identity of a position. Built-in presets resolve through the
 * `roles` namespace; custom positions carry verbatim `nameRaw` (render with
 * `<bdi>` and single-line truncation).
 */
export interface PositionIdentity {
  label: string
  raw: string | null
}

export function positionIdentity(
  position: Pick<PositionView, 'key' | 'nameI18nKey' | 'nameRaw'> | null | undefined,
  t: Translate,
  fallback = '',
): PositionIdentity {
  if (!position) return { label: fallback, raw: null }
  if (position.nameI18nKey) {
    const key = position.nameI18nKey.replace(/^roles\./, '')
    return { label: t(key, { defaultValue: position.key }), raw: null }
  }
  return { label: position.nameRaw ?? '', raw: position.nameRaw ?? '' }
}

export function presetDescription(
  position: Pick<PositionView, 'key' | 'nameI18nKey'>,
  t: Translate,
): string {
  const key = presetKeyOf(position)
  if (!key) return ''
  return t(`presets.${key}.desc`, { defaultValue: '' })
}

/** Verbatim-name validation hint shared by custom position forms (S32). */
export function nameLengthError(value: string): 'required' | 'too_long' | null {
  if (value.trim() === '') return 'required'
  if (Array.from(value).length > POSITION_NAME_MAX) return 'too_long'
  return null
}

/** Maps roster/team service AppErrors onto `roles.errors.*` keys. */
export function describeRosterError(error: unknown, t: Translate): string {
  if (error instanceof IpcCallError) {
    const message = error.message
    if (error.code === 'CONFLICT') {
      if (message === 'builtin_position') return t('errors.builtinImmutable')
      if (message === 'position_in_use') return t('errors.positionInUse')
      if (message === 'member_is_secretary') return t('errors.memberIsSecretary')
      if (message === 'member_in_use') return t('errors.memberInUse')
      return t('errors.conflict')
    }
    if (error.code === 'NOT_FOUND') {
      if (message.includes('position')) return t('errors.positionNotFound')
      if (message.includes('model')) return t('errors.modelNotFound')
      if (message.includes('member') || message.includes('reports_to')) {
        return t('errors.memberNotFound')
      }
      return t('errors.failed', { message })
    }
    if (error.code === 'INVALID_ARGUMENT') {
      if (message === 'reports_cycle' || message.includes('reports_to cannot point to itself')) {
        return t('errors.reportsCycle')
      }
      if (message.includes('builtin position name')) return t('errors.builtinImmutable')
      if (message.includes('has control characters')) return t('errors.controlChars')
      if (message.includes('positionPrompt') || message.includes('systemPromptAddon')) {
        return t('errors.invalidPrompt')
      }
      if (message.includes('is too long')) return t('errors.nameTooLong')
      if (message.includes('is required') && message.startsWith('name'))
        return t('errors.emptyName')
      if (message.includes('reports_to member not found')) return t('errors.memberNotFound')
      return t('errors.invalidMember')
    }
    return t('errors.failed', { message })
  }
  return t('errors.failed', {
    message: error instanceof Error ? error.message : String(error),
  })
}
