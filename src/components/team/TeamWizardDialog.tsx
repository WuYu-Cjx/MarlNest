import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { Check, ChevronLeft, ChevronRight, Crown } from 'lucide-react'
import type { MemberView } from '@shared/roster'
import type { TeamRoomCreateInput, TeamRoomView } from '@shared/team'
import {
  Avatar,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from '@/components/ui'
import { unwrap } from '@/lib/ipc'
import { positionIdentity } from '@/lib/roster'
import { describeTeamError } from '@/lib/team'
import { cn } from '@/lib/utils'

export interface TeamWizardDialogProps {
  open: boolean
  members: MemberView[]
  onClose: () => void
  onCreated: (room: TeamRoomView) => void
}

function MemberIdentity({ member, t }: { member: MemberView; t: TFunction }) {
  const position = positionIdentity(member.position, t, t('member.positionMissing'))
  return (
    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
      <span className="max-w-44 truncate text-callout font-medium text-foreground">
        <bdi>{member.name}</bdi>
      </span>
      <Badge
        variant="secondary"
        className="max-w-36 min-w-0"
        title={position.raw ?? position.label}
      >
        {position.raw ? <bdi className="truncate">{position.raw}</bdi> : position.label}
      </Badge>
      <Badge variant="outline">{member.modelName}</Badge>
    </span>
  )
}

function TeamWizardForm({ members, onClose, onCreated }: Omit<TeamWizardDialogProps, 'open'>) {
  const { t } = useTranslation('team')
  const { t: tRoles } = useTranslation('roles')
  const [step, setStep] = useState<1 | 2>(1)
  const [secretaryId, setSecretaryId] = useState('')
  const [roomName, setRoomName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const secretary = members.find((member) => member.id === secretaryId) ?? null
  const rows = useMemo(
    () => members.filter((member) => member.id !== secretaryId),
    [members, secretaryId],
  )
  const canFinish = Boolean(secretaryId) && rows.length > 0 && !submitting

  const submit = async (): Promise<void> => {
    const bridge = window.marl?.team
    if (!bridge || !canFinish || submitting) return
    setError(null)
    setSubmitting(true)
    try {
      // Positions come from the member records; creating a room must not
      // reassign or overwrite them.
      const payload: TeamRoomCreateInput = {
        name: roomName.trim() ? roomName.trim() : undefined,
        secretaryMemberId: secretaryId,
        members: rows.map((member) => ({ memberId: member.id })),
      }
      const room = await unwrap(bridge.createRoom(payload))
      onCreated(room)
    } catch (caught) {
      setError(describeTeamError(caught, t))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto" data-team-wizard>
      <DialogHeader>
        <DialogTitle>{t('wizard.title')}</DialogTitle>
        <DialogDescription>
          {step === 1 ? t('wizard.step1Hint') : t('wizard.step2Hint')}
        </DialogDescription>
      </DialogHeader>

      <div className="flex items-center gap-2 text-footnote" data-wizard-steps>
        <span
          className={cn(
            'flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium',
            step === 1 ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground',
          )}
          data-wizard-step-label="1"
        >
          1<span>{t('wizard.step1')}</span>
        </span>
        <span className="h-px flex-1 bg-border" aria-hidden="true" />
        <span
          className={cn(
            'flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium',
            step === 2 ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground',
          )}
          data-wizard-step-label="2"
        >
          2<span>{t('wizard.step2')}</span>
        </span>
      </div>

      {members.length === 0 ? (
        <p
          className="rounded-xl bg-muted/60 px-3 py-2 text-footnote text-muted-foreground"
          data-wizard-empty
        >
          {t('wizard.noMembers')}
        </p>
      ) : step === 1 ? (
        <div
          className="flex flex-col gap-2"
          role="radiogroup"
          aria-label={t('wizard.selectSecretary')}
        >
          {members.map((member) => {
            const selected = member.id === secretaryId
            return (
              <button
                key={member.id}
                type="button"
                role="radio"
                aria-checked={selected}
                data-wizard-secretary-option={member.id}
                data-selected={selected ? 'true' : undefined}
                onClick={() => setSecretaryId(member.id)}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-start transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                  selected
                    ? 'border-primary bg-primary/8'
                    : 'border-border bg-card hover:bg-accent/60',
                )}
              >
                <Avatar name={member.name} color={member.color} size="md" />
                <MemberIdentity member={member} t={tRoles} />
                {member.canBeSecretary ? (
                  <Crown
                    size={14}
                    strokeWidth={1.75}
                    className="shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                ) : null}
                <span
                  className={cn(
                    'flex size-5 shrink-0 items-center justify-center rounded-full border',
                    selected
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-input text-transparent',
                  )}
                  aria-hidden="true"
                >
                  <Check size={12} strokeWidth={2.5} />
                </span>
              </button>
            )
          })}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2">
            <Badge variant="warning" data-wizard-secretary-badge>
              {t('wizard.secretaryBadge')}
            </Badge>
            {secretary ? (
              <>
                <Avatar name={secretary.name} color={secretary.color} size="sm" />
                <span className="truncate text-footnote font-medium">
                  <bdi>{secretary.name}</bdi>
                </span>
                <span className="ms-auto shrink-0 text-caption text-muted-foreground">
                  {t('wizard.secretaryHint')}
                </span>
              </>
            ) : (
              <span className="text-footnote text-muted-foreground">
                {t('wizard.unselectedSecretary')}
              </span>
            )}
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="text-footnote font-medium text-foreground">
              {t('wizard.roomName')}
            </span>
            <Input
              value={roomName}
              onChange={(event) => setRoomName(event.target.value)}
              placeholder={t('wizard.roomNamePlaceholder')}
              aria-label={t('wizard.roomName')}
              data-wizard-room-name
            />
          </label>

          {rows.length === 0 ? (
            <p
              className="rounded-xl bg-warning/12 px-3 py-2 text-footnote text-warning"
              data-wizard-need-member
            >
              {t('wizard.needAnotherMember')}
            </p>
          ) : (
            <>
              <p className="text-caption text-muted-foreground" data-wizard-position-hint>
                {t('wizard.positionFromMember')}
              </p>
              <ul className="flex flex-col gap-2">
                {rows.map((member) => (
                  <li
                    key={member.id}
                    className="flex items-center gap-2 rounded-xl border border-border bg-card p-3"
                    data-wizard-row={member.id}
                  >
                    <Avatar name={member.name} color={member.color} size="md" />
                    <MemberIdentity member={member} t={tRoles} />
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      {error ? (
        <p
          className="rounded-xl bg-destructive/10 px-3 py-2 text-footnote text-destructive"
          role="alert"
          data-wizard-error
        >
          {error}
        </p>
      ) : null}

      <DialogFooter>
        {step === 1 ? (
          <>
            <Button variant="glass" onClick={onClose}>
              {t('common:actions.cancel')}
            </Button>
            <Button
              variant="prominent"
              disabled={!secretaryId || members.length === 0}
              onClick={() => setStep(2)}
              data-wizard-next
            >
              {t('wizard.next')}
              <ChevronRight size={14} strokeWidth={1.75} aria-hidden="true" />
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="glass"
              onClick={() => setStep(1)}
              disabled={submitting}
              data-wizard-back
            >
              <ChevronLeft size={14} strokeWidth={1.75} aria-hidden="true" />
              {t('wizard.back')}
            </Button>
            <Button
              variant="prominent"
              disabled={!canFinish}
              loading={submitting}
              onClick={() => void submit()}
              data-wizard-finish
            >
              {submitting ? t('wizard.creating') : t('wizard.finish')}
            </Button>
          </>
        )}
      </DialogFooter>
    </DialogContent>
  )
}

export function TeamWizardDialog({ open, members, onClose, onCreated }: TeamWizardDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      {open ? (
        <TeamWizardForm key="new-team" members={members} onClose={onClose} onCreated={onCreated} />
      ) : null}
    </Dialog>
  )
}
