import * as CheckboxPrimitive from '@radix-ui/react-checkbox'
import { Check, Minus } from 'lucide-react'
import { useId, type ComponentProps, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

export interface CheckboxProps extends ComponentProps<typeof CheckboxPrimitive.Root> {
  label?: ReactNode
}

export function Checkbox({ className, label, id, ...props }: CheckboxProps) {
  const autoId = useId()
  const inputId = id ?? autoId
  const box = (
    <CheckboxPrimitive.Root
      id={inputId}
      className={cn(
        'group relative size-4 shrink-0 cursor-pointer rounded-xs border border-input bg-control-fill transition-colors duration-150 outline-none',
        // The visible box stays 16px; the hit region grows to 28px.
        'before:absolute before:-inset-1.5 before:content-[""]',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        'disabled:cursor-not-allowed disabled:opacity-40',
        'data-[state=checked]:border-primary-solid data-[state=checked]:bg-primary-solid data-[state=checked]:text-primary-foreground',
        'data-[state=indeterminate]:border-primary-solid data-[state=indeterminate]:bg-primary-solid data-[state=indeterminate]:text-primary-foreground',
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator className="flex items-center justify-center text-current">
        <Check
          size={12}
          strokeWidth={2.5}
          className="group-data-[state=indeterminate]:hidden"
          aria-hidden="true"
        />
        <Minus
          size={12}
          strokeWidth={2.5}
          className="hidden group-data-[state=indeterminate]:block"
          aria-hidden="true"
        />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )

  if (!label) return box

  return (
    <label
      htmlFor={inputId}
      className="inline-flex cursor-pointer items-center gap-2 text-body select-none"
    >
      {box}
      <span>{label}</span>
    </label>
  )
}
