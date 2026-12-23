import type { TFunction } from 'i18next'
import { IpcCallError } from '@/lib/ipc'

const MISSING = '__marl_missing_key__'

/**
 * Maps team/task service AppErrors onto `team.errors.*` copy (S35–S38).
 * Service codes carry stable message slugs (`run_in_progress`, `notes`…),
 * which are translated through `errors.reason.*` when known.
 */
export function describeTeamError(error: unknown, t: TFunction): string {
  if (!(error instanceof IpcCallError)) {
    return t('errors.failed', {
      message: error instanceof Error ? error.message : String(error),
    })
  }
  const message = error.message
  const reason = (candidates: string[]): string | null => {
    for (const candidate of candidates) {
      const translated = t(`errors.reason.${candidate}`, { defaultValue: MISSING })
      if (translated !== MISSING) return translated
    }
    return null
  }
  if (error.code === 'CONFLICT') {
    if (message === 'run_in_progress') return t('errors.runInProgress')
    if (message === 'secretary_cannot_remove') return t('settings.secretaryCannotRemove')
    if (message === 'member_already_in_room') {
      return t('errors.reason.duplicate room member', { defaultValue: t('errors.conflict') })
    }
    const known = reason([message])
    return known ?? t('errors.conflict')
  }
  if (error.code === 'NOT_FOUND') {
    return reason([message]) ?? t('errors.notFound')
  }
  if (error.code === 'INVALID_ARGUMENT') {
    const known = reason([message])
    if (known) return t('errors.invalidArgument', { message: known })
    if (message.includes('has control characters')) {
      const control = reason([
        'position name has control characters',
        'name has control characters',
      ])
      if (control) return t('errors.invalidArgument', { message: control })
    }
    if (message.includes('is too long')) {
      const long = reason(['position name is too long', 'name is too long', 'title is too long'])
      if (long) return t('errors.invalidArgument', { message: long })
    }
    if (message.includes('is required')) {
      const required = reason(['position name is required', 'name is required'])
      if (required) return t('errors.invalidArgument', { message: required })
    }
    return t('errors.invalidArgument', { message: error.message })
  }
  return t('errors.failed', { message: error.message })
}
