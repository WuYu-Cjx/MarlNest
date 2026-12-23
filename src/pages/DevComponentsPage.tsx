import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Ban, Copy, Inbox, Pencil, Plus, Trash2 } from 'lucide-react'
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
  DialogTrigger,
  Dropdown,
  DropdownContent,
  DropdownItem,
  DropdownLabel,
  DropdownSeparator,
  DropdownTrigger,
  EmptyState,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  Skeleton,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui'
import { toast } from '@/stores/toast'
import { cn } from '@/lib/utils'

const AVATAR_NAMES = ['小林', '张三', 'Alice', 'Bob', 'Omar', '佐藤', 'Jean', 'Priya']

const TYPE_SAMPLES = [
  { key: 'largeTitle', className: 'text-large-title', weight: 'font-semibold' },
  { key: 'title1', className: 'text-title-1', weight: 'font-semibold' },
  { key: 'title2', className: 'text-title-2', weight: 'font-semibold' },
  { key: 'title3', className: 'text-title-3', weight: 'font-semibold' },
  { key: 'headline', className: 'text-headline', weight: 'font-semibold' },
  { key: 'body', className: 'text-body', weight: 'font-normal' },
  { key: 'callout', className: 'text-callout', weight: 'font-normal' },
  { key: 'subheadline', className: 'text-subheadline', weight: 'font-normal' },
  { key: 'footnote', className: 'text-footnote', weight: 'font-normal' },
  { key: 'caption', className: 'text-caption', weight: 'font-normal' },
] as const

function DemoSection({
  title,
  children,
  className,
}: {
  title: string
  children: ReactNode
  className?: string
}) {
  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <h2 className="mb-4 text-headline font-semibold">{title}</h2>
      <div className={cn('flex flex-wrap items-start gap-4', className)}>{children}</div>
    </section>
  )
}

const LABEL_CLASS = 'text-callout text-muted-foreground'

export default function DevComponentsPage() {
  const { t } = useTranslation('dev')
  const [switchOn, setSwitchOn] = useState(true)
  const [checkboxChecked, setCheckboxChecked] = useState(true)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)

  const roleOptions = [
    { value: 'frontend', label: t('select.frontend') },
    { value: 'backend', label: t('select.backend') },
    { value: 'designer', label: t('select.designer') },
    { value: 'disabled', label: t('select.disabledOption'), disabled: true },
  ]

  const leadName = AVATAR_NAMES[0] ?? 'A'

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-6">
      <p className="text-callout text-muted-foreground">{t('subtitle')}</p>

      <div className="grid gap-4">
        <DemoSection title={t('typography.section')} className="block">
          <div className="grid gap-3">
            {TYPE_SAMPLES.map((sample) => (
              <div
                key={sample.key}
                className="grid grid-cols-[8rem_1fr] items-baseline gap-4 border-b border-border pb-3 last:border-b-0 last:pb-0"
              >
                <span className="text-footnote text-muted-foreground">
                  {t(`typography.${sample.key}`)}
                </span>
                <p className={cn(sample.className, sample.weight)}>{t('typography.sample')}</p>
              </div>
            ))}
          </div>
        </DemoSection>

        <DemoSection title={t('button.section')}>
          <Button variant="prominent">{t('button.prominent')}</Button>
          <Button variant="glass">{t('button.glass')}</Button>
          <Button variant="plain">{t('button.plain')}</Button>
          <Button variant="destructive">{t('button.destructive')}</Button>
          <Button loading>{t('button.loading')}</Button>
          <Button disabled>{t('button.disabled')}</Button>
          <Button size="icon" aria-label={t('button.icon')}>
            <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
          </Button>
          <Button size="sm">{t('button.small')}</Button>
          <Button size="md">{t('button.medium')}</Button>
          <Button size="lg">{t('button.large')}</Button>
        </DemoSection>

        <DemoSection title={t('input.section')} className="items-end">
          <div className="grid w-64 gap-1.5">
            <label htmlFor="demo-input" className={LABEL_CLASS}>
              {t('input.label')}
            </label>
            <Input id="demo-input" placeholder={t('input.placeholder')} />
          </div>
          <div className="w-64">
            <Input
              placeholder={t('input.disabledPlaceholder')}
              disabled
              aria-label={t('input.disabledPlaceholder')}
            />
          </div>
          <div className="grid w-64 gap-1.5">
            <label htmlFor="demo-input-invalid" className={LABEL_CLASS}>
              {t('input.invalidLabel')}
            </label>
            <Input
              id="demo-input-invalid"
              invalid
              defaultValue={t('input.invalidPlaceholder')}
              aria-describedby="demo-input-hint"
            />
            <p id="demo-input-hint" className="text-footnote text-destructive">
              {t('input.hint')}
            </p>
          </div>
        </DemoSection>

        <DemoSection title={t('textarea.section')}>
          <div className="grid w-96 gap-1.5">
            <label htmlFor="demo-textarea" className={LABEL_CLASS}>
              {t('textarea.label')}
            </label>
            <Textarea id="demo-textarea" placeholder={t('textarea.placeholder')} />
          </div>
          <div className="grid w-64 gap-1.5">
            <Textarea
              placeholder={t('textarea.disabledPlaceholder')}
              disabled
              aria-label={t('textarea.disabledPlaceholder')}
            />
          </div>
        </DemoSection>

        <DemoSection title={t('select.section')} className="items-end">
          <div className="grid w-64 gap-1.5">
            <label htmlFor="demo-select" className={LABEL_CLASS}>
              {t('select.label')}
            </label>
            <Select
              id="demo-select"
              aria-label={t('select.label')}
              placeholder={t('select.placeholder')}
              options={roleOptions}
              defaultValue="frontend"
            />
          </div>
          <div className="w-64">
            <Select
              aria-label={t('select.disabled')}
              placeholder={t('select.disabled')}
              options={roleOptions}
              disabled
            />
          </div>
        </DemoSection>

        <DemoSection title={t('switch.section')}>
          <label className="flex items-center gap-2 text-body">
            <Switch
              checked={switchOn}
              onCheckedChange={setSwitchOn}
              aria-label={t('switch.label')}
            />
            <span>{t('switch.label')}</span>
          </label>
          <label className="flex items-center gap-2 text-body text-muted-foreground">
            <Switch disabled aria-label={t('switch.disabled')} />
            <span>{t('switch.disabled')}</span>
          </label>
        </DemoSection>

        <DemoSection title={t('checkbox.section')}>
          <Checkbox
            checked={checkboxChecked}
            onCheckedChange={(value) => setCheckboxChecked(value === true)}
            label={t('checkbox.label')}
          />
          <Checkbox defaultChecked label={t('checkbox.checked')} />
          <Checkbox disabled label={t('checkbox.disabled')} />
          <Checkbox
            checked="indeterminate"
            onCheckedChange={() => undefined}
            label={t('checkbox.indeterminate')}
          />
        </DemoSection>

        <DemoSection title={t('dialog.section')}>
          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
            <DialogTrigger asChild>
              <Button variant="glass">{t('dialog.open')}</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{t('dialog.title')}</DialogTitle>
                <DialogDescription>{t('dialog.description')}</DialogDescription>
              </DialogHeader>
              <div className="grid gap-1.5">
                <label htmlFor="dialog-name" className={LABEL_CLASS}>
                  {t('dialog.nameLabel')}
                </label>
                <Input id="dialog-name" placeholder={t('dialog.namePlaceholder')} />
              </div>
              <DialogFooter>
                <Button variant="glass" onClick={() => setDialogOpen(false)}>
                  {t('dialog.cancel')}
                </Button>
                <Button variant="prominent" onClick={() => setDialogOpen(false)}>
                  {t('dialog.confirm')}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </DemoSection>

        <DemoSection title={t('confirm.section')}>
          <Button variant="destructive" onClick={() => setConfirmOpen(true)}>
            {t('confirm.open')}
          </Button>
          <ConfirmDialog
            open={confirmOpen}
            onOpenChange={setConfirmOpen}
            variant="destructive"
            title={t('confirm.title')}
            description={t('confirm.description')}
            cancelLabel={t('confirm.cancel')}
            confirmLabel={t('confirm.confirm')}
            onConfirm={async () => {
              await new Promise((resolve) => setTimeout(resolve, 600))
              setConfirmOpen(false)
            }}
          />
        </DemoSection>

        <DemoSection title={t('toast.section')}>
          <Button
            variant="glass"
            onClick={() => toast({ title: t('toast.default'), description: t('toast.body') })}
          >
            {t('toast.default')}
          </Button>
          <Button
            variant="glass"
            onClick={() =>
              toast({ title: t('toast.success'), description: t('toast.body'), variant: 'success' })
            }
          >
            {t('toast.success')}
          </Button>
          <Button
            variant="glass"
            onClick={() =>
              toast({ title: t('toast.error'), description: t('toast.body'), variant: 'error' })
            }
          >
            {t('toast.error')}
          </Button>
          <Button
            variant="glass"
            onClick={() =>
              toast({ title: t('toast.warning'), description: t('toast.body'), variant: 'warning' })
            }
          >
            {t('toast.warning')}
          </Button>
        </DemoSection>

        <DemoSection title={t('tooltip.section')}>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="glass">{t('tooltip.trigger')}</Button>
            </TooltipTrigger>
            <TooltipContent>{t('tooltip.content')}</TooltipContent>
          </Tooltip>
        </DemoSection>

        <DemoSection title={t('popover.section')}>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="glass">{t('popover.trigger')}</Button>
            </PopoverTrigger>
            <PopoverContent>
              <h3 className="text-headline font-semibold">{t('popover.title')}</h3>
              <p className="mt-1.5 text-callout leading-relaxed text-muted-foreground">
                {t('popover.body')}
              </p>
            </PopoverContent>
          </Popover>
        </DemoSection>

        <DemoSection title={t('dropdown.section')}>
          <Dropdown>
            <DropdownTrigger asChild>
              <Button variant="glass">{t('dropdown.trigger')}</Button>
            </DropdownTrigger>
            <DropdownContent>
              <DropdownLabel>{t('dropdown.label')}</DropdownLabel>
              <DropdownItem
                icon={<Pencil size={16} strokeWidth={1.5} />}
                shortcut="Ctrl+E"
                onSelect={() => undefined}
              >
                {t('dropdown.edit')}
              </DropdownItem>
              <DropdownItem icon={<Copy size={16} strokeWidth={1.5} />}>
                {t('dropdown.duplicate')}
              </DropdownItem>
              <DropdownItem icon={<Ban size={16} strokeWidth={1.5} />} disabled>
                {t('dropdown.disabled')}
              </DropdownItem>
              <DropdownSeparator />
              <DropdownItem icon={<Trash2 size={16} strokeWidth={1.5} />} destructive>
                {t('dropdown.delete')}
              </DropdownItem>
            </DropdownContent>
          </Dropdown>
        </DemoSection>

        <DemoSection title={t('tabs.section')} className="block">
          <Tabs defaultValue="overview" className="w-full max-w-md">
            <TabsList>
              <TabsTrigger value="overview">{t('tabs.overview')}</TabsTrigger>
              <TabsTrigger value="members">{t('tabs.members')}</TabsTrigger>
              <TabsTrigger value="usage">{t('tabs.usage')}</TabsTrigger>
            </TabsList>
            <TabsContent value="overview">{t('tabs.overviewContent')}</TabsContent>
            <TabsContent value="members">{t('tabs.membersContent')}</TabsContent>
            <TabsContent value="usage">{t('tabs.usageContent')}</TabsContent>
          </Tabs>
        </DemoSection>

        <DemoSection title={t('badge.section')}>
          <Badge>{t('badge.default')}</Badge>
          <Badge variant="secondary">{t('badge.secondary')}</Badge>
          <Badge variant="outline">{t('badge.outline')}</Badge>
          <Badge variant="success">{t('badge.success')}</Badge>
          <Badge variant="warning">{t('badge.warning')}</Badge>
          <Badge variant="destructive">{t('badge.destructive')}</Badge>
        </DemoSection>

        <DemoSection title={t('avatar.section')}>
          <div className="flex flex-wrap items-center gap-3">
            {AVATAR_NAMES.map((name) => (
              <Avatar key={name} name={name} />
            ))}
          </div>
          <div className="flex items-center gap-3">
            <Avatar name={leadName} size="sm" />
            <Avatar name={leadName} size="md" />
            <Avatar name={leadName} size="lg" />
          </div>
          <p className="w-full text-footnote text-muted-foreground">{t('avatar.note')}</p>
        </DemoSection>

        <DemoSection title={t('empty.section')} className="block">
          <EmptyState
            icon={Inbox}
            title={t('empty.title')}
            description={t('empty.description')}
            action={
              <Button variant="prominent">
                <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
                {t('empty.action')}
              </Button>
            }
          />
        </DemoSection>

        <DemoSection title={t('skeleton.section')}>
          <div className="w-full max-w-sm space-y-3">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-4/5" />
          </div>
          <div className="flex w-full max-w-sm items-center gap-3">
            <Skeleton className="size-10 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3 w-1/2" />
              <Skeleton className="h-3 w-3/4" />
            </div>
          </div>
        </DemoSection>
      </div>
    </div>
  )
}
