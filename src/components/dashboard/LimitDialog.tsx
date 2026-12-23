import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { LimitState } from '@shared/dashboard'
import { unwrap } from '@/lib/ipc'
import { useLimitPromptStore } from '@/stores/limit'
import { toast } from '@/stores/toast'
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from '@/components/ui'

/** Global confirmation surface for S51; no "do not ask again" escape hatch. */
export function LimitDialog() {
  const { t } = useTranslation('dashboard')
  const prompt = useLimitPromptStore((state) => state.prompt)
  const clear = useLimitPromptStore((state) => state.clear)
  const [state, setState] = useState<LimitState | null>(null)
  const [newLimit, setNewLimit] = useState('')

  useEffect(() => {
    if (!prompt) return
    let alive = true
    void window.marl.dashboard
      .getLimitState()
      .then((result) => {
        if (!alive || !result.ok) return
        setState(result.data)
        setNewLimit(String(Math.max(10000, result.data.limitValue * 2)))
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [prompt])

  const withRetry = (action: () => Promise<void>): void => {
    const current = prompt
    if (!current) return
    void action()
      .then(() => {
        clear()
        current.retry()
      })
      .catch((error: unknown) => {
        toast({
          title: t('toast.limitFailed'),
          description: error instanceof Error ? error.message : undefined,
          variant: 'error',
        })
      })
  }

  const continueOnce = (): void => {
    const current = prompt
    if (!current) return
    withRetry(async () => {
      await unwrap(
        window.marl.dashboard.confirm({
          roomId: current.roomId,
          estimatedTokens: current.estimatedTokens,
          maxTokens: current.maxTokens,
        }),
      )
    })
  }

  const raiseAndContinue = (): void => {
    const current = prompt
    if (!current) return
    withRetry(async () => {
      await unwrap(window.marl.dashboard.raise(Number(newLimit)))
      if (current.kind === 'confirm') {
        await unwrap(
          window.marl.dashboard.confirm({
            roomId: current.roomId,
            estimatedTokens: current.estimatedTokens,
            maxTokens: current.maxTokens,
          }),
        )
      }
    })
  }

  const cancel = (): void => {
    const current = prompt
    if (!current) return
    void window.marl.dashboard.cancel(current.roomId).catch(() => undefined)
    clear()
  }

  const tokens = prompt ? prompt.estimatedTokens + prompt.maxTokens : 0
  const bodyKey = prompt?.kind === 'block' ? 'limit.blockBody' : 'limit.confirmBody'

  return (
    <Dialog open={Boolean(prompt)} onOpenChange={(open) => (!open ? cancel() : undefined)}>
      <DialogContent data-limit-dialog>
        <DialogHeader>
          <DialogTitle>
            {t(prompt?.kind === 'block' ? 'limit.blockTitle' : 'limit.confirmTitle')}
          </DialogTitle>
          <DialogDescription>
            {t(bodyKey, {
              tokens: tokens.toLocaleString(),
              used: (state?.usedTokens ?? 0).toLocaleString(),
              limit: (state?.limitValue ?? 0).toLocaleString(),
            })}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <label className="text-caption text-muted-foreground" htmlFor="limit-new-value">
            {t('limit.newLimit')}
          </label>
          <Input
            id="limit-new-value"
            data-limit-new-value
            type="number"
            min={1}
            value={newLimit}
            onChange={(event) => setNewLimit(event.target.value)}
          />
        </div>
        <DialogFooter>
          <Button variant="plain" onClick={cancel} data-limit-cancel>
            {t('limit.cancel')}
          </Button>
          {prompt?.kind === 'confirm' ? (
            <Button variant="glass" onClick={continueOnce} data-limit-continue>
              {t('limit.continue')}
            </Button>
          ) : null}
          <Button
            variant="prominent"
            onClick={raiseAndContinue}
            disabled={!(Number(newLimit) > 0)}
            data-limit-raise
          >
            {t('limit.raiseAndContinue')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
