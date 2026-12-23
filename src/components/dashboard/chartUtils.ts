import { useEffect, useState } from 'react'

/** Theme-derived colours and type scale used by every dashboard chart. */
export interface ChartPalette {
  primary: string
  foreground: string
  muted: string
  border: string
  card: string
  success: string
  warning: string
  destructive: string
  fontPx: number
}

export function readPalette(): ChartPalette {
  const style = window.getComputedStyle(document.documentElement)
  const token = (name: string, fallback: string): string =>
    style.getPropertyValue(name).trim() || fallback
  const fontPx = Number.parseFloat(style.fontSize)
  return {
    primary: token('--primary', '#6e7bff'),
    foreground: token('--foreground', '#f5f5f7'),
    muted: token('--muted-foreground', '#8e8e93'),
    border: token('--border', 'rgba(255,255,255,0.12)'),
    card: token('--card', '#0b0b0b'),
    success: token('--success', '#34c759'),
    warning: token('--warning', '#ff9f0a'),
    destructive: token('--destructive', '#ff453a'),
    fontPx: Number.isFinite(fontPx) && fontPx > 0 ? fontPx : 14,
  }
}

/** Re-reads CSS tokens whenever the theme or font size changes. */
export function useChartPalette(): ChartPalette {
  const [palette, setPalette] = useState<ChartPalette>(() => readPalette())
  useEffect(() => {
    const observer = new MutationObserver(() => setPalette(readPalette()))
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'style'],
    })
    return () => observer.disconnect()
  }, [])
  return palette
}

/** Stable series colours derived from the current theme tokens. */
export function chartSeriesColors(palette: ChartPalette): string[] {
  return [
    palette.primary,
    palette.success,
    palette.warning,
    palette.destructive,
    '#64d2ff',
    '#bf5af2',
    '#ffd60a',
    '#30d158',
  ]
}

export function hasChartData(items: unknown[]): boolean {
  return items.some((item) => {
    if (typeof item === 'number') return item > 0
    if (!item || typeof item !== 'object') return false
    return Object.values(item as Record<string, unknown>).some(
      (value) => typeof value === 'number' && value > 0,
    )
  })
}
