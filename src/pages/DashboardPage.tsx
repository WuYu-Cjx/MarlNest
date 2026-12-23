import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import type {
  DashboardData,
  DashboardDimension,
  DashboardRange,
  LimitState,
} from '@shared/dashboard'
import type { DirectRoomView } from '@shared/chat'
import type { ProviderView } from '@shared/providers'
import type { MemberView } from '@shared/roster'
import type { TaskView, TeamRoomView } from '@shared/team'
import {
  AlarmClock,
  AppWindow,
  Brain,
  Cable,
  CircleAlert,
  Info,
  LayoutDashboard,
  MessageSquare,
  Puzzle,
  RefreshCw,
  Settings,
  Users,
  UsersRound,
  type LucideIcon,
} from 'lucide-react'
import { Composer } from '@/components/Composer'
import {
  BarChart,
  CostTopChart,
  DonutChart,
  HourlyChart,
  TrendChart,
} from '@/components/dashboard/DashboardCharts'
import { hasChartData, useChartPalette } from '@/components/dashboard/chartUtils'
import {
  Badge,
  Button,
  EmptyState,
  Input,
  Select,
  Skeleton,
  Switch,
  type BadgeVariant,
} from '@/components/ui'
import { useSetting } from '@/hooks/useSetting'
import { PRIMARY_NAV } from '@/components/navigation'
import { finishBoot } from '@/lib/boot'
import { unwrap } from '@/lib/ipc'
import { handleLimitIpcError } from '@/lib/limit'
import { formatUsd } from '@/lib/format'
import { cn } from '@/lib/utils'
import i18n from '@/i18n'
import { toast } from '@/stores/toast'

const RANGES: DashboardRange[] = ['today', '7d', '30d', 'all']
const DIMENSIONS: DashboardDimension[] = ['model', 'position', 'room']
const QUICK_ICONS: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard,
  chat: MessageSquare,
  team: UsersRound,
  tasks: AlarmClock,
  memory: Brain,
  members: Users,
  providers: Cable,
  skills: Puzzle,
  floating: AppWindow,
  settings: Settings,
  about: Info,
}

function Card({
  title,
  action,
  children,
  className,
  dataCard,
}: {
  title?: string
  action?: ReactNode
  children: ReactNode
  className?: string
  dataCard?: string
}) {
  return (
    <section
      className={cn('rounded-2xl border border-border bg-card p-5 text-card-foreground', className)}
      data-card={dataCard}
    >
      {title || action ? (
        <header className="mb-3 flex items-center justify-between gap-3">
          {title ? <h2 className="text-headline font-semibold">{title}</h2> : <span />}
          {action}
        </header>
      ) : null}
      {children}
    </section>
  )
}

function KpiCard({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <Card className="min-w-0" dataCard="kpi">
      <div className="text-caption text-muted-foreground">{label}</div>
      <div className="mt-2 text-title-1 font-semibold tabular-nums">{value}</div>
      {detail ? <div className="mt-1 text-caption text-muted-foreground">{detail}</div> : null}
    </Card>
  )
}

function formatNumber(value: number): string {
  return Math.round(value).toLocaleString()
}

function formatTokenShort(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`
  return String(Math.round(value))
}

function statusVariant(status: LimitState['status']): BadgeVariant {
  if (status === 'off') return 'secondary'
  if (status === 'warn') return 'warning'
  if (status === 'block') return 'destructive'
  return 'success'
}

export default function DashboardPage() {
  const { t } = useTranslation('dashboard')
  const navigate = useNavigate()
  const palette = useChartPalette()
  const [range, setRange] = useState<DashboardRange>('today')
  const [data, setData] = useState<DashboardData | null>(null)
  const [initialLoading, setInitialLoading] = useState(true)
  const [limit, setLimit] = useState<LimitState | null>(null)
  const [metric, setMetric] = useState<'tokens' | 'cost'>('tokens')
  const [dimension, setDimension] = useState<DashboardDimension>('model')
  const [directRooms, setDirectRooms] = useState<DirectRoomView[]>([])
  const [teamRooms, setTeamRooms] = useState<TeamRoomView[]>([])
  const [members, setMembers] = useState<MemberView[]>([])
  const [providers, setProviders] = useState<ProviderView[]>([])
  const [groupTasks, setGroupTasks] = useState<TaskView[]>([])
  const [quickRoomId, setQuickRoomId] = useState('')
  const [quickInput, setQuickInput] = useState('')
  const [quickSending, setQuickSending] = useState(false)
  const [limitValueDraft, setLimitValueDraft] = useState('')

  const { value: dailyBudget } = useSetting('dailyBudget')
  const { value: limitEnabled, set: setLimitEnabled } = useSetting('tokenLimitEnabled')
  const { value: limitPeriod, set: setLimitPeriod } = useSetting('tokenLimitPeriod')
  const { set: setLimitValueSetting } = useSetting('tokenLimitValue')
  const { value: theme, set: setTheme } = useSetting('theme')
  const { value: closeBehavior, set: setCloseBehavior } = useSetting('closeBehavior')

  const load = useCallback(async () => {
    const bridge = window.marl?.dashboard
    if (!bridge) return
    try {
      const [nextData, nextLimit] = await Promise.all([
        unwrap(bridge.getData(range)),
        unwrap(bridge.getLimitState()),
      ])
      setData(nextData)
      setLimit(nextLimit)
    } catch {
      toast({ title: i18n.t('toast.loadFailed', { ns: 'dashboard' }), variant: 'error' })
    }
  }, [range])

  const loadRef = useRef(load)
  loadRef.current = load
  const bootedRef = useRef(false)

  // First screen: fetch every value the dashboard renders in one pass, then
  // dismiss the static "请稍等" boot layer so the page never shows zeros or the
  // empty state while data is still on its way.
  useEffect(() => {
    let alive = true
    const settle = (): void => {
      if (!alive) return
      bootedRef.current = true
      setInitialLoading(false)
      finishBoot()
    }
    const api = window.marl
    const dashboardBridge = api?.dashboard
    if (!api || !dashboardBridge) {
      settle()
      return
    }
    void (async () => {
      try {
        const [nextData, nextLimit, direct, teams, roster, providerRows] = await Promise.all([
          unwrap(dashboardBridge.getData('today')),
          unwrap(dashboardBridge.getLimitState()),
          unwrap(api.rooms.listDirect()),
          unwrap(api.team.listRooms()),
          unwrap(api.roster.listMembers()),
          unwrap(api.providers.list()),
        ])
        let tasks: TaskView[] = []
        try {
          const lists = await Promise.all(
            teams.slice(0, 4).map((room) => unwrap(api.tasks.list(room.id))),
          )
          tasks = lists
            .flat()
            .filter((task) => task.status === 'running' || task.status === 'pending')
        } catch {
          // Task counts are supplementary; the dashboard still renders without them.
        }
        if (!alive) return
        setData(nextData)
        setLimit(nextLimit)
        setDirectRooms(direct)
        setTeamRooms(teams)
        setMembers(roster)
        setProviders(providerRows)
        setGroupTasks(tasks)
        settle()
      } catch {
        if (!alive) return
        toast({ title: i18n.t('toast.loadFailed', { ns: 'dashboard' }), variant: 'error' })
        settle()
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  // Live updates: new usage records, limit changes and limit settings refresh data.
  useEffect(() => {
    const offUsage = window.marl?.usage.onNew(() => void loadRef.current())
    const offLimit = window.marl?.dashboard.onLimitChanged((state) => setLimit(state))
    const offSettings = window.marl?.settings.onChanged((change) => {
      if (change.key.startsWith('tokenLimit')) void loadRef.current()
    })
    return () => {
      offUsage?.()
      offLimit?.()
      offSettings?.()
    }
  }, [])

  // Range changes reload the aggregate; the first fetch belongs to the effect above.
  useEffect(() => {
    if (!bootedRef.current) return
    void load()
  }, [load])

  const quickRooms = useMemo(
    () => [
      ...directRooms.map((room) => ({ id: room.id, name: room.name, kind: 'direct' as const })),
      ...teamRooms.map((room) => ({ id: room.id, name: room.name, kind: 'team' as const })),
    ],
    [directRooms, teamRooms],
  )

  useEffect(() => {
    if (!quickRoomId && quickRooms.length > 0) setQuickRoomId(quickRooms[0]!.id)
  }, [quickRoomId, quickRooms])

  useEffect(() => {
    if (limit && !limitValueDraft) setLimitValueDraft(String(limit.limitValue))
  }, [limit, limitValueDraft])

  const modelCount = useMemo(
    () => providers.reduce((total, provider) => total + provider.models.length, 0),
    [providers],
  )
  const enabledModels = useMemo(
    () =>
      providers.reduce(
        (total, provider) => total + provider.models.filter((model) => model.enabled).length,
        0,
      ),
    [providers],
  )

  const sliceFor = (): DashboardData['byModel'] => {
    if (!data) return []
    if (dimension === 'position') return data.byPosition
    if (dimension === 'room') return data.byRoom
    return data.byModel
  }

  const dimensionLabel =
    dimension === 'position'
      ? t('charts.byPosition')
      : dimension === 'room'
        ? t('charts.byRoom')
        : t('charts.byModel')

  const sendQuick = async (): Promise<void> => {
    const content = quickInput.trim()
    const room = quickRooms.find((item) => item.id === quickRoomId)
    if (!content || !room || quickSending) return
    setQuickSending(true)
    try {
      if (room.kind === 'direct') {
        await unwrap(
          window.marl.chat.send({ roomId: room.id, content, replyTo: null, attachmentIds: [] }),
        )
      } else {
        await unwrap(
          window.marl.team.send({
            roomId: room.id,
            content,
            replyTo: null,
            attachmentIds: [],
          }),
        )
      }
      setQuickInput('')
      toast({ title: t('toast.sent'), variant: 'success' })
      void load()
    } catch (error) {
      const handled = handleLimitIpcError(
        error,
        { roomId: room.id, estimatedTokens: Math.ceil(content.length / 2), maxTokens: 2500 },
        () => void sendQuick(),
      )
      if (!handled) toast({ title: t('toast.loadFailed'), variant: 'error' })
    } finally {
      setQuickSending(false)
    }
  }

  const applyLimit = async (): Promise<void> => {
    const value = Number(limitValueDraft)
    if (!Number.isFinite(value) || value <= 0) return
    try {
      await unwrap(window.marl.dashboard.raise(value))
      setLimitValueSetting(String(Math.floor(value)))
      toast({ title: t('limit.saved'), variant: 'success' })
      void load()
    } catch {
      toast({ title: t('toast.limitFailed'), variant: 'error' })
    }
  }

  const budgetLimit = Number(dailyBudget ?? 0)
  const budgetUsed = data?.kpi.costUsd ?? 0
  const budgetPercent = budgetLimit > 0 ? Math.min(100, (budgetUsed / budgetLimit) * 100) : 0
  const limitPercent = limit?.percent ?? 0
  const limitStatus = limit?.status ?? 'off'
  const limitStatusLabel =
    limitStatus === 'off'
      ? t('limit.off')
      : t(`limit.status${limitStatus.charAt(0).toUpperCase()}${limitStatus.slice(1)}`)

  if (initialLoading) {
    return (
      <div
        className="mx-auto flex w-full max-w-[1440px] flex-col gap-4 px-4 py-5 sm:px-6"
        aria-busy="true"
      >
        <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-title-1 font-semibold">{t('title')}</h1>
            <p className="mt-1 text-callout text-muted-foreground">{t('subtitle')}</p>
          </div>
        </header>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {[0, 1, 2, 3, 4].map((item) => (
            <Card key={item} className="min-w-0">
              <Skeleton className="h-3.5 w-16" />
              <Skeleton className="mt-3 h-7 w-24" />
              <Skeleton className="mt-2 h-3.5 w-32" />
            </Card>
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          {[0, 1].map((item) => (
            <Card key={item}>
              <Skeleton className="h-4 w-24" />
              <Skeleton className="mt-4 h-28 w-full" />
            </Card>
          ))}
        </div>
        <div className="grid gap-4 xl:grid-cols-2">
          {[0, 1, 2, 3].map((item) => (
            <Card key={item}>
              <Skeleton className="h-4 w-24" />
              <Skeleton className="mt-4 h-44 w-full" />
            </Card>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-4 px-4 py-5 sm:px-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-title-1 font-semibold">{t('title')}</h1>
          <p className="mt-1 text-callout text-muted-foreground">{t('subtitle')}</p>
        </div>
        <div className="flex items-center gap-2">
          <Select
            aria-label={t('range.label')}
            value={range}
            onValueChange={(value) => setRange(value as DashboardRange)}
            options={RANGES.map((item) => ({ value: item, label: t(`range.${item}`) }))}
            className="w-36"
            size="sm"
          />
          <Button variant="glass" size="sm" onClick={() => void load()} data-dashboard-refresh>
            <RefreshCw size={14} strokeWidth={1.5} aria-hidden="true" />
            {t('refresh')}
          </Button>
        </div>
      </header>

      <Card dataCard="quick-bar">
        <div className="flex flex-wrap gap-2">
          {PRIMARY_NAV.map((item) => {
            const Icon = QUICK_ICONS[item.key] ?? LayoutDashboard
            return (
              <Button
                key={item.key}
                variant="plain"
                size="sm"
                onClick={() => navigate(item.to)}
                data-quick-nav={item.key}
              >
                <Icon size={14} strokeWidth={1.5} aria-hidden="true" />
                {t(`quick.${item.key}`)}
              </Button>
            )
          })}
        </div>
      </Card>

      {!data || data.kpi.requests === 0 ? (
        <Card>
          <EmptyState
            icon={LayoutDashboard}
            title={t('empty.title')}
            description={t('empty.body')}
            action={
              <Button variant="prominent" size="sm" onClick={() => navigate('/providers')}>
                {t('quick.providers')}
              </Button>
            }
          />
        </Card>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <KpiCard
          label={t('kpi.tokens')}
          value={formatTokenShort(data?.kpi.tokensTotal ?? 0)}
          detail={t('kpi.inOut', {
            in: formatTokenShort(data?.kpi.tokensIn ?? 0),
            out: formatTokenShort(data?.kpi.tokensOut ?? 0),
          })}
        />
        <KpiCard label={t('kpi.cost')} value={formatUsd(data?.kpi.costUsd ?? 0)} />
        <KpiCard label={t('kpi.requests')} value={formatNumber(data?.kpi.requests ?? 0)} />
        <KpiCard
          label={t('kpi.messages')}
          value={formatNumber(data?.kpi.messages ?? 0)}
          detail={t('kpi.messagesTasks', {
            messages: formatNumber(data?.kpi.messages ?? 0),
            tasks: formatNumber(data?.kpi.tasks ?? 0),
          })}
        />
        <KpiCard
          label={t('kpi.avgTtft')}
          value={`${formatNumber(data?.kpi.avgTtftMs ?? 0)} ms`}
          detail={`${t('kpi.activeModels')}: ${data?.kpi.activeModels ?? 0}`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={t('budget.title')} dataCard="budget">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-title-2 font-semibold tabular-nums">{formatUsd(budgetUsed)}</span>
            <span className="text-caption text-muted-foreground">
              {budgetLimit > 0
                ? t('budget.limit', { limit: formatUsd(budgetLimit) })
                : t('budget.unlimited')}
            </span>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
            <div
              className={cn(
                'h-full rounded-full',
                budgetPercent >= 100 ? 'bg-destructive' : 'bg-primary',
              )}
              style={{ width: `${budgetPercent}%` }}
            />
          </div>
          <p className="mt-2 text-caption text-muted-foreground">
            {budgetLimit > 0
              ? t('budget.used', { used: formatUsd(budgetUsed) })
              : t('budget.used', { used: formatUsd(budgetUsed) })}
          </p>
        </Card>

        <Card
          title={t('limit.title')}
          action={<Badge variant={statusVariant(limitStatus)}>{limitStatusLabel}</Badge>}
          dataCard="limit"
        >
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-callout">
              <Switch
                checked={limitEnabled === '1'}
                onCheckedChange={(checked) => {
                  void setLimitEnabled(checked ? '1' : '0')
                }}
                aria-label={t(limitEnabled === '1' ? 'limit.disable' : 'limit.enable')}
              />
              {t(limitEnabled === '1' ? 'limit.disable' : 'limit.enable')}
            </label>
            <Select
              value={limitPeriod ?? 'day'}
              onValueChange={(value) => void setLimitPeriod(value)}
              options={['day', 'month', 'total'].map((value) => ({
                value,
                label: t(`limit.${value}`),
              }))}
              className="w-28"
              size="sm"
              aria-label={t('limit.period')}
            />
          </div>
          <div className="mt-3 flex items-center gap-2">
            <Input
              type="number"
              min={1}
              value={limitValueDraft}
              onChange={(event) => setLimitValueDraft(event.target.value)}
              aria-label={t('limit.value')}
            />
            <Button variant="glass" size="sm" onClick={() => void applyLimit()}>
              {t('limit.raise')}
            </Button>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
            <div
              className={cn(
                'h-full rounded-full',
                limitStatus === 'block'
                  ? 'bg-destructive'
                  : limitStatus === 'warn'
                    ? 'bg-warning'
                    : 'bg-success',
              )}
              style={{ width: `${Math.min(100, limitPercent)}%` }}
            />
          </div>
          <div className="mt-2 flex justify-between text-caption text-muted-foreground">
            <span>
              {t('limit.used')}: {formatNumber(limit?.usedTokens ?? 0)}
            </span>
            <span>
              {t('limit.remaining')}:{' '}
              {limit?.remainingTokens === null || limit?.remainingTokens === undefined
                ? t('limit.off')
                : formatNumber(limit.remainingTokens)}
            </span>
          </div>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card
          title={t('charts.trend')}
          action={
            <Select
              value={metric}
              onValueChange={(value) => setMetric(value as 'tokens' | 'cost')}
              options={[
                { value: 'tokens', label: t('charts.trendTokens') },
                { value: 'cost', label: t('charts.trendCost') },
              ]}
              className="w-28"
              size="sm"
              aria-label={t('charts.trend')}
            />
          }
        >
          {hasChartData(data?.daily ?? []) ? (
            <TrendChart buckets={data?.daily ?? []} metric={metric} palette={palette} />
          ) : (
            <p className="py-12 text-center text-callout text-muted-foreground">
              {t('charts.noData')}
            </p>
          )}
        </Card>

        <Card
          title={t('charts.composition')}
          action={
            <Select
              value={dimension}
              onValueChange={(value) => setDimension(value as DashboardDimension)}
              options={DIMENSIONS.map((value) => ({
                value,
                label:
                  value === 'position'
                    ? t('charts.byPosition')
                    : value === 'room'
                      ? t('charts.byRoom')
                      : t('charts.byModel'),
              }))}
              className="w-28"
              size="sm"
              aria-label={dimensionLabel}
            />
          }
        >
          {hasChartData(sliceFor()) ? (
            <DonutChart slices={sliceFor()} palette={palette} />
          ) : (
            <p className="py-12 text-center text-callout text-muted-foreground">
              {t('charts.noData')}
            </p>
          )}
        </Card>

        <Card title={t('charts.ttft')}>
          {hasChartData(data?.ttftByModel ?? []) ? (
            <BarChart
              bars={data?.ttftByModel ?? []}
              palette={palette}
              label={t('charts.ttft')}
              suffix=" ms"
            />
          ) : (
            <p className="py-12 text-center text-callout text-muted-foreground">
              {t('charts.noData')}
            </p>
          )}
        </Card>

        <Card title={t('charts.output')}>
          {hasChartData(data?.outputByModel ?? []) ? (
            <BarChart
              bars={data?.outputByModel ?? []}
              palette={palette}
              label={t('charts.output')}
            />
          ) : (
            <p className="py-12 text-center text-callout text-muted-foreground">
              {t('charts.noData')}
            </p>
          )}
        </Card>

        <Card title={t('charts.activity')}>
          <HourlyChart bars={data?.hourlyActivity ?? []} palette={palette} />
        </Card>

        <Card title={t('charts.topCost')}>
          {hasChartData(data?.topCost ?? []) ? (
            <CostTopChart slices={data?.topCost ?? []} palette={palette} />
          ) : (
            <p className="py-12 text-center text-callout text-muted-foreground">
              {t('charts.noData')}
            </p>
          )}
        </Card>

        <Card title={t('charts.recent')}>
          {data?.recent.length ? (
            <ul className="divide-y divide-border">
              {data.recent.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate text-body font-medium">{item.roomName}</div>
                    <div className="truncate text-caption text-muted-foreground">
                      {item.preview}
                    </div>
                  </div>
                  <div className="shrink-0 text-end text-caption tabular-nums text-muted-foreground">
                    <div>{formatTokenShort(item.tokens)} tokens</div>
                    <div>{formatUsd(item.costUsd)}</div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-12 text-center text-callout text-muted-foreground">
              {t('charts.noData')}
            </p>
          )}
        </Card>

        <Card title={t('charts.anomalies')}>
          {data?.anomalies.length ? (
            <ul className="divide-y divide-border">
              {data.anomalies.map((item) => (
                <li key={item.id} className="flex items-center gap-3 py-2.5">
                  <CircleAlert
                    size={15}
                    strokeWidth={1.5}
                    className="shrink-0 text-destructive"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-body">{item.label}</div>
                    <div className="text-caption text-muted-foreground">
                      {new Date(item.ts).toLocaleString()} · {formatNumber(item.latencyMs)} ms
                    </div>
                  </div>
                  <Badge variant="destructive">{item.code}</Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-12 text-center text-callout text-muted-foreground">
              {t('charts.noData')}
            </p>
          )}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={t('quick.sendTitle')} dataCard="quick-send">
          <Select
            value={quickRoomId}
            onValueChange={setQuickRoomId}
            options={quickRooms.map((room) => ({ value: room.id, label: room.name }))}
            placeholder={t('quick.selectRoom')}
            aria-label={t('quick.selectRoom')}
          />
          <div className="mt-3">
            <Composer
              value={quickInput}
              onValueChange={setQuickInput}
              onSend={() => void sendQuick()}
              onPause={() => undefined}
              onResume={() => undefined}
              onCancel={() => undefined}
              disabled={!quickRoomId}
              sending={quickSending}
              placeholder={t('quick.placeholder')}
            />
          </div>
        </Card>

        <div className="grid gap-3 sm:grid-cols-2">
          <Card title={t('quick.groupOverview')} dataCard="group-overview">
            <p className="text-caption text-muted-foreground">
              {t('quick.noTasks')}: {formatNumber(groupTasks.length)}
            </p>
            <Button variant="plain" size="sm" className="mt-3" onClick={() => navigate('/team')}>
              {t('quick.team')}
            </Button>
          </Card>
          <Card title={t('quick.membersCard')} dataCard="members-overview">
            <div className="text-title-2 font-semibold tabular-nums">{members.length}</div>
            <Button variant="plain" size="sm" className="mt-3" onClick={() => navigate('/members')}>
              {t('quick.members')}
            </Button>
          </Card>
          <Card title={t('quick.modelsCard')} dataCard="models-overview">
            <div className="text-title-2 font-semibold tabular-nums">
              {enabledModels} / {modelCount}
            </div>
            <Button
              variant="plain"
              size="sm"
              className="mt-3"
              onClick={() => navigate('/providers')}
            >
              {t('quick.providers')}
            </Button>
          </Card>
          <Card title={t('quick.skillsCard')} dataCard="skills-overview">
            <p className="text-caption text-muted-foreground">{t('quick.comingSoon')}</p>
            <Button variant="plain" size="sm" className="mt-3" onClick={() => navigate('/skills')}>
              {t('quick.skills')}
            </Button>
          </Card>
          <Card title={t('quick.proactiveCard')} dataCard="proactive-overview">
            <p className="text-caption text-muted-foreground">{t('quick.comingSoon')}</p>
            <Button variant="plain" size="sm" className="mt-3" onClick={() => navigate('/tasks')}>
              {t('quick.tasks')}
            </Button>
          </Card>
          <Card title={t('quick.theme')} dataCard="appearance-overview">
            <Select
              value={theme ?? 'dark'}
              onValueChange={(value) => void setTheme(value)}
              options={[
                { value: 'light', label: 'Light' },
                { value: 'dark', label: 'Dark' },
                { value: 'system', label: 'System' },
              ]}
              size="sm"
              aria-label={t('quick.theme')}
            />
            <Select
              className="mt-2"
              value={closeBehavior ?? 'quit'}
              onValueChange={(value) => void setCloseBehavior(value)}
              options={[
                { value: 'quit', label: t('quick.quit') },
                { value: 'tray', label: t('quick.tray') },
              ]}
              size="sm"
              aria-label={t('quick.closeBehavior')}
            />
          </Card>
        </div>
      </div>
    </div>
  )
}
