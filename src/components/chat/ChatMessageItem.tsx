import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  Brain,
  Check,
  ChevronDown,
  Copy,
  FileText,
  FolderOpen,
  Loader2,
  MessageSquareQuote,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import { REPLY_EXCERPT_MAX, type ChatMessageView } from '@shared/chat'
import type { MessageStatus } from '@shared/types'
import { formatCompactTokens, formatCost, formatDurationMs } from '@shared/usage'
import { Avatar, Badge, type BadgeVariant } from '@/components/ui'
import { MessageMarkdown } from './MessageMarkdown'
import { MessageAttachments } from './AttachmentCards'
import { copyText } from '@/lib/clipboard'
import { unwrap } from '@/lib/ipc'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast'

function artifactBaseName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean)
  return parts[parts.length - 1] ?? path
}

/** Team-room speaker identity (S36): member avatar/name, position and model badges. */
export interface ChatMessageIdentity {
  name: string
  color?: string
  /** Localized preset name (when the position is built in). */
  positionLabel?: string
  /** Verbatim custom position name, rendered with <bdi>. */
  positionRaw?: string | null
  /** Secondary badge, e.g. the bound model name. */
  modelLabel?: string
  isSecretary?: boolean
  secretaryLabel?: string
}

export interface ChatMessageItemProps {
  message: ChatMessageView
  highlighted: boolean
  currency: string
  fxRate: number
  locale: string
  /** Present for team-room assistant messages (S36). */
  identity?: ChatMessageIdentity
  onJumpTo: (messageId: string) => void
  onQuote: (message: ChatMessageView) => void
  onDelete: (message: ChatMessageView) => void
  onContextMenu: (event: ReactMouseEvent, message: ChatMessageView) => void
}

function statusDisplay(
  message: ChatMessageView,
): { label: string; variant: BadgeVariant; busy: boolean } | null {
  const status: MessageStatus = message.status
  switch (status) {
    case 'streaming':
      return message.content
        ? { label: 'output', variant: 'default', busy: true }
        : { label: 'thinking', variant: 'secondary', busy: true }
    case 'done':
      return { label: 'done', variant: 'success', busy: false }
    case 'paused':
      return { label: 'paused', variant: 'warning', busy: false }
    case 'paused_limit':
      return { label: 'paused_limit', variant: 'warning', busy: false }
    case 'cancelled':
      return { label: 'cancelled', variant: 'secondary', busy: false }
    case 'timeout':
      return { label: 'timeout', variant: 'destructive', busy: false }
    case 'error':
      return { label: 'error', variant: 'destructive', busy: false }
    default:
      return null
  }
}

function QuoteBlock({
  message,
  assistantSpeaker,
  onJumpTo,
}: {
  message: ChatMessageView
  assistantSpeaker?: string
  onJumpTo: (id: string) => void
}) {
  const { t } = useTranslation('chat')
  const reply = message.reply
  if (!reply) return null
  const exists = message.replyExists
  const speaker =
    reply.role === 'user' ? t('message.you') : assistantSpeaker || reply.speaker || 'AI'
  const excerpt = reply.excerpt || reply.content.slice(0, REPLY_EXCERPT_MAX)
  return (
    <button
      type="button"
      disabled={!exists}
      onClick={(event) => {
        event.stopPropagation()
        if (exists) onJumpTo(reply.messageId)
      }}
      title={exists ? t('message.quoteBlock.jump') : undefined}
      data-quote-block
      data-quote-exists={exists ? 'true' : 'false'}
      className={cn(
        'mb-2 flex w-full flex-col gap-1 rounded-xl border-s-2 border-primary/60 bg-muted/50 px-2.5 py-1.5 text-start',
        exists
          ? 'cursor-pointer transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring'
          : 'cursor-default',
      )}
    >
      <span className="flex items-center gap-1.5 text-caption text-muted-foreground">
        <Avatar name={speaker} size="sm" />
        <span className="font-medium text-foreground/85">{speaker}</span>
        {exists ? null : (
          <span className="ms-auto rounded-full bg-destructive/12 px-1.5 py-0.5 text-destructive">
            {t('message.quoteBlock.deleted')}
          </span>
        )}
      </span>
      <span
        className={cn(
          'line-clamp-2 text-footnote',
          exists ? 'text-muted-foreground' : 'text-muted-foreground/70 line-through',
        )}
      >
        {excerpt}
      </span>
    </button>
  )
}

function ActionButton({
  label,
  onClick,
  children,
  destructive = false,
}: {
  label: string
  onClick: () => void
  children: ReactNode
  destructive?: boolean
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={(event) => {
        event.stopPropagation()
        onClick()
      }}
      className={cn(
        'inline-flex size-7 items-center justify-center rounded-full text-muted-foreground transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        destructive
          ? 'hover:bg-destructive/14 hover:text-destructive'
          : 'hover:bg-accent hover:text-foreground',
      )}
    >
      {children}
    </button>
  )
}

export const ChatMessageItem = memo(function ChatMessageItem({
  message,
  highlighted,
  currency,
  fxRate,
  locale,
  identity,
  onJumpTo,
  onQuote,
  onDelete,
  onContextMenu,
}: ChatMessageItemProps) {
  const { t } = useTranslation('chat')
  const [copied, setCopied] = useState(false)
  const copiedTimer = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current)
    },
    [],
  )

  const handleCopy = useCallback((): void => {
    const text = message.content || message.thinking
    if (!text) return
    void copyText(text).then((ok) => {
      if (!ok) return
      setCopied(true)
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current)
      copiedTimer.current = window.setTimeout(() => setCopied(false), 1500)
    })
  }, [message.content, message.thinking])

  const openArtifact = useCallback(
    (path: string): void => {
      const bridge = window.marl?.conversation
      if (!bridge) return
      void unwrap(bridge.openPath(path)).catch(() => {
        toast({ title: t('artifacts.openFailed'), variant: 'error' })
      })
    },
    [t],
  )

  const isUser = message.role === 'user'
  const status = isUser ? null : statusDisplay(message)
  const streaming = message.status === 'streaming'
  const modelName = message.modelName ?? t('message.status.thinking')
  const speakerName = identity?.name ?? modelName

  const stats: string[] = []
  if (message.ttftMs > 0) {
    stats.push(t('message.stats.ttft', { value: formatDurationMs(message.ttftMs) }))
  }
  if (message.latencyMs > 0) {
    stats.push(t('message.stats.latency', { value: formatDurationMs(message.latencyMs) }))
  }
  if (message.tokensIn > 0) {
    stats.push(t('message.stats.tokensIn', { value: formatCompactTokens(message.tokensIn) }))
  }
  if (message.tokensOut > 0) {
    stats.push(t('message.stats.tokensOut', { value: formatCompactTokens(message.tokensOut) }))
  }
  if (message.costUsd > 0) {
    stats.push(formatCost(message.costUsd, { currency, fxRate, locale }))
  }

  const toolbar = (
    <div className="pointer-events-none absolute -top-3 end-3 z-10 flex items-center gap-0.5 rounded-full px-1 py-0.5 opacity-0 glass-popover transition-opacity group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100">
      <ActionButton label={copied ? t('message.copied') : t('message.copy')} onClick={handleCopy}>
        {copied ? (
          <Check size={14} strokeWidth={2} aria-hidden="true" />
        ) : (
          <Copy size={14} strokeWidth={1.5} aria-hidden="true" />
        )}
      </ActionButton>
      <ActionButton label={t('message.quote')} onClick={() => onQuote(message)}>
        <MessageSquareQuote size={14} strokeWidth={1.5} aria-hidden="true" />
      </ActionButton>
      <ActionButton label={t('message.delete')} destructive onClick={() => onDelete(message)}>
        <Trash2 size={14} strokeWidth={1.5} aria-hidden="true" />
      </ActionButton>
    </div>
  )

  const rootProps = {
    id: `chat-message-${message.id}`,
    'data-chat-message': '',
    'data-message-id': message.id,
    'data-message-role': message.role,
    'data-message-status': message.status,
    'data-message-member': message.memberId ?? undefined,
    'data-message-highlighted': highlighted ? 'true' : undefined,
    onContextMenu: (event: ReactMouseEvent) => {
      event.preventDefault()
      onContextMenu(event, message)
    },
  }

  if (isUser) {
    return (
      <div {...rootProps} className="group relative mx-auto w-full max-w-3xl py-1">
        {toolbar}
        <div className="flex justify-end">
          <div
            className={cn(
              'max-w-[85%] rounded-2xl rounded-br-md bg-primary/15 px-4 py-2.5 text-body break-words whitespace-pre-wrap text-foreground transition-shadow',
              highlighted && 'ring-2 ring-primary/80',
            )}
          >
            <QuoteBlock message={message} assistantSpeaker={speakerName} onJumpTo={onJumpTo} />
            {message.attachments.length > 0 ? (
              <MessageAttachments
                attachments={message.attachments}
                className={message.content ? 'mb-2 justify-end' : 'justify-end'}
              />
            ) : null}
            {message.content}
          </div>
        </div>
      </div>
    )
  }

  const errorCode = message.errorCode ?? 'unknown'
  const showError = message.status === 'error' || message.status === 'timeout'

  return (
    <div {...rootProps} className="group relative mx-auto w-full max-w-3xl py-1">
      {toolbar}
      <article
        className={cn(
          'rounded-2xl border border-border bg-card px-4 py-3 text-card-foreground shadow-sm transition-shadow',
          highlighted && 'ring-2 ring-primary/80',
        )}
      >
        <header className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1">
          <Avatar name={speakerName} size="sm" color={identity?.color} />
          <span className="min-w-0 max-w-40 truncate text-footnote font-medium">
            <bdi>{speakerName}</bdi>
          </span>
          {identity?.positionRaw ? (
            <Badge
              variant="secondary"
              className="min-w-0 max-w-36"
              title={identity.positionRaw}
              data-member-position
            >
              <bdi className="truncate">{identity.positionRaw}</bdi>
            </Badge>
          ) : identity?.positionLabel ? (
            <Badge variant="secondary" data-member-position>
              {identity.positionLabel}
            </Badge>
          ) : null}
          {identity?.isSecretary && identity.secretaryLabel ? (
            <Badge variant="warning" data-member-secretary>
              {identity.secretaryLabel}
            </Badge>
          ) : null}
          {identity?.modelLabel ? (
            <Badge variant="outline" data-member-model>
              {identity.modelLabel}
            </Badge>
          ) : null}
          {message.isOneAnswer ? (
            <Badge variant="success" data-one-answer>
              {t('message.oneAnswer')}
            </Badge>
          ) : null}
          {message.isProactive ? (
            <Badge variant="outline" data-proactive-message>
              {t('message.proactive')}
            </Badge>
          ) : null}
          {status ? (
            <Badge variant={status.variant} data-message-badge>
              {status.busy ? (
                <Loader2 size={11} strokeWidth={2} className="animate-spin" aria-hidden="true" />
              ) : null}
              {t(`message.status.${status.label}`)}
            </Badge>
          ) : null}
        </header>

        <QuoteBlock message={message} assistantSpeaker={speakerName} onJumpTo={onJumpTo} />

        {message.attachments.length > 0 ? (
          <MessageAttachments attachments={message.attachments} className="mb-2" />
        ) : null}

        {message.thinking ? (
          <details className="group/thinking mb-2 rounded-xl border border-border/70 bg-muted/40 px-3 py-2">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 text-footnote text-muted-foreground select-none [&::-webkit-details-marker]:hidden">
              <Brain size={14} strokeWidth={1.5} aria-hidden="true" />
              <span>{t('message.thinking')}</span>
              <ChevronDown
                size={14}
                strokeWidth={1.5}
                className="ms-auto transition-transform group-open/thinking:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="mt-2 border-s-2 border-border ps-3 text-footnote leading-relaxed whitespace-pre-wrap text-muted-foreground">
              {message.thinking}
            </div>
          </details>
        ) : null}

        {message.content ? (
          <div className="flex items-end gap-1">
            <MessageMarkdown content={message.content} className="min-w-0 flex-1" />
            {streaming ? (
              <span
                className="mb-1 inline-block h-3.5 w-1.5 shrink-0 animate-pulse rounded-sm bg-foreground"
                aria-hidden="true"
                data-stream-caret
              />
            ) : null}
          </div>
        ) : streaming ? (
          <div className="flex items-center gap-1 py-1.5" aria-label={t('message.status.thinking')}>
            <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.2s]" />
            <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.1s]" />
            <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground" />
          </div>
        ) : (
          <p className="text-footnote text-muted-foreground italic">
            {message.status === 'cancelled' ? t('message.status.cancelled') : '—'}
          </p>
        )}

        {message.artifacts.length > 0 ? (
          <div className="mt-2 flex flex-col gap-1.5" data-message-artifacts>
            <span className="text-caption text-muted-foreground">{t('artifacts.title')}</span>
            <div className="flex flex-wrap gap-1.5">
              {message.artifacts.map((artifact) => (
                <button
                  key={`${artifact.kind}:${artifact.path}`}
                  type="button"
                  onClick={() => openArtifact(artifact.path)}
                  title={artifact.path}
                  data-artifact-path={artifact.path}
                  data-artifact-kind={artifact.kind}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-2 py-1 text-start text-footnote transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {artifact.kind === 'directory' ? (
                    <FolderOpen size={14} strokeWidth={1.6} className="shrink-0 text-primary" aria-hidden="true" />
                  ) : (
                    <FileText size={14} strokeWidth={1.6} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                  )}
                  <bdi className="min-w-0 truncate">{artifactBaseName(artifact.path)}</bdi>
                  <span className="shrink-0 text-caption font-medium text-primary">
                    {artifact.kind === 'directory' ? t('artifacts.openFolder') : t('artifacts.openFile')}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {showError ? (
          <p
            className="mt-2 flex items-start gap-1.5 rounded-xl bg-destructive/10 px-3 py-2 text-footnote text-destructive"
            data-message-error
          >
            <TriangleAlert
              size={14}
              strokeWidth={1.75}
              className="mt-0.5 shrink-0"
              aria-hidden="true"
            />
            <span>
              {t(`message.error.${errorCode}`, { defaultValue: t('message.error.unknown') })}
            </span>
          </p>
        ) : null}

        {stats.length > 0 ? (
          <footer
            className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted-foreground tabular-nums"
            data-message-stats
          >
            {stats.map((item) => (
              <span key={item}>{item}</span>
            ))}
          </footer>
        ) : null}
      </article>
    </div>
  )
})
