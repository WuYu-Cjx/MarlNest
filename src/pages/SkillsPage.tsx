import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { FileCode, FileText, Puzzle, Trash2, Upload } from 'lucide-react'
import type { MemberView } from '@shared/roster'
import type { SkillImportInput, SkillView } from '@shared/skills'
import {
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
  Select,
  Switch,
} from '@/components/ui'
import { unwrap } from '@/lib/ipc'
import { toast } from '@/stores/toast'

function SkillCard({ skill, onOpen }: { skill: SkillView; onOpen: () => void }) {
  const { t } = useTranslation('skills')
  return (
    <article
      className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4"
      data-skill-card={skill.id}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="truncate text-headline font-semibold text-foreground">{skill.name}</h2>
          <p className="mt-1 line-clamp-2 text-callout text-muted-foreground">
            {skill.description}
          </p>
        </div>
        <Puzzle
          size={18}
          strokeWidth={1.5}
          className="shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Badge variant={skill.source === 'builtin' ? 'default' : 'warning'}>
          {skill.source === 'builtin' ? t('builtin') : t('imported')}
        </Badge>
        {skill.source === 'imported' && skill.trust === 'unverified' ? (
          <Badge variant="destructive" data-skill-unreviewed>
            {t('unreviewed')}
          </Badge>
        ) : null}
        <Badge variant={skill.enabled === 1 ? 'success' : 'secondary'}>
          {skill.enabled === 1 ? t('enabled') : t('disabled')}
        </Badge>
      </div>
      <div className="flex items-center justify-between gap-2 text-caption text-muted-foreground">
        <span>{t('attachedCount', { count: skill.attachedMemberIds.length })}</span>
        <span>{t('files', { count: skill.file_count })}</span>
      </div>
      <Button variant="glass" size="sm" onClick={onOpen} data-skill-open>
        {t('openDetail')}
      </Button>
    </article>
  )
}

/** S56–S58: registry, import gate and detail management. */
export default function SkillsPage() {
  const { t } = useTranslation('skills')
  const bridge = window.marl?.skills
  const [skills, setSkills] = useState<SkillView[]>([])
  const [members, setMembers] = useState<MemberView[]>([])
  const [detailId, setDetailId] = useState<string | null>(null)
  const [riskOpen, setRiskOpen] = useState(false)
  const [sourcePath, setSourcePath] = useState('')
  const [acknowledged, setAcknowledged] = useState(false)
  const [conflict, setConflict] = useState<'rename' | 'overwrite'>('rename')
  const [importing, setImporting] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)

  const showError = useCallback(
    (cause: unknown) => {
      toast({
        title: t('errors.importFailed', { message: cause instanceof Error ? cause.message : '' }),
        variant: 'error',
      })
    },
    [t],
  )

  const load = useCallback(async (): Promise<void> => {
    if (!bridge) return
    try {
      const [nextSkills, nextMembers] = await Promise.all([
        unwrap(bridge.list()),
        unwrap(window.marl.roster.listMembers()),
      ])
      setSkills(nextSkills)
      setMembers(nextMembers)
    } catch (cause) {
      showError(cause)
    }
  }, [bridge, showError])

  useEffect(() => {
    void load()
    return bridge?.onChanged(() => void load())
  }, [bridge, load])

  const detail = useMemo(
    () => skills.find((skill) => skill.id === detailId) ?? null,
    [skills, detailId],
  )

  const beginImport = async (): Promise<void> => {
    if (!bridge) return
    try {
      const picked = await unwrap(bridge.pick())
      if (!picked) return
      setSourcePath(picked)
      setAcknowledged(false)
      setConflict('rename')
      setRiskOpen(true)
    } catch (cause) {
      showError(cause)
    }
  }

  const confirmImport = async (input: SkillImportInput): Promise<void> => {
    if (!bridge) return
    setImporting(true)
    try {
      const imported = await unwrap(bridge.import(input))
      setRiskOpen(false)
      setDetailId(imported.id)
      toast({ title: t('importDone'), variant: 'success' })
      await load()
    } catch (cause) {
      showError(cause)
    } finally {
      setImporting(false)
    }
  }

  const toggleMember = async (memberId: string, attached: boolean): Promise<void> => {
    if (!bridge || !detail) return
    try {
      if (attached) await unwrap(bridge.detach(memberId, detail.id))
      else await unwrap(bridge.attach(memberId, detail.id))
      await load()
    } catch (cause) {
      showError(cause)
    }
  }

  const toggleEnabled = async (enabled: boolean): Promise<void> => {
    if (!bridge || !detail) return
    try {
      const updated = await unwrap(bridge.setEnabled(detail.id, enabled))
      setSkills((list) => list.map((item) => (item.id === updated.id ? updated : item)))
    } catch (cause) {
      showError(cause)
    }
  }

  const riskPoints = t('risk.points', { returnObjects: true }) as string[]

  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto p-6" data-skills-page>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-title font-semibold text-foreground">{t('title')}</h1>
          <p className="mt-1 text-body text-muted-foreground">{t('subtitle')}</p>
          <p className="mt-1 text-caption text-muted-foreground">{t('importHint')}</p>
        </div>
        <Button variant="prominent" onClick={() => void beginImport()} data-skill-import>
          <Upload size={15} strokeWidth={1.5} aria-hidden="true" />
          {t('import')}
        </Button>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-skill-grid>
        {skills.map((skill) => (
          <SkillCard key={skill.id} skill={skill} onOpen={() => setDetailId(skill.id)} />
        ))}
      </div>

      <Dialog open={riskOpen} onOpenChange={setRiskOpen}>
        <DialogContent data-skill-risk-dialog>
          <DialogHeader>
            <DialogTitle>{t('risk.title')}</DialogTitle>
            <DialogDescription>{t('risk.intro')}</DialogDescription>
          </DialogHeader>
          <ol className="flex list-decimal flex-col gap-2 ps-5 text-callout leading-relaxed text-foreground">
            {riskPoints.map((point, index) => (
              <li key={index}>{point}</li>
            ))}
          </ol>
          <label className="flex items-center gap-2 rounded-lg border border-border px-3 py-2">
            <Checkbox
              checked={acknowledged}
              onCheckedChange={(checked) => setAcknowledged(checked === true)}
              aria-label={t('risk.checkbox')}
              data-skill-risk-checkbox
            />
            <span className="text-callout">{t('risk.checkbox')}</span>
          </label>
          <div className="flex flex-col gap-1.5">
            <span className="text-caption text-muted-foreground">{t('conflict.body')}</span>
            <Select
              value={conflict}
              onValueChange={(value) => setConflict(value as 'rename' | 'overwrite')}
              options={[
                { value: 'rename', label: t('conflict.rename') },
                { value: 'overwrite', label: t('conflict.overwrite') },
              ]}
              aria-label={t('conflict.title')}
            />
          </div>
          <DialogFooter>
            <Button variant="glass" onClick={() => setRiskOpen(false)}>
              {t('risk.cancel')}
            </Button>
            <Button
              variant="prominent"
              disabled={!acknowledged || importing || !sourcePath}
              loading={importing}
              onClick={() => void confirmImport({ sourcePath, conflict })}
              data-skill-risk-continue
            >
              {t('risk.continue')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {detail ? (
        <Dialog
          open={Boolean(detail)}
          onOpenChange={(open) => (!open ? setDetailId(null) : undefined)}
        >
          <DialogContent className="max-h-[88vh] max-w-3xl overflow-y-auto" data-skill-detail>
            <DialogHeader>
              <DialogTitle>{detail.name}</DialogTitle>
              <DialogDescription>{detail.description}</DialogDescription>
            </DialogHeader>
            <section className="flex flex-col gap-2">
              <h3 className="text-footnote font-semibold">{t('detail.body')}</h3>
              <div className="max-w-none rounded-xl border border-border bg-muted/30 p-3 text-callout">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{detail.body}</ReactMarkdown>
              </div>
            </section>
            <section className="flex flex-col gap-2">
              <h3 className="text-footnote font-semibold">{t('detail.files')}</h3>
              <ul className="flex flex-col gap-1" data-skill-files>
                {detail.files.map((file) => (
                  <li
                    key={file.path}
                    className="flex items-center justify-between gap-2 rounded-lg bg-muted/50 px-2 py-1 text-caption"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      {file.kind === 'script' ? (
                        <FileCode size={13} strokeWidth={1.5} aria-hidden="true" />
                      ) : (
                        <FileText size={13} strokeWidth={1.5} aria-hidden="true" />
                      )}
                      <span className="truncate">{file.path}</span>
                    </span>
                    <span className="shrink-0 text-muted-foreground">
                      {file.kind === 'script' ? t('detail.scriptsNotRun') : `${file.sizeBytes} B`}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
            <section className="flex flex-col gap-2">
              <h3 className="text-footnote font-semibold">{t('detail.members')}</h3>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {members.map((member) => {
                  const attached = detail.attachedMemberIds.includes(member.id)
                  return (
                    <label
                      key={member.id}
                      className="flex items-center gap-2 rounded-lg border border-border px-2 py-1.5"
                    >
                      <Checkbox
                        checked={attached}
                        onCheckedChange={(checked) =>
                          void toggleMember(member.id, checked === true)
                        }
                        aria-label={member.name}
                        data-skill-member={member.id}
                      />
                      <span className="truncate text-callout">{member.name}</span>
                    </label>
                  )
                })}
              </div>
            </section>
            <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
              <label className="flex items-center gap-2">
                <Switch
                  checked={detail.enabled === 1}
                  onCheckedChange={(checked) => void toggleEnabled(checked)}
                  aria-label={t('detail.enable')}
                  data-skill-enabled
                />
                <span className="text-callout">
                  {detail.enabled === 1 ? t('detail.disable') : t('detail.enable')}
                </span>
              </label>
              {detail.source === 'imported' ? (
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => setDeleteOpen(true)}
                  data-skill-delete
                >
                  <Trash2 size={14} strokeWidth={1.5} aria-hidden="true" />
                  {t('detail.delete')}
                </Button>
              ) : null}
            </div>
          </DialogContent>
        </Dialog>
      ) : null}

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={t('detail.deleteConfirmTitle')}
        description={t('detail.deleteConfirmBody')}
        confirmLabel={t('detail.confirm')}
        variant="destructive"
        onConfirm={async () => {
          if (!bridge || !detail) return
          await unwrap(bridge.remove(detail.id))
          setDeleteOpen(false)
          setDetailId(null)
          await load()
        }}
      />
    </div>
  )
}
