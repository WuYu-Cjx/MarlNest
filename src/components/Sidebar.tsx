import { NavLink, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FOOTER_NAV, PRIMARY_NAV, type NavItem } from '@/components/navigation'
import { Logo } from '@/components/Logo'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui'
import { cn } from '@/lib/utils'
import { useShellStore } from '@/stores/shell'

function SidebarItem({ item, collapsed }: { item: NavItem; collapsed: boolean }) {
  const { t } = useTranslation('nav')
  const location = useLocation()
  const Icon = item.icon
  const label = t(item.key)
  const isActive =
    item.to === '/'
      ? location.pathname === '/'
      : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`)

  // `className` must stay a string: the collapsed state wraps this link in a
  // Radix TooltipTrigger (asChild), whose Slot merges props with
  // `[slotValue, childValue].join(' ')` and would stringify a function prop.
  const link = (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      aria-label={collapsed ? label : undefined}
      className={cn(
        'flex h-row items-center gap-2.5 rounded-lg px-2.5 outline-none transition-colors duration-150',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        collapsed && 'justify-center gap-0 px-0',
        isActive
          ? 'bg-selection text-foreground [&>svg]:text-primary'
          : 'text-muted-foreground hover:bg-accent hover:text-foreground',
      )}
    >
      <Icon size={16} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
      <span
        aria-hidden={collapsed}
        className={cn(
          'truncate text-body transition-opacity duration-150',
          collapsed ? 'w-0 opacity-0' : 'opacity-100',
        )}
      >
        {label}
      </span>
    </NavLink>
  )

  if (!collapsed) return <li>{link}</li>

  return (
    <li>
      <Tooltip>
        <TooltipTrigger asChild>{link}</TooltipTrigger>
        <TooltipContent side="right">{label}</TooltipContent>
      </Tooltip>
    </li>
  )
}

/**
 * Sidebar navigation: one level, grouped by a hairline, with the current
 * location highlighted for as long as it is current. It floats on Liquid Glass
 * above the content layer; the show/hide control lives in the toolbar. A brand
 * anchor (logo + name) sits at the top so the app identity is present without
 * repeating the mark elsewhere.
 */
export function Sidebar() {
  const { t } = useTranslation('nav')
  const collapsed = useShellStore((state) => state.collapsed)

  return (
    <aside
      data-sidebar-collapsed={collapsed}
      className={cn(
        'flex h-full shrink-0 flex-col overflow-hidden glass-bar',
        'transition-[width] duration-300 ease-move',
        collapsed ? 'w-sidebar-collapsed' : 'w-sidebar',
      )}
    >
      {/* Brand anchor */}
      <div
        className={cn(
          'flex h-toolbar shrink-0 items-center gap-2.5 border-b border-border',
          collapsed ? 'justify-center px-0' : 'px-3',
        )}
      >
        <Logo className="size-7" />
        <span
          aria-hidden={collapsed}
          className={cn(
            'truncate text-headline font-semibold tracking-tight transition-opacity duration-150',
            collapsed ? 'w-0 opacity-0' : 'opacity-100',
          )}
        >
          {t('appName')}
        </span>
      </div>

      <nav aria-label={t('sectionMain')} className="flex min-h-0 flex-1 flex-col">
        <ul className="flex flex-1 flex-col gap-0.5 overflow-x-hidden overflow-y-auto px-2 pt-2">
          {PRIMARY_NAV.map((item) => (
            <SidebarItem key={item.key} item={item} collapsed={collapsed} />
          ))}
        </ul>
        <div className="shrink-0 px-2 pb-2">
          <div
            className={cn('mb-1.5 h-px bg-border', collapsed ? 'mx-3' : 'mx-2')}
            aria-hidden="true"
          />
          <ul className="flex flex-col gap-0.5" aria-label={t('sectionFooter')}>
            {FOOTER_NAV.map((item) => (
              <SidebarItem key={item.key} item={item} collapsed={collapsed} />
            ))}
          </ul>
        </div>
      </nav>
    </aside>
  )
}
