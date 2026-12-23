import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { EChartsOption } from 'echarts'
import type { DashboardBar, DashboardBucket, DashboardSlice } from '@shared/dashboard'
import { EChart } from './EChart'
import { chartSeriesColors, type ChartPalette } from './chartUtils'

interface TooltipItem {
  name?: string
  seriesName?: string
  value?: number | string
  percent?: number
  color?: string
}

function tooltipBase(palette: ChartPalette): {
  textStyle: { color: string; fontSize: number }
  backgroundColor: string
  borderColor: string
} {
  return {
    textStyle: { color: palette.foreground, fontSize: Math.round(palette.fontPx * 0.86) },
    backgroundColor: palette.card,
    borderColor: palette.border,
  }
}

function axisBase(palette: ChartPalette) {
  return {
    axisLine: { lineStyle: { color: palette.border } },
    axisTick: { show: false },
    axisLabel: { color: palette.muted, fontSize: Math.round(palette.fontPx * 0.8) },
    splitLine: { lineStyle: { color: palette.border, type: 'dashed' as const } },
  }
}

export function TrendChart({
  buckets,
  metric,
  palette,
}: {
  buckets: DashboardBucket[]
  metric: 'tokens' | 'cost'
  palette: ChartPalette
}) {
  const { t } = useTranslation('dashboard')
  const option = useMemo<EChartsOption>(() => {
    const colors = chartSeriesColors(palette)
    const inputName = metric === 'tokens' ? t('charts.tokens') : t('charts.cost')
    const outputName = t('charts.output')
    return {
      animationDuration: 260,
      color: colors,
      grid: { left: 8, right: 12, top: 28, bottom: 4, containLabel: true },
      legend: {
        top: 0,
        textStyle: { color: palette.muted, fontSize: Math.round(palette.fontPx * 0.8) },
        data: [inputName, outputName],
      },
      tooltip: {
        ...tooltipBase(palette),
        trigger: 'axis',
        valueFormatter: (value) =>
          typeof value === 'number'
            ? metric === 'cost'
              ? `$${value.toFixed(4)}`
              : value.toLocaleString()
            : String(value ?? ''),
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: buckets.map((item) => item.label),
        ...axisBase(palette),
        splitLine: { show: false },
      },
      yAxis: { type: 'value', ...axisBase(palette) },
      series: [
        {
          name: inputName,
          type: 'line',
          stack: 'total',
          smooth: 0.28,
          showSymbol: false,
          areaStyle: { opacity: 0.34 },
          lineStyle: { width: 2 },
          data: buckets.map((item) => (metric === 'cost' ? item.costUsd : item.tokensIn)),
        },
        {
          name: outputName,
          type: 'line',
          stack: 'total',
          smooth: 0.28,
          showSymbol: false,
          areaStyle: { opacity: 0.34 },
          lineStyle: { width: 2 },
          data: buckets.map((item) => (metric === 'cost' ? 0 : item.tokensOut)),
        },
      ],
    }
  }, [buckets, metric, palette, t])

  return <EChart option={option} label={t('charts.trend')} />
}

export function DonutChart({
  slices,
  palette,
}: {
  slices: DashboardSlice[]
  palette: ChartPalette
}) {
  const { t } = useTranslation('dashboard')
  const option = useMemo<EChartsOption>(
    () => ({
      animationDuration: 260,
      color: chartSeriesColors(palette),
      tooltip: {
        ...tooltipBase(palette),
        trigger: 'item',
        formatter: (raw: unknown) => {
          const item = raw as TooltipItem
          return `${item.name ?? ''}<br/>${t('charts.tokens')}: ${Number(item.value ?? 0).toLocaleString()} (${item.percent ?? 0}%)`
        },
      },
      legend: {
        type: 'scroll',
        orient: 'vertical',
        right: 0,
        top: 'middle',
        textStyle: { color: palette.muted, fontSize: Math.round(palette.fontPx * 0.8) },
      },
      series: [
        {
          type: 'pie',
          radius: ['52%', '76%'],
          center: ['34%', '50%'],
          avoidLabelOverlap: true,
          itemStyle: { borderColor: palette.card, borderWidth: 2 },
          label: { show: false },
          data: slices.map((item) => ({ name: item.label, value: item.tokens })),
        },
      ],
    }),
    [slices, palette, t],
  )

  return <EChart option={option} label={t('charts.composition')} />
}

export function BarChart({
  bars,
  palette,
  label,
  suffix = '',
}: {
  bars: DashboardBar[]
  palette: ChartPalette
  label: string
  suffix?: string
}) {
  const { t } = useTranslation('dashboard')
  const option = useMemo<EChartsOption>(
    () => ({
      animationDuration: 260,
      color: [palette.primary],
      grid: { left: 8, right: 12, top: 12, bottom: 4, containLabel: true },
      tooltip: {
        ...tooltipBase(palette),
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        valueFormatter: (value) => `${Number(value ?? 0).toLocaleString()}${suffix}`,
      },
      xAxis: { type: 'value', ...axisBase(palette) },
      yAxis: {
        type: 'category',
        data: bars.map((item) => item.label),
        ...axisBase(palette),
        splitLine: { show: false },
      },
      series: [
        {
          type: 'bar',
          barMaxWidth: 18,
          itemStyle: { borderRadius: [0, 4, 4, 0] },
          data: bars.map((item) => item.value),
        },
      ],
    }),
    [bars, palette, suffix],
  )

  return <EChart option={option} label={label || t('charts.composition')} />
}

export function HourlyChart({ bars, palette }: { bars: DashboardBar[]; palette: ChartPalette }) {
  const { t } = useTranslation('dashboard')
  const option = useMemo<EChartsOption>(
    () => ({
      animationDuration: 260,
      color: [palette.success],
      grid: { left: 8, right: 12, top: 12, bottom: 4, containLabel: true },
      tooltip: {
        ...tooltipBase(palette),
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        valueFormatter: (value) => `${t('charts.requests')}: ${Number(value ?? 0)}`,
      },
      xAxis: { type: 'category', data: bars.map((item) => item.label), ...axisBase(palette) },
      yAxis: { type: 'value', minInterval: 1, ...axisBase(palette) },
      series: [
        {
          type: 'bar',
          barMaxWidth: 14,
          itemStyle: { borderRadius: [3, 3, 0, 0] },
          data: bars.map((item) => item.value),
        },
      ],
    }),
    [bars, palette, t],
  )

  return <EChart option={option} label={t('charts.activity')} minHeight={180} />
}

export function CostTopChart({
  slices,
  palette,
}: {
  slices: DashboardSlice[]
  palette: ChartPalette
}) {
  const { t } = useTranslation('dashboard')
  const option = useMemo<EChartsOption>(
    () => ({
      animationDuration: 260,
      color: [palette.warning],
      grid: { left: 8, right: 24, top: 12, bottom: 4, containLabel: true },
      tooltip: {
        ...tooltipBase(palette),
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        valueFormatter: (value) => `$${Number(value ?? 0).toFixed(4)}`,
      },
      xAxis: { type: 'value', ...axisBase(palette) },
      yAxis: {
        type: 'category',
        data: slices.map((item) => item.label).reverse(),
        ...axisBase(palette),
        splitLine: { show: false },
      },
      series: [
        {
          type: 'bar',
          barMaxWidth: 18,
          itemStyle: { borderRadius: [0, 4, 4, 0] },
          label: { show: true, position: 'right', color: palette.muted, fontSize: 10 },
          data: slices.map((item) => item.costUsd).reverse(),
        },
      ],
    }),
    [slices, palette],
  )

  return <EChart option={option} label={t('charts.topCost')} minHeight={180} />
}
