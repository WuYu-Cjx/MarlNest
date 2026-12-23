import { useTranslation } from 'react-i18next'
import { ALL_NAV, type NavKey } from '@/components/navigation'
import { EmptyState } from '@/components/ui'

export function PlaceholderPage({ navKey }: { navKey: NavKey }) {
  const { t: tNav } = useTranslation('nav')
  const { t } = useTranslation('common')
  const item = ALL_NAV.find((entry) => entry.key === navKey)
  const Icon = item?.icon

  return (
    <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col p-6">
      <EmptyState
        icon={Icon}
        title={t('page.placeholderTitle')}
        description={t('page.placeholderDescription', { module: tNav(navKey) })}
        className="flex-1"
      />
    </div>
  )
}
