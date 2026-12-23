import { useTranslation } from 'react-i18next'
import { contextLevel } from '@shared/chat'
import { formatCompactTokens } from '@shared/usage'
import { cn } from '@/lib/utils'

export interface MemberUsageLineProps {
  /** Context window in tokens, 0 when the model declares none. */
  ctxWindow: number
  usedTokens: number
  percent: number
  estimated?: boolean
  className?: string
}

function formatPercent(value: number): string {
  return `${Number(value.toFixed(1))}%`
}

const LEVEL_BAR: Record<'normal' | 'warn' | 'danger', string> = {
  normal: 'bg-primary',
  warn: 'bg-warning',
  danger: 'bg-destructive',
}

const LEVEL_TEXT: Record<'normal' | 'warn' | 'danger', string> = {
  normal: 'text-muted-foreground',
  warn: 'text-warning',
  danger: 'text-destructive',
}

/**
 * Compact member usage line (S37): "20.7K / 1M · 2.1%" plus a thin
 * percent bar. Shared by the member card and the integrated summary.
 */
export function MemberUsageLine({ ctxWindow, usedTokens, percent, estimated = true, className }: MemberUsageLineProps) {
  const { t } = useTranslation('team')
  const usedText = `${estimated ? t('context.estimated') : ''}${formatCompactTokens(usedTokens)}`
  const usageText =
    ctxWindow > 0
      ? t('context.usedOf', { used: usedText, window: formatCompactTokens(ctxWindow) })
      : t('context.usedOnly', { used: usedText })
  const level = contextLevel(percent)
  const widthPercent = ctxWindow > 0 ? Math.min(100, Math.max(0, percent)) : 0
  const percentText = ctxWindow > 0 ? formatPercent(percent) : t('context.unknown')
  return (
    <div className={cn('flex items-center gap-1.5 text-footnote', className)}>
      <span className="min-w-0 flex-1 truncate text-muted-foreground" data-member-usage>
        {usageText}
      </span>
      {ctxWindow > 0 ? (
        <>
          <span className="relative h-1 w-10 shrink-0 overflow-hidden rounded-full bg-muted">
            <span
              className={cn('absolute inset-y-0 start-0 rounded-full', LEVEL_BAR[level])}
              style={{ width: `${widthPercent}%` }}
            />
          </span>
          <span className={cn('shrink-0 tabular-nums', LEVEL_TEXT[level])} data-member-percent>
            {percentText}
          </span>
        </>
      ) : null}
    </div>
  )
}
