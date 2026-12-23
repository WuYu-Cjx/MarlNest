import { useEffect, useId, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Search } from 'lucide-react'
import type { DiscoveredModel } from '@shared/providers'
import { Badge, Checkbox, Input } from '@/components/ui'
import { formatCtxWindow, formatUsd } from '@/lib/format'
import { cn } from '@/lib/utils'

const PAGE_SIZE = 120

export interface DiscoveryListProps {
  models: DiscoveredModel[]
  selected: Set<string>
  onToggle: (modelKey: string) => void
  /** Model keys already registered on the provider; shown as added and locked. */
  existingKeys?: Set<string>
}

/**
 * Searchable list of models reported by a provider. Used by the detection
 * dialog, the "add model" form and the provider creation form.
 */
export function DiscoveryList({
  models,
  selected,
  onToggle,
  existingKeys,
}: DiscoveryListProps) {
  const { t } = useTranslation('providers')
  const idPrefix = useId()
  const [query, setQuery] = useState('')
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)

  useEffect(() => {
    setQuery('')
    setVisibleCount(PAGE_SIZE)
  }, [models])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return models
    return models.filter(
      (model) =>
        model.modelKey.toLowerCase().includes(needle) ||
        model.displayName.toLowerCase().includes(needle),
    )
  }, [models, query])

  const visible = filtered.slice(0, visibleCount)
  const remaining = filtered.length - visible.length

  return (
    <div className="flex flex-col gap-2" data-discovery-list>
      <div className="relative">
        <Search
          size={16}
          strokeWidth={1.5}
          aria-hidden="true"
          className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setVisibleCount(PAGE_SIZE)
          }}
          placeholder={t('detect.searchPlaceholder')}
          aria-label={t('detect.searchPlaceholder')}
          spellCheck={false}
          autoComplete="off"
          className="ps-8"
          data-discovery-search
        />
      </div>

      {filtered.length === 0 ? (
        <p className="px-1 py-6 text-center text-callout text-muted-foreground">
          {t('detect.noMatch')}
        </p>
      ) : (
        <div
          className="flex max-h-72 flex-col gap-0.5 overflow-y-auto rounded-xl border border-border bg-muted/20 p-1"
          role="group"
          aria-label={t('detect.found', { count: models.length })}
        >
          {visible.map((model, index) => {
            const rowId = `${idPrefix}-${index}`
            const existing = existingKeys?.has(model.modelKey) ?? false
            const isSelected = existing || selected.has(model.modelKey)
            const meta: string[] = []
            if (model.ctxWindow > 0) {
              meta.push(t('model.ctxWindow', { value: formatCtxWindow(model.ctxWindow) }))
            }
            if (model.priceIn > 0 || model.priceOut > 0) {
              meta.push(
                t('model.price', {
                  in: formatUsd(model.priceIn),
                  out: formatUsd(model.priceOut),
                }),
              )
            }
            return (
              <label
                key={model.modelKey}
                htmlFor={rowId}
                data-discovery-model={model.modelKey}
                className={cn(
                  'flex items-start gap-2.5 rounded-lg border border-transparent px-2.5 py-2 transition-colors duration-150',
                  existing
                    ? 'cursor-not-allowed opacity-60'
                    : 'cursor-pointer hover:bg-accent/50',
                  selected.has(model.modelKey) && !existing && 'border-primary/40 bg-primary/10',
                )}
              >
                <Checkbox
                  id={rowId}
                  checked={isSelected}
                  disabled={existing}
                  className="mt-0.5"
                  onCheckedChange={() => {
                    if (!existing) onToggle(model.modelKey)
                  }}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-callout font-medium text-foreground">
                      <bdi>{model.displayName}</bdi>
                    </span>
                    {model.displayName !== model.modelKey ? (
                      <code className="rounded bg-muted px-1.5 py-0.5 text-caption text-muted-foreground">
                        <bdi>{model.modelKey}</bdi>
                      </code>
                    ) : null}
                    {existing ? (
                      <Badge variant="secondary">{t('detect.added')}</Badge>
                    ) : null}
                    {model.capabilities.map((cap) => (
                      <Badge key={cap} variant="outline">
                        {t(`model.capabilities.${cap}`)}
                      </Badge>
                    ))}
                  </span>
                  {meta.length > 0 ? (
                    <span className="mt-0.5 block text-caption text-muted-foreground">
                      {meta.join(' · ')}
                    </span>
                  ) : null}
                </span>
              </label>
            )
          })}
          {remaining > 0 ? (
            <button
              type="button"
              onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
              className="mx-1 my-1 rounded-lg border border-border bg-control-fill px-3 py-1.5 text-callout text-muted-foreground transition-colors duration-150 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {t('detect.showMore', { count: remaining })}
            </button>
          ) : null}
        </div>
      )}
    </div>
  )
}
