/** Small display formatters shared by the provider pages. */

/** `128000` -> `128K`, `1000000` -> `1M`, `0` -> `-`. */
export function formatCtxWindow(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '-'
  if (value >= 1_000_000)
    return `${Number((value / 1_000_000).toFixed(value % 1_000_000 === 0 ? 0 : 1))}M`
  if (value >= 1_000) return `${Number((value / 1_000).toFixed(value % 1_000 === 0 ? 0 : 1))}K`
  return String(value)
}

/** USD amount per 1M tokens, keeping at most 4 decimals and no trailing zeros. */
export function formatUsd(value: number): string {
  if (!Number.isFinite(value)) return '$0'
  const fixed = value.toFixed(4).replace(/\.?0+$/, '')
  return `$${fixed === '' ? '0' : fixed}`
}
