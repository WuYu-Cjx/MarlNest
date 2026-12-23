import { useTranslation } from 'react-i18next'
import type { LimitState } from '@shared/dashboard'
import type { ContextUsage } from '@shared/chat'
import { formatCompactTokens, formatCost } from '@shared/usage'
import { useSetting } from '@/hooks/useSetting'
import { cn } from '@/lib/utils'

export interface UsageStripProps {
  usage: ContextUsage | null
  limit: LimitState | null
  loading?: boolean
  className?: string
}

/**
 * Flat usage line under the direct-chat composer: token counts, requests,
 * cost and both context / quota remaining. No interaction, no popover.
 */
export function UsageStrip({ usage, limit, loading = false, className }: UsageStripProps) {
  const { t, i18n } = useTranslation('chat')
  const currency = useSetting('currency').value ?? 'USD'
  const fxRate = Number(useSetting('fxRate').value)

  if (!usage) {
    return (
      <div
        className={cn('px-2 py-0.5 text-caption text-muted-foreground', className)}
        data-usage-strip="loading"
      >
        {t('usage.label')} · {loading ? t('usage.loading') : t('usage.unknown')}
      </div>
    )
  }

  const cost = formatCost(usage.totals.costUsd, {
    currency,
    fxRate: Number.isFinite(fxRate) ? fxRate : 1,
    locale: i18n.language,
  })
  const contextRemaining =
    usage.remainingTokens === null ? t('usage.unknown') : formatCompactTokens(usage.remainingTokens)
  const quotaRemaining =
    !limit?.enabled || limit.remainingTokens === null
      ? t('usage.quotaUnlimited')
      : formatCompactTokens(limit.remainingTokens)

  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-0.5 px-2 py-0.5 text-caption text-muted-foreground',
        className,
      )}
      data-usage-strip
      data-usage-tokens-in={usage.totals.tokensIn}
      data-usage-tokens-out={usage.totals.tokensOut}
    >
      <span className="font-medium text-foreground/80">{t('usage.label')}</span>
      <span>{t('usage.tokensIn', { value: formatCompactTokens(usage.totals.tokensIn) })}</span>
      <span>{t('usage.tokensOut', { value: formatCompactTokens(usage.totals.tokensOut) })}</span>
      <span>{t('usage.requests', { value: usage.totals.requests })}</span>
      <span>{t('usage.cost', { value: cost })}</span>
      <span>{t('usage.contextRemaining', { value: contextRemaining })}</span>
      <span>{t('usage.quotaRemaining', { value: quotaRemaining })}</span>
    </div>
  )
}
