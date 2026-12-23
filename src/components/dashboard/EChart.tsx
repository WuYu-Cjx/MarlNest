import { useEffect, useRef, useState } from 'react'
import * as echarts from 'echarts'
import { readPalette, type ChartPalette } from './chartUtils'

/**
 * ECharts host (S48). Colours and type scale come from the app's CSS tokens,
 * so switching theme or font size updates the chart without remounting it.
 */
export interface EChartProps {
  option: echarts.EChartsOption
  className?: string
  /** Accessible label for the canvas container. */
  label?: string
  minHeight?: number
}

export function EChart({ option, className, label, minHeight = 220 }: EChartProps) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const chartRef = useRef<echarts.ECharts | null>(null)
  const optionRef = useRef(option)
  const [palette, setPalette] = useState<ChartPalette>(() => readPalette())

  optionRef.current = option

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const chart = echarts.init(host, undefined, { renderer: 'canvas' })
    chartRef.current = chart
    chart.setOption(optionRef.current, true)

    const resizeObserver = new ResizeObserver(() => chart.resize())
    resizeObserver.observe(host)
    const observer = new MutationObserver(() => setPalette(readPalette()))
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'style'],
    })

    return () => {
      observer.disconnect()
      resizeObserver.disconnect()
      chart.dispose()
      chartRef.current = null
    }
  }, [])

  useEffect(() => {
    chartRef.current?.setOption(option, true)
  }, [option, palette])

  return (
    <div
      ref={hostRef}
      className={className}
      role="img"
      aria-label={label}
      style={{ width: '100%', height: `${minHeight}px` }}
    />
  )
}
