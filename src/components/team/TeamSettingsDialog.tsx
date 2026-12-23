import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Crown, Plus, Trash2, UserMinus } from 'lucide-react'
import type { MemberView } from '@shared/roster'
import type { TeamRoomView, TeamMemberView } from '@shared/team'
import {
  Avatar,
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  Select,
} from '@/components/ui'
import { unwrap } from '@/lib/ipc'
import { positionIdentity } from '@/lib/roster'
import { describeTeamError } from '@/lib/team'
import { toast } from '@/stores/toast'

export interface TeamSettingsDialogProps {
  open: boolean
  room: TeamRoomView
  allMembers: MemberView[]
  onClose: () => void
  onDeleted: (roomId: string) => void
}

export function TeamSettingsDialog(props: TeamSettingsDialogProps & { open: boolean }) {
  const { open, room, allMembers, onClose, onDeleted } = props
  const { t } = useTranslation('team')
  const { t: tRoles } = useTranslation('roles')
  const [name, setName] = useState(room.name)
  const [confirmSecretaryId, setConfirmSecretaryId] = useState<string | null>(null)
  const [addMemberId, setAddMemberId] = useState('')
  const [removeTarget, setRemoveTarget] = useState<TeamMemberView | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const addable = useMemo(
    () => allMembers.filter((member) => !room.members.some((row) => row.id === member.id)),
    [allMembers, room.members],
  )
  const pendingSecretary = confirmSecretaryId
    ? (room.members.find((member) => member.id === confirmSecretaryId) ?? null)
    : null

  const fail = (caught: unknown): void => {
    const message = describeTeamError(caught, t)
    setError(message)
    toast({ title: message, variant: 'error' })
  }

  const saveName = async (): Promise<void> => {
    const bridge = window.marl?.team
    if (!bridge || busy) return
    setError(null)
    setBusy(true)
    try {
      await unwrap(bridge.updateRoom({ roomId: room.id, name }))
      toast({ title: t('settings.renamed'), variant: 'success' })
    } catch (caught) {
      fail(caught)
    } finally {
      setBusy(false)
    }
  }

  const confirmSecretaryChange = async (): Promise<void> => {
    const bridge = window.marl?.team
    if (!bridge || !confirmSecretaryId || busy) return
    setError(null)
    setBusy(true)
    try {
      await unwrap(bridge.updateRoom({ roomId: room.id, secretaryMemberId: confirmSecretaryId }))
      setConfirmSecretaryId(null)
      toast({ title: t('settings.secretaryChanged'), variant: 'success' })
    } catch (caught) {
      fail(caught)
      throw caught
    } finally {
      setBusy(false)
    }
  }

  const addMember = async (): Promise<void> => {
    const bridge = window.marl?.team
    if (!bridge || !addMemberId || busy) return
    setError(null)
    setBusy(true)
    try {
      await unwrap(bridge.addMember(room.id, addMemberId))
      setAddMemberId('')
      toast({ title: t('settings.memberAdded'), variant: 'success' })
    } catch (caught) {
      fail(caught)
    } finally {
      setBusy(false)
    }
  }

  const confirmRemoveMember = async (): Promise<void> => {
    const bridge = window.marl?.team
    if (!bridge || !removeTarget || busy) return
    setError(null)
    setBusy(true)
    try {
      await unwrap(bridge.removeMember(room.id, removeTarget.id))
      setRemoveTarget(null)
      toast({ title: t('settings.memberRemoved'), variant: 'success' })
    } catch (caught) {
      fail(caught)
      throw caught
    } finally {
      setBusy(false)
    }
  }

  const confirmDeleteRoom = async (): Promise<void> => {
    const bridge = window.marl?.team
    if (!bridge || busy) return
    setError(null)
    setBusy(true)
    try {
      await unwrap(bridge.removeRoom(room.id))
      setDeleteOpen(false)
      toast({ title: t('settings.deleted'), variant: 'success' })
      onDeleted(room.id)
      onClose()
    } catch (caught) {
      fail(caught)
      throw caught
    } finally {
      setBusy(false)
    }
  }

  if (!open) return null

  return (
    <>
      <Dialog
        open
        onOpenChange={(next) => {
          // Nested confirm dialogs render in their own portal: interacting with
          // them is "outside" this dialog, so ignore that until they close.
          if (!next && (confirmSecretaryId !== null || removeTarget !== null || deleteOpen)) return
          if (!next) onClose()
        }}
      >
        <DialogContent className="max-h-[88vh] max-w-xl overflow-y-auto" data-team-settings>
          <DialogHeader>
            <DialogTitle>{t('settings.title')}</DialogTitle>
            <DialogDescription>
              <bdi>{room.name}</bdi>
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-4">
            <section className="flex flex-col gap-1.5">
              <label
                className="text-footnote font-medium text-foreground"
                htmlFor="team-settings-name"
              >
                {t('settings.nameLabel')}
              </label>
              <div className="flex items-center gap-2">
                <Input
                  id="team-settings-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  aria-label={t('settings.nameLabel')}
                  data-settings-name-input
                />
                <Button
                  variant="glass"
                  loading={busy}
                  onClick={() => void saveName()}
                  data-settings-save-name
                >
                  {t('settings.rename')}
                </Button>
              </div>
            </section>

            <section className="flex flex-col gap-1.5 border-t border-border pt-3">
              <span className="text-footnote font-medium text-foreground">
                {t('settings.secretaryLabel')}
              </span>
              <div data-settings-secretary-select>
                <Select
                  value={room.secretaryMemberId ?? undefined}
                  onValueChange={(value) => {
                    if (value !== room.secretaryMemberId) setConfirmSecretaryId(value)
                  }}
                  options={room.members.map((member) => ({
                    value: member.id,
                    label: member.name,
                  }))}
                  placeholder={t('list.noSecretary')}
                  aria-label={t('settings.secretaryLabel')}
                />
              </div>
              <p className="text-caption text-muted-foreground">{t('settings.secretaryHint')}</p>
            </section>

            <section className="flex flex-col gap-2 border-t border-border pt-3">
              <span className="text-footnote font-medium text-foreground">
                {t('settings.membersLabel')}
              </span>
              <ul className="flex flex-col gap-1.5" data-settings-members>
                {room.members.map((member) => {
                  const identity = positionIdentity(
                    member.position,
                    tRoles,
                    t('member.positionMissing'),
                  )
                  return (
                    <li
                      key={member.id}
                      className="flex items-center gap-2 rounded-xl border border-border bg-card px-2.5 py-1.5"
                      data-settings-member={member.id}
                      data-settings-member-secretary={member.isSecretary ? 'true' : undefined}
                    >
                      <Avatar name={member.name} color={member.color} size="md" />
                      <span className="max-w-40 min-w-0 truncate text-footnote font-medium">
                        <bdi>{member.name}</bdi>
                      </span>
                      <Badge
                        variant="secondary"
                        className="max-w-36 min-w-0"
                        title={identity.raw ?? identity.label}
                      >
                        {identity.raw ? (
                          <bdi className="truncate">{identity.raw}</bdi>
                        ) : (
                          identity.label
                        )}
                      </Badge>
                      <Badge variant="outline">{member.modelName}</Badge>
                      {member.isSecretary ? (
                        <Badge variant="warning" className="ms-auto" data-secretary-badge>
                          <Crown size={11} strokeWidth={1.75} aria-hidden="true" />
                          {t('chat.secretaryBadge')}
                        </Badge>
                      ) : (
                        <Button
                          variant="plain"
                          size="icon"
                          className="ms-auto"
                          disabled={busy}
                          aria-label={t('settings.removeMember')}
                          title={t('settings.removeMember')}
                          onClick={() => setRemoveTarget(member)}
                          data-settings-remove-member={member.id}
                        >
                          <UserMinus size={14} strokeWidth={1.6} aria-hidden="true" />
                        </Button>
                      )}
                    </li>
                  )
                })}
              </ul>

              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1" data-settings-add-member-select>
                  <Select
                    value={addMemberId || undefined}
                    onValueChange={setAddMemberId}
                    options={addable.map((member) => ({
                      value: member.id,
                      label: member.name,
                    }))}
                    placeholder={t('settings.addMemberPlaceholder')}
                    aria-label={t('settings.addMember')}
                    disabled={addable.length === 0}
                    size="sm"
                  />
                </div>
                <Button
                  variant="glass"
                  size="sm"
                  loading={busy && addMemberId !== ''}
                  disabled={!addMemberId || busy}
                  onClick={() => void addMember()}
                  data-settings-add-member
                >
                  <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
                  {t('settings.add')}
                </Button>
              </div>
            </section>

            {error ? (
              <p
                className="rounded-xl bg-destructive/10 px-3 py-2 text-footnote text-destructive"
                role="alert"
                data-settings-error
              >
                {error}
              </p>
            ) : null}

            <section className="flex items-center justify-between gap-2 border-t border-border pt-3">
              <Button
                variant="destructive"
                size="sm"
                disabled={busy}
                onClick={() => setDeleteOpen(true)}
                data-settings-delete-room
              >
                <Trash2 size={14} strokeWidth={1.6} aria-hidden="true" />
                {t('settings.delete')}
              </Button>
              <Button variant="glass" onClick={onClose}>
                {t('common:actions.close')}
              </Button>
            </section>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmSecretaryId !== null}
        onOpenChange={(next) => {
          if (!next) setConfirmSecretaryId(null)
        }}
        title={t('settings.secretaryConfirmTitle', { name: pendingSecretary?.name ?? '' })}
        description={t('settings.secretaryConfirmDescription')}
        confirmLabel={t('settings.secretaryConfirmLabel')}
        onConfirm={confirmSecretaryChange}
      />

      <ConfirmDialog
        open={removeTarget !== null}
        onOpenChange={(next) => {
          if (!next) setRemoveTarget(null)
        }}
        title={t('settings.removeConfirmTitle', { name: removeTarget?.name ?? '' })}
        description={t('settings.removeConfirmDescription')}
        confirmLabel={t('settings.removeConfirmLabel')}
        variant="destructive"
        onConfirm={confirmRemoveMember}
      />

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={t('settings.deleteTitle', { name: room.name })}
        description={t('settings.deleteDescription')}
        confirmLabel={t('settings.deleteConfirm')}
        variant="destructive"
        onConfirm={confirmDeleteRoom}
      />
    </>
  )
}
