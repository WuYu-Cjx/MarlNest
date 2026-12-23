import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Save, ShieldCheck, ShieldAlert, ShieldQuestion } from 'lucide-react'
import type { PermissionMode } from '@shared/types'
import {
  DEFAULT_CONVERSATION_SETTINGS,
  TASK_BRIEF_MAX,
  type ConversationSettings,
} from '@shared/conversation'
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Switch,
  Textarea,
} from '@/components/ui'
import { reportIpcError, unwrap } from '@/lib/ipc'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast'

export interface ConversationSettingsDialogProps {
  open: boolean
  roomId: string
  roomName: string
  settings: ConversationSettings
  onClose: () => void
  onUpdated?: (settings: ConversationSettings) => void
}

const PERMISSION_OPTIONS: Array<{
  mode: PermissionMode
  icon: typeof ShieldCheck
  labelKey: string
  hintKey: string
}> = [
  {
    mode: 'full',
    icon: ShieldCheck,
    labelKey: 'settings.permission.full',
    hintKey: 'settings.permission.fullHint',
  },
  {
    mode: 'auto',
    icon: ShieldAlert,
    labelKey: 'settings.permission.auto',
    hintKey: 'settings.permission.autoHint',
  },
  {
    mode: 'manual',
    icon: ShieldQuestion,
    labelKey: 'settings.permission.manual',
    hintKey: 'settings.permission.manualHint',
  },
]

export function ConversationSettingsDialog({
  open,
  roomId,
  roomName,
  settings,
  onClose,
  onUpdated,
}: ConversationSettingsDialogProps) {
  const { t } = useTranslation('chat')
  const [taskBrief, setTaskBrief] = useState(settings.taskBrief)
  const [permissionMode, setPermissionMode] = useState<PermissionMode>(settings.permissionMode)
  const [proactiveEnabled, setProactiveEnabled] = useState(settings.proactiveEnabled)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setTaskBrief(settings.taskBrief)
    setPermissionMode(settings.permissionMode)
    setProactiveEnabled(settings.proactiveEnabled)
  }, [open, roomId, settings.taskBrief, settings.permissionMode, settings.proactiveEnabled])

  async function patch(input: {
    taskBrief?: string
    permissionMode?: PermissionMode
    proactiveEnabled?: boolean
  }): Promise<ConversationSettings | null> {
    const bridge = window.marl?.conversation
    if (!bridge) return null
    try {
      const next = await unwrap(bridge.updateSettings({ roomId, ...input }))
      onUpdated?.(next)
      return next
    } catch (error) {
      reportIpcError(error)
      toast({ title: t('settings.saveFailed'), variant: 'error' })
      return null
    }
  }

  const handleSave = async (): Promise<void> => {
    setSaving(true)
    const next = await patch({
      taskBrief,
      permissionMode,
      proactiveEnabled,
    })
    setSaving(false)
    if (next) {
      toast({ title: t('settings.saved'), variant: 'success' })
      onClose()
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('settings.title', { name: roomName })}</DialogTitle>
          <DialogDescription>{t('settings.description')}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-footnote font-medium text-foreground">
              {t('settings.taskBrief')}
            </span>
            <Textarea
              value={taskBrief}
              onChange={(event) => setTaskBrief(event.target.value)}
              placeholder={t('settings.taskBriefPlaceholder')}
              rows={3}
              maxLength={TASK_BRIEF_MAX}
              data-conversation-task-brief
            />
            <span className="text-caption text-muted-foreground">
              {t('settings.taskBriefHint')}
            </span>
          </label>

          <div className="flex flex-col gap-1.5">
            <span className="text-footnote font-medium text-foreground">
              {t('settings.permission.title')}
            </span>
            <div
              className="flex flex-col gap-1.5"
              role="radiogroup"
              aria-label={t('settings.permission.title')}
            >
              {PERMISSION_OPTIONS.map((option) => {
                const Icon = option.icon
                const active = permissionMode === option.mode
                return (
                  <button
                    key={option.mode}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    data-permission-option={option.mode}
                    onClick={() => setPermissionMode(option.mode)}
                    className={cn(
                      'flex items-start gap-2.5 rounded-xl border px-3 py-2 text-start transition-colors',
                      active
                        ? 'border-primary/70 bg-primary/10'
                        : 'border-border bg-card hover:bg-accent/50',
                    )}
                  >
                    <Icon
                      size={16}
                      strokeWidth={1.75}
                      className={cn(
                        'mt-0.5 shrink-0',
                        active ? 'text-primary' : 'text-muted-foreground',
                      )}
                      aria-hidden="true"
                    />
                    <span className="min-w-0">
                      <span className="block text-footnote font-medium text-foreground">
                        {t(option.labelKey)}
                      </span>
                      <span className="block text-caption text-muted-foreground">
                        {t(option.hintKey)}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="flex items-start justify-between gap-3 rounded-xl border border-border bg-card px-3 py-2.5">
            <div className="min-w-0">
              <span className="block text-footnote font-medium text-foreground">
                {t('settings.proactive')}
              </span>
              <span className="block text-caption text-muted-foreground">
                {t('settings.proactiveHint')}
              </span>
            </div>
            <Switch
              checked={proactiveEnabled}
              onCheckedChange={setProactiveEnabled}
              aria-label={t('settings.proactive')}
              data-conversation-proactive
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="glass" onClick={onClose} disabled={saving}>
            {t('common:actions.cancel')}
          </Button>
          <Button
            variant="prominent"
            loading={saving}
            onClick={() => void handleSave()}
            data-conversation-save
          >
            <Save size={14} strokeWidth={1.75} aria-hidden="true" />
            {t('common:actions.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export { DEFAULT_CONVERSATION_SETTINGS }
