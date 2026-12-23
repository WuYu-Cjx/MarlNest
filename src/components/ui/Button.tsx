import { forwardRef, type ButtonHTMLAttributes } from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Every button is Liquid Glass or sits on it. `prominent` tints the glass with
 * the accent colour and is reserved for the one action a view is built around;
 * `plain` has no bezel and belongs inside glass bars and menus.
 */
export type ButtonVariant = 'prominent' | 'glass' | 'plain' | 'destructive'
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  prominent: 'glass-prominent',
  glass: 'glass-control text-foreground',
  plain: 'bg-transparent text-foreground hover:bg-accent active:bg-accent',
  destructive: 'glass-destructive',
}

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-control-sm gap-1 px-2.5 text-callout',
  md: 'h-control-md gap-1.5 px-3.5 text-body',
  lg: 'h-control-lg gap-2 px-4.5 text-body',
  icon: 'size-control-md p-0',
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    className,
    variant = 'glass',
    size = 'md',
    loading = false,
    disabled,
    children,
    type,
    ...props
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type ?? 'button'}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full font-medium whitespace-nowrap select-none',
        'transition-[background-color,border-color,color,opacity,box-shadow] duration-150 ease-entrance',
        'outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        'disabled:pointer-events-none disabled:opacity-40',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className,
      )}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? (
        <Loader2 size={16} strokeWidth={1.5} className="shrink-0 animate-spin" aria-hidden="true" />
      ) : null}
      {children}
    </button>
  )
})
