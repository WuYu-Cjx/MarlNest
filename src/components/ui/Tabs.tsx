import * as TabsPrimitive from '@radix-ui/react-tabs'
import { useLayoutEffect, useRef, useState, type ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export const Tabs = TabsPrimitive.Root

/**
 * Segmented control. The selection thumb is a single element that travels
 * between segments, so the current choice is always visible and its movement
 * is one short transition rather than a per-segment fade.
 */
export function TabsList({
  className,
  children,
  ...props
}: ComponentProps<typeof TabsPrimitive.List>) {
  const listRef = useRef<HTMLDivElement>(null)
  const [thumb, setThumb] = useState({ x: 0, width: 0, visible: false })

  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return

    const measure = (): void => {
      const active = list.querySelector<HTMLElement>('[role="tab"][data-state="active"]')
      if (!active) {
        setThumb((current) => (current.visible ? { ...current, visible: false } : current))
        return
      }
      setThumb({ x: active.offsetLeft, width: active.offsetWidth, visible: true })
    }

    measure()
    const resize = new ResizeObserver(measure)
    resize.observe(list)
    const state = new MutationObserver(measure)
    state.observe(list, { subtree: true, attributes: true, attributeFilter: ['data-state'] })
    return () => {
      resize.disconnect()
      state.disconnect()
    }
  }, [])

  return (
    <TabsPrimitive.List
      ref={listRef}
      className={cn(
        'relative inline-flex h-control-md items-center gap-0.5 rounded-lg bg-segmented-track p-0.5 text-muted-foreground',
        className,
      )}
      {...props}
    >
      {children}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0.5 bottom-0.5 left-0 rounded-md bg-segmented-thumb shadow-sm transition-[transform,width,opacity] duration-200 ease-move"
        style={{
          width: thumb.width,
          transform: `translateX(${thumb.x}px)`,
          opacity: thumb.visible ? 1 : 0,
        }}
      />
    </TabsPrimitive.List>
  )
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        'relative z-10 inline-flex h-control-sm items-center justify-center rounded-md px-3 text-callout font-medium whitespace-nowrap',
        'transition-colors duration-150 outline-none',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        'disabled:pointer-events-none disabled:opacity-40',
        'data-[state=active]:text-foreground data-[state=inactive]:hover:text-foreground',
        className,
      )}
      {...props}
    />
  )
}

export function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      className={cn(
        'mt-3 rounded-xl border border-border bg-card p-4 text-body text-card-foreground outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        className,
      )}
      {...props}
    />
  )
}
