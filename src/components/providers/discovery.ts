import type { TFunction } from 'i18next'
import type { LlmErrorCode } from '@shared/providers'

/** Human-readable reason for a failed model discovery, mapped onto shared error codes. */
export function describeDiscoveryError(code: LlmErrorCode | null, t: TFunction): string {
  if (!code) return t('detect.unsupported')
  if (code === 'bad_request' || code === 'model_not_found' || code === 'no_model') {
    return t('detect.unsupported')
  }
  return t(`test.error.${code}`)
}
