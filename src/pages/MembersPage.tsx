import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import {
  Brain,
  Briefcase,
  Crown,
  MessageSquare,
  Pencil,
  Plus,
  Trash2,
  User,
  Users,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import {
  MEMBER_NAME_MAX,
  POSITION_NAME_MAX,
  ROSTER_COLORS,
  type MemberView,
  type PositionView,
} from '@shared/roster'
import type { ProviderView } from '@shared/providers'
import type { SkillView } from '@shared/skills'
import {
  Avatar,
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Input,
  Select,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  type SelectOption,
} from '@/components/ui'
import { reportIpcError, unwrap } from '@/lib/ipc'
import {
  describeRosterError,
  positionIcon,
  positionIdentity,
  presetDescription,
} from '@/lib/roster'
import { cn } from '@/lib/utils'
import { MemberMemoriesDialog } from '@/components/memory/MemberMemoriesDialog'
import { toast } from '@/stores/toast'

const USER_ROOT_VALUE = '__user__'
const DEFAULT_COLOR = ROSTER_COLORS[7] ?? '#334155'

function modelOptionsOf(providers: ProviderView[]): SelectOption[] {
  const options: SelectOption[] = []
  for (const provider of providers) {
    if (!provider.enabled) continue
    for (const model of provider.models) {
      if (!model.enabled) continue
      options.push({
        value: model.id,
        label:
          model.displayName && model.displayName !== model.modelKey
            ? `${provider.name} · ${model.displayName} (${model.modelKey})`
            : `${provider.name} · ${model.modelKey}`,
      })
    }
  }
  return options
}

/** Ids of a member plus everyone reporting (transitively) under them. */
function selfAndDescendants(members: MemberView[], rootId: string): Set<string> {
  const blocked = new Set<string>([rootId])
  let grew = true
  while (grew) {
    grew = false
    for (const member of members) {
      if (member.reportsTo && blocked.has(member.reportsTo) && !blocked.has(member.id)) {
        blocked.add(member.id)
        grew = true
      }
    }
  }
  return blocked
}

function reportOptionsFor(
  members: MemberView[],
  member: MemberView | null,
  t: TFunction,
): SelectOption[] {
  const blocked = member ? selfAndDescendants(members, member.id) : new Set<string>()
  const options: SelectOption[] = [{ value: USER_ROOT_VALUE, label: t('tree.reportsToUser') }]
  for (const item of members) {
    if (blocked.has(item.id)) continue
    options.push({ value: item.id, label: item.name })
  }
  return options
}

function ColorSwatches({
  value,
  onChange,
  label,
}: {
  value: string
  onChange: (color: string) => void
  label: string
}) {
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={label}>
      {ROSTER_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          role="radio"
          aria-checked={value === color}
          aria-label={color}
          data-color-swatch={color}
          onClick={() => onChange(color)}
          className={cn(
            'size-6 rounded-full transition-shadow outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
            value === color && 'ring-2 ring-ring ring-offset-2 ring-offset-card',
          )}
          style={{ backgroundColor: color }}
        />
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Member create/edit dialog (S33)
// ---------------------------------------------------------------------------

interface MemberDialogProps {
  member: MemberView | null
  positions: PositionView[]
  members: MemberView[]
  modelOptions: SelectOption[]
  onClose: () => void
  onSaved: (member: MemberView, created: boolean) => void
}

function MemberDialogForm({
  member,
  positions,
  members,
  modelOptions,
  onClose,
  onSaved,
}: MemberDialogProps) {
  const { t } = useTranslation('roles')
  const initialPosition =
    (member ? positions.find((item) => item.id === member.positionId) : undefined) ??
    positions.find((item) => item.key === 'frontend') ??
    positions.find((item) => item.isBuiltin) ??
    positions[0] ??
    null
  const [name, setName] = useState(member?.name ?? '')
  const [color, setColor] = useState(member?.color ?? DEFAULT_COLOR)
  const [positionId, setPositionId] = useState(member?.positionId ?? initialPosition?.id ?? '')
  const [modelId, setModelId] = useState(member?.modelId ?? modelOptions[0]?.value ?? '')
  const [reportsTo, setReportsTo] = useState(member?.reportsTo ?? USER_ROOT_VALUE)
  const [canBeSecretary, setCanBeSecretary] = useState(member?.canBeSecretary ?? true)
  const [addon, setAddon] = useState(member?.systemPromptAddon ?? '')
  const [skills, setSkills] = useState<SkillView[]>([])
  const [selectedSkills, setSelectedSkills] = useState<Set<string>>(new Set())
  const [initialSkills, setInitialSkills] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let alive = true
    void unwrap(window.marl.skills.list())
      .then((list) => {
        if (!alive) return
        setSkills(list.filter((skill) => skill.enabled === 1))
        const attached = new Set(
          list
            .filter((skill) => member && skill.attachedMemberIds.includes(member.id))
            .map((skill) => skill.id),
        )
        setSelectedSkills(attached)
        setInitialSkills(attached)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [member])

  const options = useMemo(() => {
    if (member && !modelOptions.some((item) => item.value === member.modelId)) {
      return [{ value: member.modelId, label: member.modelName }, ...modelOptions]
    }
    return modelOptions
  }, [member, modelOptions])
  const reportsOptions = useMemo(() => reportOptionsFor(members, member, t), [members, member, t])

  const handlePositionChange = (nextId: string): void => {
    setPositionId(nextId)
  }

  const syncSkills = async (memberId: string): Promise<void> => {
    const skillsBridge = window.marl?.skills
    if (!skillsBridge) return
    for (const skillId of selectedSkills) {
      if (!initialSkills.has(skillId)) await unwrap(skillsBridge.attach(memberId, skillId))
    }
    for (const skillId of initialSkills) {
      if (!selectedSkills.has(skillId)) await unwrap(skillsBridge.detach(memberId, skillId))
    }
  }

  const submit = async (): Promise<void> => {
    const bridge = window.marl?.roster
    if (!bridge || saving) return
    setError(null)
    if (name.trim() === '') {
      setError(t('dialog.nameRequired'))
      return
    }
    if (Array.from(name).length > MEMBER_NAME_MAX) {
      setError(t('dialog.invalidName'))
      return
    }
    if (!positionId) {
      setError(t('dialog.positionRequired'))
      return
    }
    if (!modelId) {
      setError(t('dialog.modelRequired'))
      return
    }
    setSaving(true)
    try {
      if (member) {
        const updated = await unwrap(
          bridge.updateMember({
            id: member.id,
            name,
            color,
            positionId,
            modelId,
            systemPromptAddon: addon,
            reportsTo: reportsTo === USER_ROOT_VALUE ? null : reportsTo,
            canBeSecretary,
          }),
        )
        await syncSkills(updated.id)
        onSaved(updated, false)
      } else {
        const created = await unwrap(
          bridge.createMember({
            name,
            color,
            positionId,
            modelId,
            systemPromptAddon: addon,
            reportsTo: reportsTo === USER_ROOT_VALUE ? null : reportsTo,
            canBeSecretary,
          }),
        )
        await syncSkills(created.id)
        onSaved(created, true)
      }
    } catch (caught) {
      setError(describeRosterError(caught, t))
    } finally {
      setSaving(false)
    }
  }

  return (
    <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto" data-member-dialog>
      <DialogHeader>
        <DialogTitle>{t(member ? 'dialog.editTitle' : 'dialog.createTitle')}</DialogTitle>
        <DialogDescription>{t('dialog.promptSectionHint')}</DialogDescription>
      </DialogHeader>

      <div className="flex flex-col gap-3.5">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-footnote font-medium text-foreground">{t('dialog.name')}</span>
            <div className="flex items-center gap-2">
              <Avatar name={name || '?'} color={color} size="md" />
              <Input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={t('dialog.namePlaceholder')}
                aria-label={t('dialog.name')}
                autoFocus
                data-member-name-input
              />
            </div>
          </label>
          <div className="flex flex-col gap-1.5">
            <span className="text-footnote font-medium text-foreground">{t('dialog.color')}</span>
            <ColorSwatches value={color} onChange={setColor} label={t('dialog.color')} />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5" data-member-position-select>
            <span className="text-footnote font-medium text-foreground">
              {t('dialog.position')}
            </span>
            <Select
              value={positionId}
              onValueChange={handlePositionChange}
              options={positions.map((item) => ({
                value: item.id,
                label: positionIdentity(item, t).label,
              }))}
              placeholder={t('dialog.positionPlaceholder')}
              aria-label={t('dialog.position')}
            />
            <p className="text-caption text-muted-foreground">{t('dialog.positionHint')}</p>
          </div>
          <div className="flex flex-col gap-1.5" data-member-model-select>
            <span className="text-footnote font-medium text-foreground">{t('dialog.model')}</span>
            <Select
              value={modelId}
              onValueChange={setModelId}
              options={options}
              placeholder={t('dialog.modelPlaceholder')}
              aria-label={t('dialog.model')}
            />
            <p className="text-caption text-muted-foreground">
              {options.length === 0 ? t('dialog.noModelsHint') : t('dialog.modelHint')}
            </p>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5" data-member-reports-select>
            <span className="text-footnote font-medium text-foreground">
              {t('dialog.reportsTo')}
            </span>
            <Select
              value={reportsTo}
              onValueChange={setReportsTo}
              options={reportsOptions}
              aria-label={t('dialog.reportsTo')}
            />
            <p className="text-caption text-muted-foreground">{t('dialog.reportsToHint')}</p>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-footnote font-medium text-foreground">
              {t('dialog.canBeSecretary')}
            </span>
            <label className="flex h-control-md items-center gap-2 rounded-sm border border-border bg-control-fill px-2.5">
              <Checkbox
                checked={canBeSecretary}
                onCheckedChange={(checked) => setCanBeSecretary(checked === true)}
                aria-label={t('dialog.canBeSecretary')}
                data-member-secretary-checkbox
              />
              <span className="text-callout">{t('dialog.canBeSecretary')}</span>
            </label>
            <p className="text-caption text-muted-foreground">{t('dialog.canBeSecretaryHint')}</p>
          </div>
        </div>

        <section className="flex flex-col gap-2 border-t border-border pt-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-footnote font-medium text-foreground">
              {t('dialog.addonLabel')}
            </span>
            <Textarea
              value={addon}
              onChange={(event) => setAddon(event.target.value)}
              placeholder={t('dialog.addonPlaceholder')}
              aria-label={t('dialog.addonLabel')}
              rows={4}
              data-addon-prompt
            />
          </label>
        </section>

        <section className="flex flex-col gap-2 border-t border-border pt-3" data-member-skills>
          <div>
            <h3 className="text-footnote font-semibold text-foreground">
              {t('dialog.skillsTitle')}
            </h3>
            <p className="text-caption text-muted-foreground">{t('dialog.skillsHint')}</p>
          </div>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {skills.map((skill) => {
              const checked = selectedSkills.has(skill.id)
              return (
                <label
                  key={skill.id}
                  className="flex items-start gap-2 rounded-lg border border-border px-2 py-1.5"
                >
                  <Checkbox
                    checked={checked}
                    onCheckedChange={(next) => {
                      setSelectedSkills((prev) => {
                        const updated = new Set(prev)
                        if (next === true) updated.add(skill.id)
                        else updated.delete(skill.id)
                        return updated
                      })
                    }}
                    aria-label={skill.name}
                    data-member-skill={skill.id}
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-callout">{skill.name}</span>
                    <span className="block truncate text-caption text-muted-foreground">
                      {skill.description}
                    </span>
                  </span>
                </label>
              )
            })}
          </div>
          <p className="text-caption text-muted-foreground">{t('dialog.skillsStaticHint')}</p>
        </section>

        {error ? (
          <p
            className="rounded-xl bg-destructive/10 px-3 py-2 text-footnote text-destructive"
            role="alert"
            data-member-dialog-error
          >
            {error}
          </p>
        ) : null}
      </div>

      <DialogFooter>
        <Button variant="glass" onClick={onClose} disabled={saving}>
          {t('common:actions.cancel')}
        </Button>
        <Button variant="prominent" loading={saving} onClick={() => void submit()} data-member-save>
          {saving ? t('actions.saving') : t('actions.save')}
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}

function MemberDialog(props: MemberDialogProps & { open: boolean }) {
  const { open, onClose } = props
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      {open ? <MemberDialogForm key={props.member?.id ?? 'new'} {...props} /> : null}
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// Custom position create/edit dialog (S32)
// ---------------------------------------------------------------------------

interface PositionDialogProps {
  position: PositionView | null
  onClose: () => void
  onSaved: (position: PositionView, created: boolean) => void
}

function PositionDialogForm({ position, onClose, onSaved }: PositionDialogProps) {
  const { t } = useTranslation('roles')
  const [nameRaw, setNameRaw] = useState(position?.nameRaw ?? '')
  const [prompt, setPrompt] = useState(position?.systemPrompt ?? '')
  const [color, setColor] = useState(position?.color ?? DEFAULT_COLOR)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const submit = async (): Promise<void> => {
    const bridge = window.marl?.roster
    if (!bridge || saving) return
    setError(null)
    setSaving(true)
    try {
      if (position) {
        const updated = await unwrap(
          bridge.updatePosition({ id: position.id, nameRaw, systemPrompt: prompt, color }),
        )
        onSaved(updated, false)
      } else {
        const created = await unwrap(
          bridge.createPosition({ nameRaw, systemPrompt: prompt, color }),
        )
        onSaved(created, true)
      }
    } catch (caught) {
      setError(describeRosterError(caught, t))
    } finally {
      setSaving(false)
    }
  }

  return (
    <DialogContent className="max-w-lg" data-position-dialog>
      <DialogHeader>
        <DialogTitle>{t(position ? 'positions.editTitle' : 'positions.createTitle')}</DialogTitle>
        <DialogDescription>{t('positions.customHint')}</DialogDescription>
      </DialogHeader>

      <div className="flex flex-col gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-footnote font-medium text-foreground">
            {t('positions.nameLabel')}
          </span>
          <Input
            value={nameRaw}
            onChange={(event) => setNameRaw(event.target.value)}
            placeholder={t('positions.namePlaceholder')}
            aria-label={t('positions.nameLabel')}
            maxLength={POSITION_NAME_MAX * 2}
            autoFocus
            data-position-name-input
          />
          <span className="text-caption text-muted-foreground">{t('positions.customHint')}</span>
        </label>

        <div className="flex flex-col gap-1.5">
          <span className="text-footnote font-medium text-foreground">
            {t('positions.colorLabel')}
          </span>
          <ColorSwatches value={color} onChange={setColor} label={t('positions.colorLabel')} />
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-footnote font-medium text-foreground">
            {t('positions.promptLabel')}
          </span>
          <Textarea
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            placeholder={t('positions.promptPlaceholder')}
            aria-label={t('positions.promptLabel')}
            rows={5}
            data-position-prompt-input
          />
        </label>

        {error ? (
          <p
            className="rounded-xl bg-destructive/10 px-3 py-2 text-footnote text-destructive"
            role="alert"
            data-position-error
          >
            {error}
          </p>
        ) : null}
      </div>

      <DialogFooter>
        <Button variant="glass" onClick={onClose} disabled={saving}>
          {t('common:actions.cancel')}
        </Button>
        <Button
          variant="prominent"
          loading={saving}
          onClick={() => void submit()}
          data-position-save
        >
          {saving ? t('actions.saving') : t('actions.save')}
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}

function PositionDialog(props: PositionDialogProps & { open: boolean }) {
  const { open, onClose } = props
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      {open ? <PositionDialogForm key={props.position?.id ?? 'new'} {...props} /> : null}
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// Org tree node (S34)
// ---------------------------------------------------------------------------

interface OrgNodeProps {
  member: MemberView
  childrenOf: Map<string, MemberView[]>
  reportOptionsOf: (member: MemberView) => SelectOption[]
  onEdit: (member: MemberView) => void
  onDelete: (member: MemberView) => void
  onMemories: (member: MemberView) => void
  onReportsChange: (member: MemberView, value: string) => void
  onMessage?: (member: MemberView) => void
}

function OrgNode({
  member,
  childrenOf,
  reportOptionsOf,
  onEdit,
  onDelete,
  onMemories,
  onReportsChange,
  onMessage,
}: OrgNodeProps) {
  const { t } = useTranslation('roles')
  const children = childrenOf.get(member.id) ?? []
  const identity = positionIdentity(member.position, t, t('member.positionMissing'))
  return (
    <li data-org-node data-member-id={member.id}>
      <div
        className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 shadow-sm"
        data-member-card
        data-member-id={member.id}
        data-member-name={member.name}
      >
        <Avatar name={member.name} color={member.color} size="md" />
        <span className="max-w-40 min-w-0 truncate text-callout font-medium">
          <bdi>{member.name}</bdi>
        </span>
        <Badge
          variant="secondary"
          className="max-w-36 min-w-0"
          title={identity.raw ?? identity.label}
          data-member-position
        >
          {identity.raw ? <bdi className="truncate">{identity.raw}</bdi> : identity.label}
        </Badge>
        <Badge variant="outline" data-member-model>
          {member.modelName}
        </Badge>
        {member.canBeSecretary ? (
          <Badge variant="outline" data-member-secretary-capable>
            <Crown size={11} strokeWidth={1.75} aria-hidden="true" />
            {t('member.secretaryCapable')}
          </Badge>
        ) : null}
        <div className="ms-auto flex items-center gap-1">
          <div className="w-40" data-member-reports-select>
            <Select
              size="sm"
              value={member.reportsTo ?? USER_ROOT_VALUE}
              options={reportOptionsOf(member)}
              onValueChange={(value) => onReportsChange(member, value)}
              aria-label={t('tree.reportsTo')}
            />
          </div>
          {onMessage ? (
            <Button
              variant="plain"
              size="icon"
              onClick={() => onMessage(member)}
              aria-label={t('actions.message')}
              title={t('actions.message')}
              data-member-message
            >
              <MessageSquare size={14} strokeWidth={1.6} aria-hidden="true" />
            </Button>
          ) : null}
          <Button
            variant="plain"
            size="icon"
            onClick={() => onMemories(member)}
            aria-label={t('actions.memories')}
            title={t('actions.memories')}
            data-member-memories
          >
            <Brain size={14} strokeWidth={1.6} aria-hidden="true" />
          </Button>
          <Button
            variant="plain"
            size="icon"
            onClick={() => onEdit(member)}
            aria-label={t('actions.edit')}
            title={t('actions.edit')}
            data-member-edit
          >
            <Pencil size={14} strokeWidth={1.6} aria-hidden="true" />
          </Button>
          <Button
            variant="plain"
            size="icon"
            onClick={() => onDelete(member)}
            aria-label={t('actions.delete')}
            title={t('actions.delete')}
            data-member-delete
          >
            <Trash2 size={14} strokeWidth={1.6} aria-hidden="true" />
          </Button>
        </div>
      </div>
      {children.length > 0 ? (
        <ul className="ms-4 mt-2 flex flex-col gap-2 border-s border-border ps-4">
          {children.map((child) => (
            <OrgNode
              key={child.id}
              member={child}
              childrenOf={childrenOf}
              reportOptionsOf={reportOptionsOf}
              onEdit={onEdit}
              onDelete={onDelete}
              onMemories={onMemories}
              onReportsChange={onReportsChange}
              onMessage={onMessage}
            />
          ))}
        </ul>
      ) : null}
    </li>
  )
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function MembersPage({
  embedded = false,
  onMessage,
}: {
  embedded?: boolean
  onMessage?: (member: MemberView) => void
} = {}) {
  const { t } = useTranslation('roles')
  const navigate = useNavigate()
  const [tab, setTab] = useState('members')
  const [positions, setPositions] = useState<PositionView[] | null>(null)
  const [members, setMembers] = useState<MemberView[] | null>(null)
  const [providers, setProviders] = useState<ProviderView[]>([])
  const [memberDialog, setMemberDialog] = useState<{ member: MemberView | null } | null>(null)
  const [deleteMember, setDeleteMember] = useState<MemberView | null>(null)
  const [positionDialog, setPositionDialog] = useState<{ position: PositionView | null } | null>(
    null,
  )
  const [deletePosition, setDeletePosition] = useState<PositionView | null>(null)
  const [memoriesMember, setMemoriesMember] = useState<MemberView | null>(null)

  const load = useCallback(async (): Promise<void> => {
    const bridge = window.marl?.roster
    if (!bridge) {
      setPositions([])
      setMembers([])
      return
    }
    try {
      const [nextPositions, nextMembers] = await Promise.all([
        unwrap(bridge.listPositions()),
        unwrap(bridge.listMembers()),
      ])
      setPositions(nextPositions)
      setMembers(nextMembers)
    } catch (error) {
      reportIpcError(error)
      setPositions((prev) => prev ?? [])
      setMembers((prev) => prev ?? [])
    }
  }, [])

  useEffect(() => {
    void load()
    const bridge = window.marl?.roster
    if (!bridge) return
    return bridge.onChanged(() => {
      void load()
    })
  }, [load])

  useEffect(() => {
    const bridge = window.marl?.providers
    if (!bridge) return
    let cancelled = false
    const refresh = async (): Promise<void> => {
      try {
        const list = await unwrap(bridge.list())
        if (!cancelled) setProviders(list)
      } catch {
        if (!cancelled) setProviders([])
      }
    }
    void refresh()
    const off = bridge.onChanged(() => {
      void refresh()
    })
    return () => {
      cancelled = true
      off()
    }
  }, [])

  const modelOptions = useMemo(() => modelOptionsOf(providers), [providers])
  const builtinPositions = useMemo(
    () => (positions ?? []).filter((item) => item.isBuiltin),
    [positions],
  )
  const customPositions = useMemo(
    () => (positions ?? []).filter((item) => !item.isBuiltin),
    [positions],
  )

  const childrenOf = useMemo(() => {
    const map = new Map<string, MemberView[]>()
    const list = members ?? []
    const ids = new Set(list.map((item) => item.id))
    for (const member of list) {
      const parent = member.reportsTo && ids.has(member.reportsTo) ? member.reportsTo : null
      if (!parent) continue
      const bucket = map.get(parent) ?? []
      bucket.push(member)
      map.set(parent, bucket)
    }
    return map
  }, [members])

  const roots = useMemo(() => {
    const list = members ?? []
    const ids = new Set(list.map((item) => item.id))
    return list.filter((member) => !member.reportsTo || !ids.has(member.reportsTo))
  }, [members])

  const reportOptionsOf = useCallback(
    (member: MemberView) => reportOptionsFor(members ?? [], member, t),
    [members, t],
  )

  const handleReportsChange = useCallback(
    async (member: MemberView, value: string): Promise<void> => {
      const bridge = window.marl?.roster
      if (!bridge) return
      try {
        await unwrap(
          bridge.updateMember({
            id: member.id,
            reportsTo: value === USER_ROOT_VALUE ? null : value,
          }),
        )
        toast({ title: t('tree.reportsToUpdated'), variant: 'success' })
      } catch (error) {
        toast({ title: describeRosterError(error, t), variant: 'error' })
      }
    },
    [t],
  )

  const confirmDeleteMember = async (): Promise<void> => {
    const bridge = window.marl?.roster
    if (!bridge || !deleteMember) return
    try {
      await unwrap(bridge.removeMember(deleteMember.id))
      setDeleteMember(null)
      toast({ title: t('member.deleted'), variant: 'success' })
    } catch (error) {
      toast({ title: describeRosterError(error, t), variant: 'error' })
      throw error
    }
  }

  const confirmDeletePosition = async (): Promise<void> => {
    const bridge = window.marl?.roster
    if (!bridge || !deletePosition) return
    try {
      await unwrap(bridge.removePosition(deletePosition.id))
      setDeletePosition(null)
      toast({ title: t('positions.removed'), variant: 'success' })
    } catch (error) {
      toast({ title: describeRosterError(error, t), variant: 'error' })
      throw error
    }
  }

  return (
    <div
      className={
        embedded
          ? 'mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 pb-10'
          : 'mx-auto flex w-full max-w-5xl flex-col gap-5 p-6 pb-16'
      }
      data-members-page
    >
      {embedded ? null : (
        <header className="flex flex-col gap-1">
          <h1 className="text-title-1 font-semibold text-foreground">{t('title')}</h1>
          <p className="text-callout text-muted-foreground">{t('subtitle')}</p>
        </header>
      )}

      {positions === null || members === null ? (
        <div className="flex flex-col gap-3" aria-hidden="true">
          <div className="h-9 w-64 animate-pulse rounded-lg bg-muted/60" />
          <div className="h-28 w-full animate-pulse rounded-2xl bg-muted/60" />
          <div className="h-28 w-full animate-pulse rounded-2xl bg-muted/60" />
        </div>
      ) : (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="members" data-tab="members">
              {t('tabs.members')}
            </TabsTrigger>
            <TabsTrigger value="positions" data-tab="positions">
              {t('tabs.positions')}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="members" className="mt-4 border-0 bg-transparent p-0">
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-headline font-semibold text-foreground">{t('tree.title')}</h2>
                <Button
                  variant="prominent"
                  size="sm"
                  onClick={() => setMemberDialog({ member: null })}
                  data-new-member
                >
                  <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
                  {t('actions.newMember')}
                </Button>
              </div>
              <div className="rounded-2xl border border-border bg-card p-4" data-org-tree>
                <p className="mb-3 text-caption text-muted-foreground">{t('tree.hint')}</p>
                <ul className="flex flex-col gap-2">
                  <li>
                    <div
                      className="flex items-center gap-2 rounded-xl border border-border/70 bg-muted/40 px-3 py-2"
                      data-org-root
                    >
                      <span className="flex size-7 items-center justify-center rounded-full bg-primary/15 text-primary">
                        <User size={14} strokeWidth={1.75} aria-hidden="true" />
                      </span>
                      <span className="text-footnote font-medium text-foreground">
                        {t('tree.userRoot')}
                      </span>
                      <span className="text-caption text-muted-foreground">
                        {t('tree.userRootNote')}
                      </span>
                    </div>
                    {roots.length > 0 ? (
                      <ul className="ms-4 mt-2 flex flex-col gap-2 border-s border-border ps-4">
                        {roots.map((member) => (
                          <OrgNode
                            key={member.id}
                            member={member}
                            childrenOf={childrenOf}
                            reportOptionsOf={reportOptionsOf}
                            onEdit={(target) => setMemberDialog({ member: target })}
                            onDelete={(target) => setDeleteMember(target)}
                            onMemories={(target) => setMemoriesMember(target)}
                            onReportsChange={(target, value) =>
                              void handleReportsChange(target, value)
                            }
                            onMessage={onMessage}
                          />
                        ))}
                      </ul>
                    ) : null}
                  </li>
                </ul>
                {members.length === 0 ? (
                  <EmptyState
                    icon={Users}
                    title={t('tree.empty')}
                    action={
                      <Button
                        variant="prominent"
                        size="sm"
                        onClick={() => setMemberDialog({ member: null })}
                      >
                        <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
                        {t('actions.newMember')}
                      </Button>
                    }
                  />
                ) : null}
              </div>
            </div>
          </TabsContent>

          <TabsContent value="positions" className="mt-4 border-0 bg-transparent p-0">
            <div className="flex flex-col gap-6">
              <section className="flex flex-col gap-3">
                <header className="flex flex-col gap-1">
                  <h2 className="text-headline font-semibold text-foreground">
                    {t('positions.builtinTitle')}
                  </h2>
                  <p className="text-caption text-muted-foreground">{t('positions.builtinHint')}</p>
                </header>
                <ul className="grid gap-2 sm:grid-cols-2">
                  {builtinPositions.map((position) => {
                    const Icon = positionIcon(position.icon)
                    const label = positionIdentity(position, t).label
                    const desc = presetDescription(position, t)
                    return (
                      <li
                        key={position.id}
                        className="rounded-xl border border-border bg-card p-3"
                        data-position-card
                        data-position-id={position.id}
                        data-position-builtin
                        data-position-name={label}
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="flex size-7 shrink-0 items-center justify-center rounded-lg"
                            style={{
                              backgroundColor: `${position.color}22`,
                              color: position.color,
                            }}
                          >
                            <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
                          </span>
                          <span className="min-w-0 flex-1 truncate text-footnote font-medium text-foreground">
                            {label}
                          </span>
                          <Badge variant="outline">{t('positions.builtinBadge')}</Badge>
                        </div>
                        <p className="mt-1 text-caption text-muted-foreground">{desc}</p>
                      </li>
                    )
                  })}
                </ul>
              </section>

              <section className="flex flex-col gap-3" data-custom-positions>
                <header className="flex items-start justify-between gap-3">
                  <div className="flex flex-col gap-1">
                    <h2 className="text-headline font-semibold text-foreground">
                      {t('positions.customTitle')}
                    </h2>
                    <p className="text-caption text-muted-foreground">
                      {t('positions.customHint')}
                    </p>
                  </div>
                  <Button
                    variant="prominent"
                    size="sm"
                    onClick={() => setPositionDialog({ position: null })}
                    data-new-position
                  >
                    <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
                    {t('actions.newPosition')}
                  </Button>
                </header>
                {customPositions.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-border">
                    <EmptyState
                      icon={Briefcase}
                      title={t('positions.customTitle')}
                      description={t('positions.customEmpty')}
                    />
                  </div>
                ) : (
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {customPositions.map((position) => {
                      const raw = position.nameRaw ?? ''
                      const Icon = positionIcon(position.icon)
                      return (
                        <li
                          key={position.id}
                          className="rounded-xl border border-border bg-card p-3"
                          data-position-card
                          data-position-id={position.id}
                          data-position-custom
                          data-position-name={raw}
                        >
                          <div className="flex items-center gap-2">
                            <span
                              className="flex size-7 shrink-0 items-center justify-center rounded-lg"
                              style={{
                                backgroundColor: `${position.color}22`,
                                color: position.color,
                              }}
                            >
                              <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <bdi
                                className="block truncate text-footnote font-medium text-foreground"
                                title={raw}
                                data-position-custom-name
                              >
                                {raw}
                              </bdi>
                            </span>
                            <Button
                              variant="plain"
                              size="icon"
                              aria-label={t('actions.edit')}
                              title={t('actions.edit')}
                              onClick={() => setPositionDialog({ position })}
                              data-position-edit
                            >
                              <Pencil size={14} strokeWidth={1.6} aria-hidden="true" />
                            </Button>
                            <Button
                              variant="plain"
                              size="icon"
                              aria-label={t('actions.delete')}
                              title={t('actions.delete')}
                              onClick={() => setDeletePosition(position)}
                              data-position-delete
                            >
                              <Trash2 size={14} strokeWidth={1.6} aria-hidden="true" />
                            </Button>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </section>
            </div>
          </TabsContent>
        </Tabs>
      )}

      {memoriesMember ? (
        <MemberMemoriesDialog
          member={memoriesMember}
          onClose={() => setMemoriesMember(null)}
          onJumpToSource={(roomId, messageId, roomType) => {
            setMemoriesMember(null)
            const base = roomType === 'direct' ? '/chat' : '/team'
            navigate(
              `${base}?room=${encodeURIComponent(roomId)}&message=${encodeURIComponent(messageId)}`,
            )
          }}
        />
      ) : null}

      <MemberDialog
        open={memberDialog !== null}
        member={memberDialog?.member ?? null}
        positions={positions ?? []}
        members={members ?? []}
        modelOptions={modelOptions}
        onClose={() => setMemberDialog(null)}
        onSaved={(_member, created) => {
          setMemberDialog(null)
          toast({
            title: t(created ? 'dialog.created' : 'dialog.updated'),
            variant: 'success',
          })
          void load()
        }}
      />

      <PositionDialog
        open={positionDialog !== null}
        position={positionDialog?.position ?? null}
        onClose={() => setPositionDialog(null)}
        onSaved={() => {
          setPositionDialog(null)
          toast({ title: t('positions.saved'), variant: 'success' })
          void load()
        }}
      />

      <ConfirmDialog
        open={deleteMember !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteMember(null)
        }}
        title={t('member.deleteTitle', { name: deleteMember?.name ?? '' })}
        description={t('member.deleteDescription')}
        confirmLabel={t('member.deleteConfirm')}
        variant="destructive"
        onConfirm={confirmDeleteMember}
      />

      <ConfirmDialog
        open={deletePosition !== null}
        onOpenChange={(open) => {
          if (!open) setDeletePosition(null)
        }}
        title={t('positions.deleteTitle', { name: deletePosition?.nameRaw ?? '' })}
        description={t('positions.deleteDescription')}
        confirmLabel={t('positions.deleteConfirm')}
        variant="destructive"
        onConfirm={confirmDeletePosition}
      />
    </div>
  )
}
