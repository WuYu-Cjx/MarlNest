import { forwardRef, type InputHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean
}

const FIELD_CLASSES =
  'flex w-full rounded-sm border border-input bg-control-fill px-2.5 text-body text-foreground transition-colors duration-150 outline-none placeholder:text-placeholder focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/35 disabled:cursor-not-allowed disabled:opacity-40'

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, invalid = false, ...props },
  ref,
) {
  return (
    <input
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cn(
        FIELD_CLASSES,
        'h-control-md',
        invalid &&
          'border-destructive focus-visible:border-destructive focus-visible:ring-destructive/35',
        className,
      )}
      {...props}
    />
  )
})
