import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from './Button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './Dialog'

export interface ConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  variant?: 'default' | 'destructive'
  loading?: boolean
  onConfirm: () => void | Promise<void>
  children?: ReactNode
}

/**
 * Alert layout: centred title and message, equal-width buttons, Cancel on the
 * leading side and the confirming action on the trailing side.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel,
  variant = 'default',
  loading = false,
  onConfirm,
  children,
}: ConfirmDialogProps) {
  const { t } = useTranslation('common')
  const [busy, setBusy] = useState(false)
  const pending = busy || loading

  useEffect(() => {
    if (!open) setBusy(false)
  }, [open])

  const handleConfirm = async (): Promise<void> => {
    try {
      setBusy(true)
      await onConfirm()
    } catch {
      // Callers surface their own error feedback; keep the dialog open.
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next)
      }}
    >
      <DialogContent
        showClose={false}
        role="alertdialog"
        onEscapeKeyDown={(event) => pending && event.preventDefault()}
        className="max-w-sm gap-5"
      >
        <DialogHeader className="items-center pe-0 text-center">
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        {children}
        <DialogFooter>
          <Button
            variant="glass"
            className="sm:flex-1"
            disabled={pending}
            onClick={() => onOpenChange(false)}
          >
            {cancelLabel ?? t('actions.cancel')}
          </Button>
          <Button
            variant={variant === 'destructive' ? 'destructive' : 'prominent'}
            className="sm:flex-1"
            loading={pending}
            onClick={() => void handleConfirm()}
          >
            {confirmLabel ?? t('actions.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
