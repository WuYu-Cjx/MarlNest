import { useTranslation } from 'react-i18next'
import { Info, Plus, TriangleAlert } from 'lucide-react'
import { contextLevel, type ContextCategoryKey, type ContextUsage } from '@shared/chat'
import { formatCompactTokens, formatCost, formatDurationMs } from '@shared/usage'
import { Button, Popover, PopoverContent, PopoverTrigger } from '@/components/ui'
import { useSetting } from '@/hooks/useSetting'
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

export interface ContextMeterProps {
  usage: ContextUsage | null
  loading?: boolean
  onNewChat?: () => void
  className?: string
}

/**
 * Context usage meter (S25): collapsed single line under the composer and a
 * popover with the full breakdown, totals and a new-conversation shortcut.
 */
export function ContextMeter({ usage, loading = false, onNewChat, className }: ContextMeterProps) {
  const { t, i18n } = useTranslation('chat')
  const currency = useSetting('currency').value ?? 'USD'
  const fxSetting = useSetting('fxRate').value
  const fxRate = Number(fxSetting)

  if (!usage) {
    return (
      <div
        className={cn(
          'flex items-center gap-2 px-2 py-1 text-footnote text-muted-foreground',
          className,
        )}
        data-context-meter="loading"
      >
        <span>{t('context.label')}</span>
        <span>{loading ? t('context.loading') : t('context.unknown')}</span>
      </div>
    )
  }

  const level = contextLevel(usage.percent)
  const widthPercent = usage.ctxWindow > 0 ? Math.min(100, Math.max(0, usage.percent)) : 0
  const usedText = `${usage.estimated ? `${t('context.estimated')} ` : ''}${formatCompactTokens(usage.usedTokens)}`
  const primaryText =
    usage.ctxWindow > 0
      ? t('context.usedOf', { used: usedText, window: formatCompactTokens(usage.ctxWindow) })
      : t('context.usedOnly', { used: usedText })

  const costText = formatCost(usage.totals.costUsd, {
    currency,
    fxRate: Number.isFinite(fxRate) ? fxRate : 1,
    locale: i18n.language,
  })

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'flex w-full items-center gap-2 rounded-full px-2 py-1 text-start text-footnote outline-none transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
            className,
          )}
          data-context-meter="collapsed"
          aria-label={t('context.title')}
        >
          <span className="shrink-0 text-muted-foreground">{t('context.label')}</span>
          <span className="shrink-0 font-medium text-foreground/90 tabular-nums" data-context-used>
            {primaryText}
          </span>
          {usage.ctxWindow > 0 ? (
            <>
              <span className="relative h-1 min-w-16 flex-1 overflow-hidden rounded-full bg-muted">
                <span
                  className={cn(
                    'absolute inset-y-0 start-0 rounded-full transition-[width]',
                    LEVEL_BAR[level],
                  )}
                  style={{ width: `${widthPercent}%` }}
                />
              </span>
              <span className={cn('shrink-0 tabular-nums', LEVEL_TEXT[level])} data-context-percent>
                {formatPercent(usage.percent)}
              </span>
            </>
          ) : null}
          {level === 'danger' ? (
            <span className="shrink-0 rounded-full bg-destructive/14 px-1.5 py-0.5 text-caption leading-none font-medium text-destructive">
              {t('context.nearLimit')}
            </span>
          ) : null}
        </button>
      </PopoverTrigger>

      <PopoverContent
        side="top"
        align="start"
        sideOffset={8}
        className="w-[360px] max-w-[calc(100vw-24px)] p-4"
        data-context-panel
      >
        <div className="flex flex-col gap-3">
          <header className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-headline font-semibold">{t('context.title')}</h3>
              <p className="truncate text-footnote text-muted-foreground">
                {usage.modelName ?? t('context.unknown')}
              </p>
            </div>
            <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-caption text-muted-foreground tabular-nums">
              {usage.ctxWindow > 0 ? formatCompactTokens(usage.ctxWindow) : t('context.unknown')}
            </span>
          </header>

          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-muted/60 px-2.5 py-2">
              <div className="text-caption text-muted-foreground">{t('context.used')}</div>
              <div className="text-callout font-semibold tabular-nums">
                {usage.estimated ? '≈ ' : ''}
                {formatCompactTokens(usage.usedTokens)}
              </div>
            </div>
            <div className="rounded-xl bg-muted/60 px-2.5 py-2">
              <div className="text-caption text-muted-foreground">{t('context.remaining')}</div>
              <div className="text-callout font-semibold tabular-nums">
                {usage.remainingTokens === null
                  ? t('context.unknown')
                  : formatCompactTokens(usage.remainingTokens)}
              </div>
            </div>
            <div className="rounded-xl bg-muted/60 px-2.5 py-2">
              <div className="text-caption text-muted-foreground">{t('context.percent')}</div>
              <div className={cn('text-callout font-semibold tabular-nums', LEVEL_TEXT[level])}>
                {usage.ctxWindow > 0 ? formatPercent(usage.percent) : t('context.unknown')}
              </div>
            </div>
          </div>

          {usage.ctxWindow > 0 ? (
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className={cn('h-full rounded-full transition-[width]', LEVEL_BAR[level])}
                style={{ width: `${widthPercent}%` }}
              />
            </div>
          ) : null}

          {level === 'danger' ? (
            <p className="flex items-start gap-1.5 rounded-lg bg-destructive/10 px-2.5 py-1.5 text-footnote text-destructive">
              <TriangleAlert
                size={14}
                strokeWidth={1.75}
                className="mt-0.5 shrink-0"
                aria-hidden="true"
              />
              <span>{t('context.dangerHint')}</span>
            </p>
          ) : null}

          <section className="flex flex-col gap-1">
            <h4 className="text-caption font-medium text-muted-foreground">
              {t('context.breakdown')}
            </h4>
            <ul className="flex flex-col gap-0.5">
              {usage.breakdown.map((item) => (
                <li
                  key={item.key}
                  className="flex items-center justify-between gap-2 text-footnote"
                  data-context-category={item.key}
                >
                  <span
                    className={cn(
                      item.tokens === 0 ? 'text-muted-foreground/70' : 'text-foreground',
                    )}
                  >
                    {t(`context.categories.${item.key as ContextCategoryKey}`)}
                  </span>
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {t('context.tokensCount', {
                      tokens: formatCompactTokens(item.tokens),
                      count: item.count,
                    })}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className="flex flex-col gap-1 border-t border-border pt-2">
            <h4 className="text-caption font-medium text-muted-foreground">
              {t('context.totals')}
            </h4>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-footnote">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">{t('context.tokensIn')}</dt>
                <dd className="tabular-nums">{formatCompactTokens(usage.totals.tokensIn)}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">{t('context.tokensOut')}</dt>
                <dd className="tabular-nums">{formatCompactTokens(usage.totals.tokensOut)}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">{t('context.requests')}</dt>
                <dd className="tabular-nums">{usage.totals.requests}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">{t('context.cost')}</dt>
                <dd className="tabular-nums" data-context-cost>
                  {costText}
                </dd>
              </div>
              <div className="col-span-2 flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">{t('context.avgTtft')}</dt>
                <dd className="tabular-nums">{formatDurationMs(usage.totals.avgTtftMs)}</dd>
              </div>
            </dl>
          </section>

          {usage.estimated ? (
            <p className="flex items-start gap-1.5 text-caption text-muted-foreground">
              <Info size={13} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>{t('context.estimatedHint')}</span>
            </p>
          ) : null}

          {onNewChat ? (
            <Button variant="glass" size="sm" className="w-full" onClick={onNewChat}>
              <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
              {t('context.newChat')}
            </Button>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  )
}
