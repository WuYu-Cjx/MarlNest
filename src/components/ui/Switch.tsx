import * as SwitchPrimitive from '@radix-ui/react-switch'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export type SwitchProps = ComponentProps<typeof SwitchPrimitive.Root>

export function Switch({ className, ...props }: SwitchProps) {
  return (
    <SwitchPrimitive.Root
      className={cn(
        'peer inline-flex h-[calc(22*var(--px))] w-[calc(36*var(--px))] shrink-0 cursor-pointer items-center rounded-full border border-transparent bg-switch-off',
        'transition-colors duration-200 ease-move outline-none',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        'disabled:cursor-not-allowed disabled:opacity-40 data-[state=checked]:bg-primary-solid',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="pointer-events-none block size-[calc(18*var(--px))] rounded-full bg-white shadow-sm transition-transform duration-200 ease-move data-[state=checked]:translate-x-[calc(16*var(--px))] data-[state=unchecked]:translate-x-[calc(2*var(--px))] rtl:data-[state=checked]:-translate-x-[calc(16*var(--px))]" />
    </SwitchPrimitive.Root>
  )
}
