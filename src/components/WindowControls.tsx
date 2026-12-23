import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Maximize2, Minimize2, Minus, X } from 'lucide-react'
import { Button, Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui'
import { unwrap } from '@/lib/ipc'
import type { IpcResult } from '@shared/ipc'

/**
 * System-style window controls for the frameless main window (S70/HIG).
 * Buttons keep familiar symbols and ≥28px hit targets with accessible labels;
 * every action calls the real native window action, never a UI-only mimic.
 */
export function WindowControls() {
  const { t } = useTranslation('common')
  const bridge = window.marl?.windowChrome
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    if (!bridge) return
    let cancelled = false
    void unwrap(bridge.isMaximized())
      .then((value) => !cancelled && setMaximized(value))
      .catch(() => undefined)
    const off = bridge.onMaximizedChanged((value) => setMaximized(value))
    return () => {
      cancelled = true
      off()
    }
  }, [bridge])

  const action = (run: () => Promise<IpcResult<unknown>>): void => {
    void unwrap(run()).catch(() => undefined)
  }

  return (
    <div className="flex items-center gap-0.5" data-window-controls>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="plain"
            size="icon"
            aria-label={t('window.minimize')}
            onClick={() => action(() => bridge!.minimize())}
            data-window-minimize
          >
            <Minus size={15} strokeWidth={1.5} aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">{t('window.minimize')}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="plain"
            size="icon"
            aria-label={t(maximized ? 'window.restore' : 'window.maximize')}
            onClick={() => action(() => bridge!.maximize())}
            data-window-maximize
          >
            {maximized ? (
              <Minimize2 size={14} strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <Maximize2 size={14} strokeWidth={1.5} aria-hidden="true" />
            )}
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          {t(maximized ? 'window.restore' : 'window.maximize')}
        </TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="plain"
            size="icon"
            aria-label={t('window.close')}
            onClick={() => action(() => bridge!.close())}
            data-window-close
            className="hover:bg-destructive hover:text-destructive-foreground"
          >
            <X size={15} strokeWidth={1.5} aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">{t('window.close')}</TooltipContent>
      </Tooltip>
    </div>
  )
}
