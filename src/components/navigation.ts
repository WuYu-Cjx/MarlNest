import {
  AlarmClock,
  AppWindow,
  Brain,
  Cable,
  Info,
  LayoutDashboard,
  MessageSquare,
  Puzzle,
  Settings,
  UsersRound,
  type LucideIcon,
} from 'lucide-react'

export type NavKey =
  | 'dashboard'
  | 'chat'
  | 'team'
  | 'tasks'
  | 'memory'
  | 'members'
  | 'providers'
  | 'skills'
  | 'floating'
  | 'settings'
  | 'about'

export interface NavItem {
  key: NavKey
  to: string
  icon: LucideIcon
}

export const PRIMARY_NAV: NavItem[] = [
  { key: 'dashboard', to: '/', icon: LayoutDashboard },
  { key: 'chat', to: '/chat', icon: MessageSquare },
  { key: 'team', to: '/team', icon: UsersRound },
  { key: 'tasks', to: '/tasks', icon: AlarmClock },
  { key: 'memory', to: '/memory', icon: Brain },
  { key: 'providers', to: '/providers', icon: Cable },
  { key: 'skills', to: '/skills', icon: Puzzle },
  { key: 'floating', to: '/floating', icon: AppWindow },
]

export const FOOTER_NAV: NavItem[] = [
  { key: 'settings', to: '/settings', icon: Settings },
  { key: 'about', to: '/about', icon: Info },
]

export const ALL_NAV: NavItem[] = [...PRIMARY_NAV, ...FOOTER_NAV]
