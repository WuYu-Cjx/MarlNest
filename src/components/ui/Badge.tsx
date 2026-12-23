import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

export type BadgeVariant =
  'default' | 'secondary' | 'outline' | 'success' | 'warning' | 'destructive'

/** Tinted fills with text-safe semantic colours, so status never relies on hue alone. */
const BADGE_VARIANTS: Record<BadgeVariant, string> = {
  default: 'bg-primary/14 text-primary',
  secondary: 'bg-secondary text-secondary-foreground',
  outline: 'border border-border text-foreground',
  success: 'bg-success/14 text-success',
  warning: 'bg-warning/14 text-warning',
  destructive: 'bg-destructive/14 text-destructive',
}

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant
}

export function Badge({ className, variant = 'default', ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-caption leading-none font-medium whitespace-nowrap',
        BADGE_VARIANTS[variant],
        className,
      )}
      {...props}
    />
  )
}
