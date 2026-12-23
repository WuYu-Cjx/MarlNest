import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ShieldAlert, ShieldCheck, X } from 'lucide-react'
import type { ApprovalRequest } from '@shared/conversation'
import { Button } from '@/components/ui'
import { unwrap } from '@/lib/ipc'
import { toast } from '@/stores/toast'

export interface ApprovalBarProps {
  roomId: string | null
  className?: string
}

/**
 * Shows pending tool-call approvals for the open conversation. The agent run
 * is blocked on the main process until the user approves or denies.
 */
export function ApprovalBar({ roomId, className }: ApprovalBarProps) {
  const { t } = useTranslation('chat')
  const [items, setItems] = useState<ApprovalRequest[]>([])
  const [busyId, setBusyId] = useState<string | null>(null)

  const load = useCallback(async (): Promise<void> => {
    const bridge = window.marl?.agent
    if (!bridge) return
    try {
      const list = await unwrap(bridge.listApprovals(roomId ?? undefined))
      setItems(list)
    } catch {
      setItems([])
    }
  }, [roomId])

  useEffect(() => {
    setItems([])
    void load()
  }, [load])

  useEffect(() => {
    const bridge = window.marl?.agent
    if (!bridge) return
    const offRequest = bridge.onApprovalRequest((request) => {
      if (roomId && request.roomId !== roomId) return
      setItems((prev) => (prev.some((item) => item.id === request.id) ? prev : [...prev, request]))
    })
    const offResolved = bridge.onApprovalResolved((event) => {
      setItems((prev) => prev.filter((item) => item.id !== event.id))
    })
    return () => {
      offRequest()
      offResolved()
    }
  }, [roomId])

  const decide = async (request: ApprovalRequest, approved: boolean, alwaysAllow = false): Promise<void> => {
    const bridge = window.marl?.agent
    if (!bridge) return
    setBusyId(request.id)
    try {
      await unwrap(bridge.decide({ id: request.id, approved, alwaysAllow }))
      setItems((prev) => prev.filter((item) => item.id !== request.id))
      if (alwaysAllow) toast({ title: t('approval.alwaysAllowedToast'), variant: 'success' })
    } catch {
      toast({ title: t('approval.failed'), variant: 'error' })
    } finally {
      setBusyId(null)
    }
  }

  if (!roomId || items.length === 0) return null
  const current = items[0]
  if (!current) return null
  const busy = busyId === current.id
  const more = items.length - 1

  return (
    <div
      className={className ?? 'mx-auto mb-2 w-full max-w-3xl px-4 sm:px-6'}
      data-approval-bar
      data-approval-id={current.id}
      role="alertdialog"
      aria-label={t('approval.title')}
    >
      <div className="rounded-2xl border border-warning/50 bg-warning/10 px-3 py-2.5 shadow-sm">
        <div className="flex items-start gap-2">
          <ShieldAlert size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-footnote font-medium text-foreground">
              {t('approval.title')}
              {current.memberName ? ` · ${current.memberName}` : ''}
              {more > 0 ? ` (+${more})` : ''}
            </p>
            <p className="mt-0.5 truncate text-footnote text-foreground/90" title={current.summary}>
              {current.summary}
            </p>
            {current.detail ? (
              <pre className="mt-1 max-h-24 overflow-auto rounded-lg bg-background/60 px-2 py-1 text-caption break-all whitespace-pre-wrap text-muted-foreground">
                {current.detail}
              </pre>
            ) : null}
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <Button
                variant="prominent"
                size="sm"
                loading={busy}
                onClick={() => void decide(current, true)}
                data-approval-approve
              >
                <ShieldCheck size={14} strokeWidth={1.75} aria-hidden="true" />
                {t('approval.approve')}
              </Button>
              <Button
                variant="glass"
                size="sm"
                disabled={busy}
                onClick={() => void decide(current, true, true)}
                data-approval-always
              >
                {t('approval.alwaysAllow')}
              </Button>
              <Button
                variant="plain"
                size="sm"
                disabled={busy}
                onClick={() => void decide(current, false)}
                data-approval-deny
              >
                <X size={14} strokeWidth={1.75} aria-hidden="true" />
                {t('approval.deny')}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
