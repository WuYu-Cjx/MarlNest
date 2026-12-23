import * as ToastPrimitive from '@radix-ui/react-toast'
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useToastStore, type ToastVariant } from '@/stores/toast'
import { cn } from '@/lib/utils'

const VARIANT_ICONS: Record<ToastVariant, typeof Info> = {
  default: Info,
  success: CircleCheck,
  error: CircleAlert,
  warning: TriangleAlert,
}

const VARIANT_COLORS: Record<ToastVariant, string> = {
  default: 'text-primary',
  success: 'text-success',
  error: 'text-destructive',
  warning: 'text-warning',
}

export function Toaster() {
  const { t } = useTranslation('common')
  const toasts = useToastStore((state) => state.toasts)
  const dismiss = useToastStore((state) => state.dismiss)

  return (
    <ToastPrimitive.Provider swipeDirection="right" duration={3200}>
      {toasts.map((item) => {
        const Icon = VARIANT_ICONS[item.variant]
        return (
          <ToastPrimitive.Root
            key={item.id}
            open
            duration={item.duration}
            onOpenChange={(open) => {
              if (!open) dismiss(item.id)
            }}
            className={cn(
              'pointer-events-auto flex w-80 max-w-[calc(100vw-2rem)] items-start gap-3 rounded-xl p-3 text-popover-foreground glass-popover',
              'data-[state=open]:animate-toast-in data-[state=closed]:animate-toast-out',
              'data-[swipe=cancel]:translate-x-0 data-[swipe=move]:translate-x-[var(--radix-toast-swipe-move-x)] data-[swipe=move]:transition-none data-[swipe=end]:translate-x-[var(--radix-toast-swipe-end-x)]',
            )}
          >
            <Icon
              size={18}
              strokeWidth={1.5}
              className={cn('mt-0.5 shrink-0', VARIANT_COLORS[item.variant])}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <ToastPrimitive.Title className="text-body font-medium">
                {item.title}
              </ToastPrimitive.Title>
              {item.description ? (
                <ToastPrimitive.Description className="mt-0.5 text-callout leading-relaxed text-muted-foreground">
                  {item.description}
                </ToastPrimitive.Description>
              ) : null}
            </div>
            <ToastPrimitive.Close
              aria-label={t('actions.close')}
              className="inline-flex size-control-sm shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <X size={14} strokeWidth={1.5} />
            </ToastPrimitive.Close>
          </ToastPrimitive.Root>
        )
      })}
      <ToastPrimitive.Viewport className="fixed end-0 bottom-0 z-[60] flex max-h-screen w-auto flex-col gap-2 p-4 outline-none" />
    </ToastPrimitive.Provider>
  )
}
