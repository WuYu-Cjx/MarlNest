import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  AtSign,
  Brain,
  CirclePause,
  CirclePlay,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  MessageSquareQuote,
  Monitor,
  Paperclip,
  Play,
  SendHorizontal,
  Settings2,
  TriangleAlert,
  X,
} from 'lucide-react'
import {
  formatClock,
  formatFileSize,
  type AttachmentReject,
  type AttachmentView,
} from '@shared/attachments'
import { THINKING_EFFORTS, type ThinkingEffort } from '@shared/chat'
import { Button, Popover, PopoverContent, PopoverTrigger, Textarea } from '@/components/ui'
import type { ComposerRunState } from '@/lib/chatState'
import { cn } from '@/lib/utils'

/**
 * Shared message composer (S24/S26/S28): input + tri-state send button +
 * attachment queue + quote bar; reused by direct chat, group chat, the
 * dashboard quick-send box and the floating mini chat.
 */
export interface ComposerQuote {
  speaker: string
  excerpt: string
}

export interface ComposerProps {
  value: string
  onValueChange: (value: string) => void
  /** Called on Enter / send button while idle. */
  onSend: () => void
  onPause: () => void
  onResume: () => void
  onCancel: () => void
  runState?: ComposerRunState
  /** Disable input + send (e.g. no model bound, history loading). */
  disabled?: boolean
  /** A send request is in flight (button spinner). */
  sending?: boolean
  quote?: ComposerQuote | null
  onClearQuote?: () => void
  inputRef?: RefObject<HTMLTextAreaElement | null>
  autoFocus?: boolean
  /** Rendered inside the composer card below the input row (ContextMeter). */
  footer?: ReactNode
  /** Draft attachment queue (S28). */
  attachments?: AttachmentView[]
  attachmentRejects?: AttachmentReject[]
  attachmentBusy?: boolean
  /** Whether the bound model can view images (shows the unsupported badge when false). */
  modelSupportsImages?: boolean
  onAttach?: () => void
  onRemoveAttachment?: (id: string) => void
  onDropFiles?: (files: File[]) => void
  onPasteFiles?: (files: File[]) => void
  /** Team rooms (S37): enables the @ button to open the member mention picker. */
  onMention?: () => void
  mentionActive?: boolean
  /** Thinking strength: 0 = automatic, 1–3 = low / medium / high. */
  thinkingEffort?: ThinkingEffort
  onThinkingEffortChange?: (effort: ThinkingEffort) => void
  /** Per-conversation task folder ('' = whole computer); shown next to deep-think. */
  workspaceDir?: string
  onPickWorkspace?: () => void
  onClearWorkspace?: () => void
  workspaceBusy?: boolean
  /** Conversation-settings shortcut rendered next to deep-thinking. */
  onOpenSettings?: () => void
  /** Overrides the idle placeholder (team rooms explain @ mentions). */
  placeholder?: string
  className?: string
}

const MAX_INPUT_HEIGHT = 220

/** Last path segment of the task folder; full path stays in the tooltip. */
function workspaceLabel(dir: string): string {
  const trimmed = dir.replace(/[\\/]+$/, '')
  const parts = trimmed.split(/[\\/]/)
  return parts[parts.length - 1] || trimmed
}

function AttachmentChip({
  attachment,
  unsupported,
  onRemove,
}: {
  attachment: AttachmentView
  unsupported: boolean
  onRemove?: () => void
}) {
  const { t } = useTranslation('chat')
  const isImage = attachment.kind === 'image'
  const isVideo = attachment.kind === 'video'
  const previewUrl = attachment.thumbUrl ?? (isImage ? attachment.url : null)
  const meta = isVideo
    ? `${formatClock(attachment.durationMs)} · ${formatFileSize(attachment.sizeBytes)}`
    : formatFileSize(attachment.sizeBytes)

  return (
    <li
      className="relative flex max-w-56 items-center gap-2 rounded-xl border border-border bg-muted/40 py-1.5 ps-1.5 pe-7"
      data-attachment-chip
      data-attachment-id={attachment.id}
      data-attachment-kind={attachment.kind}
      data-attachment-name={attachment.fileName}
    >
      <span className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-muted-foreground">
        {previewUrl ? (
          <img
            src={previewUrl}
            alt={attachment.fileName}
            className="size-full object-cover"
            draggable={false}
          />
        ) : isVideo ? (
          <Film size={18} strokeWidth={1.5} aria-hidden="true" />
        ) : isImage ? (
          <ImageIcon size={18} strokeWidth={1.5} aria-hidden="true" />
        ) : (
          <FileText size={18} strokeWidth={1.5} aria-hidden="true" />
        )}
        {isVideo ? (
          <span className="absolute inset-0 flex items-center justify-center bg-black/25 text-white">
            <Play size={14} strokeWidth={2} fill="currentColor" aria-hidden="true" />
          </span>
        ) : null}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-footnote font-medium text-foreground">
          <bdi>{attachment.fileName}</bdi>
        </span>
        <span className="flex items-center gap-1 text-caption text-muted-foreground">
          <span className="tabular-nums">{meta}</span>
          {unsupported ? (
            <span
              className="shrink-0 rounded-full bg-warning/15 px-1.5 py-0.5 text-caption leading-none font-medium text-warning"
              data-attachment-unsupported
            >
              {t('attachments.unsupportedBadge')}
            </span>
          ) : null}
        </span>
      </span>
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          aria-label={t('attachments.remove')}
          title={t('attachments.remove')}
          data-attachment-remove
          className="absolute end-1 top-1 inline-flex size-5 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <X size={12} strokeWidth={2} aria-hidden="true" />
        </button>
      ) : null}
    </li>
  )
}

export function Composer({
  value,
  onValueChange,
  onSend,
  onPause,
  onResume,
  onCancel,
  runState = 'idle',
  disabled = false,
  sending = false,
  quote = null,
  onClearQuote,
  inputRef,
  autoFocus = false,
  footer,
  attachments = [],
  attachmentRejects = [],
  attachmentBusy = false,
  modelSupportsImages = true,
  onAttach,
  onRemoveAttachment,
  onDropFiles,
  onPasteFiles,
  onMention,
  mentionActive = false,
  thinkingEffort = 0,
  onThinkingEffortChange,
  workspaceDir = '',
  onPickWorkspace,
  onClearWorkspace,
  workspaceBusy = false,
  onOpenSettings,
  placeholder: placeholderOverride,
  className,
}: ComposerProps) {
  const { t } = useTranslation('chat')
  const innerRef = useRef<HTMLTextAreaElement | null>(null)
  const [dragOver, setDragOver] = useState(false)

  const assignRef = useCallback(
    (node: HTMLTextAreaElement | null) => {
      innerRef.current = node
      if (inputRef) inputRef.current = node
    },
    [inputRef],
  )

  useLayoutEffect(() => {
    const element = innerRef.current
    if (!element) return
    element.style.height = 'auto'
    element.style.height = `${Math.min(element.scrollHeight, MAX_INPUT_HEIGHT)}px`
  }, [value])

  const hasAttachments = attachments.length > 0
  const canSend =
    runState === 'idle' &&
    !disabled &&
    !sending &&
    !attachmentBusy &&
    (value.trim().length > 0 || hasAttachments)

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key !== 'Enter') return
    if (event.nativeEvent.isComposing) return
    if (event.shiftKey) return
    event.preventDefault()
    if (canSend) onSend()
  }

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>): void => {
    if (!onPasteFiles) return
    const files = Array.from(event.clipboardData?.files ?? [])
    if (files.length === 0) return
    const text = event.clipboardData?.getData('text/plain') ?? ''
    if (text.trim().length > 0) return
    event.preventDefault()
    onPasteFiles(files)
  }

  const handleDragOver = (event: DragEvent<HTMLDivElement>): void => {
    if (!onDropFiles) return
    if (!Array.from(event.dataTransfer?.types ?? []).includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    if (!dragOver) setDragOver(true)
  }

  const handleDragLeave = (event: DragEvent<HTMLDivElement>): void => {
    if (!onDropFiles) return
    const next = event.relatedTarget as Node | null
    if (next && event.currentTarget.contains(next)) return
    setDragOver(false)
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>): void => {
    if (!onDropFiles) return
    event.preventDefault()
    setDragOver(false)
    const files = Array.from(event.dataTransfer?.files ?? [])
    if (files.length > 0) onDropFiles(files)
  }

  const placeholder =
    runState === 'running'
      ? t('composer.placeholderRunning')
      : runState === 'paused'
        ? t('composer.placeholderPaused')
        : (placeholderOverride ?? t('composer.placeholder'))

  return (
    <div
      className={cn(
        'rounded-2xl border border-border bg-card p-2 text-card-foreground shadow-sm transition-colors focus-within:border-ring',
        dragOver && 'border-primary ring-2 ring-primary/40',
        className,
      )}
      data-composer
      data-run-state={runState}
      data-composer-dragover={dragOver ? 'true' : undefined}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {hasAttachments || attachmentRejects.length > 0 ? (
        <div className="mb-1.5 flex flex-col gap-1" data-attachment-queue>
          {hasAttachments ? (
            <ul className="flex flex-wrap gap-1.5" aria-label={t('attachments.queueLabel')}>
              {attachments.map((attachment) => (
                <AttachmentChip
                  key={attachment.id}
                  attachment={attachment}
                  unsupported={!modelSupportsImages && attachment.kind === 'image'}
                  onRemove={
                    onRemoveAttachment ? () => onRemoveAttachment(attachment.id) : undefined
                  }
                />
              ))}
            </ul>
          ) : null}
          {!modelSupportsImages && attachments.some((attachment) => attachment.kind === 'image') ? (
            <p
              className="flex items-start gap-1 text-footnote text-warning"
              data-attachment-vision-hint
              role="status"
            >
              <TriangleAlert
                size={13}
                strokeWidth={1.75}
                className="mt-0.5 shrink-0"
                aria-hidden="true"
              />
              <span>{t('attachments.visionUnsupportedHint')}</span>
            </p>
          ) : null}
          {attachmentRejects.length > 0 ? (
            <ul className="flex flex-col gap-0.5" data-attachment-rejects role="alert">
              {attachmentRejects.map((reject, index) => (
                <li
                  key={`${reject.fileName}-${reject.code}-${index}`}
                  className="flex items-start gap-1 text-footnote text-destructive"
                  data-attachment-reject={reject.code}
                >
                  <TriangleAlert
                    size={13}
                    strokeWidth={1.75}
                    className="mt-0.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    {t(`attachments.reject.${reject.code}`, {
                      name: reject.fileName,
                      mb: reject.limitMb ?? '',
                      limit: reject.limit ?? '',
                    })}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {quote ? (
        <div
          className="mb-1.5 flex items-center gap-2 rounded-xl bg-muted/70 px-2.5 py-1.5 text-footnote text-muted-foreground"
          data-composer-quote
        >
          <MessageSquareQuote size={14} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
          <span className="shrink-0 font-medium text-foreground">
            {t('composer.quotePrefix')} {quote.speaker || t('composer.quoteYou')}
          </span>
          <span className="min-w-0 flex-1 truncate">{quote.excerpt}</span>
          {onClearQuote ? (
            <button
              type="button"
              onClick={onClearQuote}
              aria-label={t('composer.quoteRemove')}
              title={t('composer.quoteRemove')}
              className="shrink-0 rounded-full p-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <X size={14} strokeWidth={1.75} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="flex items-end gap-1.5">
        <div className="flex shrink-0 items-center gap-0.5 pb-0.5">
          {onThinkingEffortChange ? (
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant={thinkingEffort > 0 ? 'prominent' : 'plain'}
                  size="icon"
                  aria-label={t('composer.thinkingTitle')}
                  title={t('composer.thinkingTitle')}
                  data-composer-deep-think
                  data-thinking-effort={thinkingEffort}
                  data-active={thinkingEffort > 0 ? 'true' : undefined}
                >
                  <Brain size={16} strokeWidth={1.5} aria-hidden="true" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                side="top"
                align="start"
                sideOffset={10}
                className="w-[300px] p-4"
                data-thinking-popover
              >
                <div className="flex flex-col gap-3">
                  <header className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-headline font-semibold">{t('composer.thinkingTitle')}</h3>
                      <p className="mt-0.5 text-caption text-muted-foreground">
                        {t('composer.thinkingHint')}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-primary/12 px-2 py-0.5 text-caption font-medium text-primary tabular-nums">
                      {t(`composer.thinkingLevels.${thinkingEffort}`)}
                    </span>
                  </header>
                  <label className="flex flex-col gap-2">
                    <span className="text-footnote font-medium text-foreground">
                      {t('composer.thinkingStrength')}
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={3}
                      step={1}
                      value={thinkingEffort}
                      onChange={(event) =>
                        onThinkingEffortChange(
                          Math.min(3, Math.max(0, Number(event.target.value))) as ThinkingEffort,
                        )
                      }
                      className="thinking-slider"
                      aria-label={t('composer.thinkingStrength')}
                      aria-valuetext={t(`composer.thinkingLevels.${thinkingEffort}`)}
                      data-thinking-effort-slider
                    />
                    <span className="grid grid-cols-4 gap-1 text-caption text-muted-foreground">
                      {THINKING_EFFORTS.map((level) => (
                        <span
                          key={level}
                          className={cn(
                            'text-center tabular-nums',
                            level === thinkingEffort && 'font-medium text-foreground',
                          )}
                        >
                          {t(`composer.thinkingLevels.${level}`)}
                        </span>
                      ))}
                    </span>
                  </label>
                </div>
              </PopoverContent>
            </Popover>
          ) : null}
          {onPickWorkspace ? (
            <span
              className="flex min-w-0 items-center"
              data-composer-workspace
              data-workspace-dir={workspaceDir}
            >
              <Button
                variant="plain"
                size="sm"
                disabled={disabled || workspaceBusy}
                onClick={onPickWorkspace}
                aria-label={
                  workspaceDir
                    ? t('composer.workspaceTitle', { path: workspaceDir })
                    : t('composer.workspaceDefaultTitle')
                }
                title={
                  workspaceDir
                    ? t('composer.workspaceTitle', { path: workspaceDir })
                    : t('composer.workspaceDefaultTitle')
                }
                data-composer-workspace-pick
                className="h-control-sm max-w-36 min-w-0 gap-1 px-1.5 text-footnote text-muted-foreground hover:text-foreground"
              >
                {workspaceDir ? (
                  <FolderOpen size={15} strokeWidth={1.6} className="shrink-0" aria-hidden="true" />
                ) : (
                  <Monitor size={15} strokeWidth={1.6} className="shrink-0" aria-hidden="true" />
                )}
                <span className="min-w-0 truncate" data-workspace-label>
                  <bdi>
                    {workspaceDir ? workspaceLabel(workspaceDir) : t('composer.workspaceDefault')}
                  </bdi>
                </span>
              </Button>
              {workspaceDir && onClearWorkspace ? (
                <button
                  type="button"
                  onClick={onClearWorkspace}
                  disabled={disabled || workspaceBusy}
                  aria-label={t('composer.workspaceClear')}
                  title={t('composer.workspaceClear')}
                  data-composer-workspace-clear
                  className="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-40"
                >
                  <X size={12} strokeWidth={2} aria-hidden="true" />
                </button>
              ) : null}
            </span>
          ) : null}
          {onOpenSettings ? (
            <Button
              variant="plain"
              size="icon"
              onClick={onOpenSettings}
              data-composer-settings
              aria-label={t('settings.open')}
              title={t('settings.open')}
            >
              <Settings2 size={16} strokeWidth={1.5} aria-hidden="true" />
            </Button>
          ) : null}
          <Button
            variant="plain"
            size="icon"
            disabled={disabled || !onAttach}
            onClick={onAttach}
            loading={attachmentBusy}
            data-composer-attach
            aria-label={t('composer.attach')}
            title={t('composer.attach')}
          >
            {attachmentBusy ? null : <Paperclip size={16} strokeWidth={1.5} aria-hidden="true" />}
          </Button>
          <Button
            variant="plain"
            size="icon"
            disabled={disabled || !onMention}
            onClick={onMention}
            data-composer-mention
            data-mention-active={mentionActive ? 'true' : undefined}
            aria-label={t('composer.mention')}
            title={t('composer.mention')}
          >
            <AtSign size={16} strokeWidth={1.5} aria-hidden="true" />
          </Button>
        </div>

        <Textarea
          ref={assignRef}
          value={value}
          onChange={(event) => onValueChange(event.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          placeholder={placeholder}
          rows={1}
          disabled={disabled}
          data-composer-input
          autoFocus={autoFocus}
          aria-label={placeholder}
          className="min-h-0 flex-1 resize-none border-transparent bg-transparent px-1.5 py-2 leading-relaxed shadow-none focus-visible:border-transparent focus-visible:ring-0 disabled:opacity-60"
        />

        <div className="flex shrink-0 items-center gap-1 pb-0.5">
          {runState === 'paused' ? (
            <Button variant="plain" size="sm" onClick={onCancel} data-composer-cancel>
              {t('composer.cancel')}
            </Button>
          ) : null}
          {runState === 'running' ? (
            <Button
              variant="prominent"
              size="icon"
              onClick={onPause}
              data-composer-pause
              aria-label={t('composer.pause')}
              title={t('composer.pause')}
            >
              <CirclePause size={18} strokeWidth={1.75} aria-hidden="true" />
            </Button>
          ) : runState === 'paused' ? (
            <Button
              variant="prominent"
              size="icon"
              onClick={onResume}
              data-composer-resume
              aria-label={t('composer.resume')}
              title={t('composer.resume')}
            >
              <CirclePlay size={18} strokeWidth={1.75} aria-hidden="true" />
            </Button>
          ) : (
            <Button
              variant="prominent"
              size="icon"
              disabled={!canSend}
              loading={sending}
              onClick={onSend}
              data-composer-send
              aria-label={t('composer.send')}
              title={t('composer.send')}
            >
              {sending ? null : <SendHorizontal size={18} strokeWidth={1.75} aria-hidden="true" />}
            </Button>
          )}
        </div>
      </div>

      {footer}
    </div>
  )
}
