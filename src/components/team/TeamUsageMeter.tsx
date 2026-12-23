import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronRight } from 'lucide-react'
import type { LimitState } from '@shared/dashboard'
import type { TeamContextUsage, TeamMemberContext } from '@shared/team'
import { formatCompactTokens, formatCost, formatDurationMs } from '@shared/usage'
import { useSetting } from '@/hooks/useSetting'
import { Avatar, Badge, Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui'
import { MemberUsageLine } from './MemberUsageLine'
import { cn } from '@/lib/utils'

function sumTokens(members: TeamMemberContext[]): number {
  return members.reduce((sum, member) => sum + member.usedTokens, 0)
}

function sumWindow(members: TeamMemberContext[]): number {
  return members.reduce((sum, member) => sum + member.ctxWindow, 0)
}

export interface TeamUsageMeterProps {
  usage: TeamContextUsage | null
  limit: LimitState | null
  loading?: boolean
  className?: string
}

/**
 * Group usage meter: one collapsed line with the whole room's consumption,
 * opening a dialog with room totals and every member's usage on click.
 */
export function TeamUsageMeter({ usage, limit, loading = false, className }: TeamUsageMeterProps) {
  const { t, i18n } = useTranslation('team')
  const [open, setOpen] = useState(false)
  const currency = useSetting('currency').value ?? 'USD'
  const fxRate = Number(useSetting('fxRate').value)

  if (!usage) {
    return (
      <div
        className={cn('px-2 py-0.5 text-caption text-muted-foreground', className)}
        data-team-usage-meter="loading"
      >
        {t('usage.title')} · {loading ? t('usage.loading') : t('usage.unknown')}
      </div>
    )
  }

  const costOptions = {
    currency,
    fxRate: Number.isFinite(fxRate) ? fxRate : 1,
    locale: i18n.language,
  }
  const cost = formatCost(usage.totals.costUsd, costOptions)
  const limitText =
    !limit?.enabled || limit.remainingTokens === null
      ? t('usage.quotaUnlimited')
      : formatCompactTokens(limit.remainingTokens)
  const contextText = `${formatCompactTokens(sumTokens(usage.members))} / ${formatCompactTokens(sumWindow(usage.members))}`
  const totalTokens = usage.totals.tokensIn + usage.totals.tokensOut

  return (
    <>
      <button
        type="button"
        className={cn(
          'flex w-full items-center gap-x-2 gap-y-0.5 rounded-lg px-2 py-0.5 text-start text-caption text-muted-foreground outline-none transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
          className,
        )}
        onClick={() => setOpen(true)}
        data-team-usage-meter="collapsed"
        aria-label={t('usage.openDetail')}
      >
        <span className="shrink-0 font-medium text-foreground/80">{t('usage.title')}</span>
        <span className="min-w-0 flex-1 truncate tabular-nums">
          {t('usage.summary', {
            tokens: formatCompactTokens(totalTokens),
            requests: usage.totals.requests,
            cost,
          })}
        </span>
        <span className="shrink-0 tabular-nums" title={t('usage.contextRemaining')}>
          {t('usage.contextShort', { value: contextText })}
        </span>
        <ChevronRight size={13} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl" data-team-usage-dialog>
          <DialogHeader>
            <DialogTitle>{t('usage.detailTitle')}</DialogTitle>
          </DialogHeader>

          <section className="flex flex-col gap-2" data-team-usage-total>
            <h3 className="text-footnote font-semibold text-foreground">{t('usage.groupTotal')}</h3>
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <div className="rounded-xl bg-muted/60 px-2.5 py-2">
                <dt className="text-caption text-muted-foreground">{t('usage.tokensIn')}</dt>
                <dd className="text-callout font-semibold tabular-nums">
                  {formatCompactTokens(usage.totals.tokensIn)}
                </dd>
              </div>
              <div className="rounded-xl bg-muted/60 px-2.5 py-2">
                <dt className="text-caption text-muted-foreground">{t('usage.tokensOut')}</dt>
                <dd className="text-callout font-semibold tabular-nums">
                  {formatCompactTokens(usage.totals.tokensOut)}
                </dd>
              </div>
              <div className="rounded-xl bg-muted/60 px-2.5 py-2">
                <dt className="text-caption text-muted-foreground">{t('usage.tokensTotal')}</dt>
                <dd className="text-callout font-semibold tabular-nums">
                  {formatCompactTokens(totalTokens)}
                </dd>
              </div>
              <div className="rounded-xl bg-muted/60 px-2.5 py-2">
                <dt className="text-caption text-muted-foreground">{t('usage.requests')}</dt>
                <dd className="text-callout font-semibold tabular-nums">{usage.totals.requests}</dd>
              </div>
              <div className="rounded-xl bg-muted/60 px-2.5 py-2">
                <dt className="text-caption text-muted-foreground">{t('usage.cost')}</dt>
                <dd className="text-callout font-semibold tabular-nums" data-team-usage-cost>
                  {cost}
                </dd>
              </div>
              <div className="rounded-xl bg-muted/60 px-2.5 py-2">
                <dt className="text-caption text-muted-foreground">{t('usage.avgTtft')}</dt>
                <dd className="text-callout font-semibold tabular-nums">
                  {formatDurationMs(usage.totals.avgTtftMs)}
                </dd>
              </div>
              <div className="rounded-xl bg-muted/60 px-2.5 py-2">
                <dt className="text-caption text-muted-foreground">{t('usage.contextWindow')}</dt>
                <dd className="text-callout font-semibold tabular-nums">{contextText}</dd>
              </div>
              <div className="rounded-xl bg-muted/60 px-2.5 py-2">
                <dt className="text-caption text-muted-foreground">{t('usage.quotaRemaining')}</dt>
                <dd className="text-callout font-semibold tabular-nums">{limitText}</dd>
              </div>
            </dl>
          </section>

          <section className="flex flex-col gap-2" data-team-usage-members>
            <h3 className="text-footnote font-semibold text-foreground">{t('usage.perMember')}</h3>
            {usage.members.length === 0 ? (
              <p className="text-caption text-muted-foreground">{t('usage.empty')}</p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {usage.members.map((member) => (
                  <li
                    key={member.memberId}
                    className="rounded-xl border border-border bg-card px-2.5 py-2"
                    data-team-usage-member={member.memberId}
                  >
                    <div className="flex items-center gap-2">
                      <Avatar name={member.name} color={member.color} size="sm" />
                      <span className="min-w-0 flex-1 truncate text-footnote font-medium">
                        <bdi>{member.name}</bdi>
                      </span>
                      {member.isSecretary ? (
                        <Badge variant="warning">{t('context.secretary')}</Badge>
                      ) : null}
                      <span className="shrink-0 text-caption tabular-nums">
                        {formatCost(member.totals.costUsd, costOptions)}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-3 text-caption text-muted-foreground tabular-nums">
                      <span>
                        {t('usage.tokensIn')}: {formatCompactTokens(member.totals.tokensIn)}
                      </span>
                      <span>
                        {t('usage.tokensOut')}: {formatCompactTokens(member.totals.tokensOut)}
                      </span>
                      <span>
                        {t('usage.requests')}: {member.totals.requests}
                      </span>
                    </div>
                    <MemberUsageLine
                      ctxWindow={member.ctxWindow}
                      usedTokens={member.usedTokens}
                      percent={member.percent}
                      estimated={member.estimated}
                      className="mt-1"
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </DialogContent>
      </Dialog>
    </>
  )
}
