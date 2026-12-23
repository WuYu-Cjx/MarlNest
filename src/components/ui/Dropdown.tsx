import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu'
import { Check } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'

export const Dropdown = DropdownMenuPrimitive.Root
export const DropdownTrigger = DropdownMenuPrimitive.Trigger
export const DropdownGroup = DropdownMenuPrimitive.Group
export const DropdownRadioGroup = DropdownMenuPrimitive.RadioGroup

/** Shared row metrics: 28px rows, 8px radius inside a 14px menu with 6px padding. */
const ITEM_CLASSES =
  'relative flex h-control-md w-full cursor-default items-center gap-2 rounded-md px-2 text-body outline-none select-none transition-colors duration-100 data-[disabled]:pointer-events-none data-[disabled]:opacity-40'

interface ItemContentProps {
  icon?: ReactNode
  shortcut?: string
  children?: ReactNode
}

function ItemContent({ icon, shortcut, children }: ItemContentProps) {
  return (
    <>
      {icon ? (
        <span className="shrink-0 text-muted-foreground" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {shortcut ? (
        <span className="shrink-0 text-caption text-muted-foreground">{shortcut}</span>
      ) : null}
    </>
  )
}

export function DropdownContent({
  className,
  align = 'start',
  sideOffset = 6,
  ...props
}: ComponentProps<typeof DropdownMenuPrimitive.Content>) {
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        align={align}
        sideOffset={sideOffset}
        collisionPadding={8}
        className={cn(
          'z-50 min-w-48 overflow-hidden rounded-xl p-1.5 text-popover-foreground glass-popover',
          'origin-[var(--radix-dropdown-menu-content-transform-origin)]',
          'data-[state=open]:animate-menu-in data-[state=closed]:animate-menu-out',
          className,
        )}
        {...props}
      />
    </DropdownMenuPrimitive.Portal>
  )
}

export interface DropdownItemProps extends ComponentProps<typeof DropdownMenuPrimitive.Item> {
  icon?: ReactNode
  shortcut?: string
  destructive?: boolean
}

export function DropdownItem({
  className,
  icon,
  shortcut,
  destructive = false,
  children,
  ...props
}: DropdownItemProps) {
  return (
    <DropdownMenuPrimitive.Item
      className={cn(
        ITEM_CLASSES,
        destructive
          ? 'text-destructive data-[highlighted]:bg-destructive-solid data-[highlighted]:text-destructive-foreground'
          : 'data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground',
        className,
      )}
      {...props}
    >
      <ItemContent icon={icon} shortcut={shortcut}>
        {children}
      </ItemContent>
    </DropdownMenuPrimitive.Item>
  )
}

export interface DropdownRadioItemProps extends ComponentProps<
  typeof DropdownMenuPrimitive.RadioItem
> {
  icon?: ReactNode
}

/** A single-choice row; the checkmark shows which option is currently in effect. */
export function DropdownRadioItem({ className, icon, children, ...props }: DropdownRadioItemProps) {
  return (
    <DropdownMenuPrimitive.RadioItem
      className={cn(
        ITEM_CLASSES,
        'data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground',
        className,
      )}
      {...props}
    >
      <ItemContent icon={icon}>{children}</ItemContent>
      <DropdownMenuPrimitive.ItemIndicator className="shrink-0 text-primary">
        <Check size={14} strokeWidth={2} aria-hidden="true" />
      </DropdownMenuPrimitive.ItemIndicator>
    </DropdownMenuPrimitive.RadioItem>
  )
}

export function DropdownSeparator({
  className,
  ...props
}: ComponentProps<typeof DropdownMenuPrimitive.Separator>) {
  return (
    <DropdownMenuPrimitive.Separator
      className={cn('-mx-1.5 my-1 h-px bg-border', className)}
      {...props}
    />
  )
}

export function DropdownLabel({
  className,
  ...props
}: ComponentProps<typeof DropdownMenuPrimitive.Label>) {
  return (
    <DropdownMenuPrimitive.Label
      className={cn('px-2 py-1 text-caption font-medium text-muted-foreground', className)}
      {...props}
    />
  )
}
