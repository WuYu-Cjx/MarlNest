import { cn } from '@/lib/utils'

/**
 * Brand mark shown in the sidebar anchor and the About page. The artwork is a
 * generated asset (see scripts/gen-icon.mjs), not a drawn-in-code symbol, so
 * every surface uses the same image as the installer, taskbar and tray.
 * Decorative: the adjacent text supplies the accessible name.
 */
export function Logo({ className }: { className?: string }) {
  return (
    <img
      src="./app-icon.png"
      alt=""
      aria-hidden="true"
      draggable={false}
      className={cn('inline-block size-7 shrink-0 object-contain', className)}
    />
  )
}
