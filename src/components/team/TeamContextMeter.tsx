import { useTranslation } from 'react-i18next'
import { ChevronDown } from 'lucide-react'
import { contextLevel } from '@shared/chat'
import { formatCompactTokens } from '@shared/usage'
import type { TeamContextUsage } from '@shared/team'
import { MemberUsageLine } from './MemberUsageLine'
import { cn } from '@/lib/utils'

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

interface IntegratedSummaryProps {
  usage: TeamContextUsage
}

/**
 * One integrated line for the whole group (S37): total used tokens, total
 * context window and the group's average usage percent with a thin bar.
 */
function IntegratedSummary({ usage }: IntegratedSummaryProps) {
  const totalUsed = usage.members.reduce((sum, member) => sum + member.usedTokens, 0)
  const totalWindow = usage.members.reduce((sum, member) => sum + member.ctxWindow, 0)
  const avgPercent = totalWindow > 0 ? (totalUsed / totalWindow) * 100 : 0
  const level = contextLevel(avgPercent)
  const widthPercent = Math.min(100, Math.max(0, avgPercent))
  const usedText = formatCompactTokens(totalUsed)
  const windowText = totalWindow > 0 ? formatCompactTokens(totalWindow) : '—'
  return (
    <>
      <span className="shrink-0 font-medium text-foreground/90 tabular-nums" data-context-used>
        {usedText} / {windowText}
      </span>
      {totalWindow > 0 ? (
        <>
          <span className="relative h-1 min-w-16 flex-1 overflow-hidden rounded-full bg-muted">
            <span
              className={cn('absolute inset-y-0 start-0 rounded-full transition-[width]', LEVEL_BAR[level])}
              style={{ width: `${widthPercent}%` }}
            />
          </span>
          <span className={cn('shrink-0 tabular-nums', LEVEL_TEXT[level])} data-context-percent>
            {formatPercent(avgPercent)}
          </span>
        </>
      ) : null}
    </>
  )
}

export interface TeamContextMeterProps {
  usage: TeamContextUsage | null
  loading?: boolean
  className?: string
}

/**
 * Group context meter (S37): by default one collapsed integrated line for the
 * whole group, click the chevron to unfold the per-member breakdown.
 */
export function TeamContextMeter({ usage, loading = false, className }: TeamContextMeterProps) {
  const { t } = useTranslation('team')
  if (!usage) {
    return (
      <div
        className={cn(
          'flex items-center gap-2 px-2 py-1 text-footnote text-muted-foreground',
          className,
        )}
        data-team-context-meter="loading"
      >
        <span>{t('context.title')}</span>
        <span>{loading ? t('context.loading') : t('context.unknown')}</span>
      </div>
    )
  }
  if (usage.members.length === 0) {
    return (
      <div
        className={cn('px-2 py-1 text-footnote text-muted-foreground', className)}
        data-team-context-meter="empty"
      >
        {t('context.empty')}
      </div>
    )
  }
  return (
    <div className={cn('flex flex-col gap-0.5 px-0.5 py-0.5', className)} data-team-context-meter>
      <details data-team-context-meter="collapsed" className="group">
        <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-2 py-1 text-start text-footnote outline-none transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          <span className="text-muted-foreground">{t('context.title')}</span>
          <IntegratedSummary usage={usage} />
          <ChevronDown
            size={14}
            strokeWidth={1.75}
            aria-hidden="true"
            className={cn(
              'shrink-0 text-muted-foreground transition-transform duration-150',
              'group-open/team-context:rotate-180',
            )}
          />
        </summary>
        <div className="mt-1 flex flex-col gap-0.5 border-s-2 border-border ps-3">
          {usage.members.map((member) => (
            <MemberUsageLine
              key={member.memberId}
              ctxWindow={member.ctxWindow}
              usedTokens={member.usedTokens}
              percent={member.percent}
              estimated={member.estimated}
            />
          ))}
        </div>
      </details>
    </div>
  )
}
