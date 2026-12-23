import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowUp, ExternalLink, Paperclip, Pause, Play, Quote, X } from 'lucide-react'
import type { AttachmentView } from '@shared/attachments'
import type {
  ChatDeltaEvent,
  ChatMessageEvent,
  ChatMessageView,
  ContextUsage,
  DirectRoomView,
  RunStateEvent,
  RunStateView,
} from '@shared/chat'
import type { LimitState } from '@shared/dashboard'
import type { TeamContextUsage, TeamRoomView } from '@shared/team'
import { formatCompactTokens } from '@shared/usage'
import { ContextMeter } from '@/components/chat/ContextMeter'
import { Button, Input, Select, Textarea } from '@/components/ui'
import { useSetting } from '@/hooks/useSetting'
import { composerRunState } from '@/lib/chatState'
import { IpcCallError, unwrap } from '@/lib/ipc'
import { cn } from '@/lib/utils'

function upsertMessage(list: ChatMessageView[], message: ChatMessageView): ChatMessageView[] {
  const index = list.findIndex((item) => item.id === message.id)
  if (index < 0) return [...list, message].slice(-120)
  const next = list.slice()
  next[index] = message
  return next
}

function applyDelta(list: ChatMessageView[], event: ChatDeltaEvent): ChatMessageView[] {
  const index = list.findIndex((item) => item.id === event.messageId)
  if (index < 0) return list
  const next = list.slice()
  const current = next[index]
  next[index] = {
    ...current,
    content: current.content + event.delta,
    status: 'streaming',
  }
  return next
}

interface LimitPrompt {
  kind: 'confirm' | 'block'
}

/** S54: the mini renderer. Uses only the narrow floating preload bridge. */
export default function FloatingMiniPage() {
  const { t } = useTranslation('floating')
  const bridge = window.marlFloating
  const { value: roomKey, set: setRoomKey } = useSetting('floatingChatRoomId')
  const { value: targetId, set: setTargetId } = useSetting('floatingChatTargetId')
  const { value: showUsage } = useSetting('floatingShowUsage')
  const { value: showCurrentRoom } = useSetting('floatingShowCurrentRoom')
  const { value: showChat } = useSetting('floatingShowChat')

  const [directRooms, setDirectRooms] = useState<DirectRoomView[]>([])
  const [teamRooms, setTeamRooms] = useState<TeamRoomView[]>([])
  const [messages, setMessages] = useState<ChatMessageView[]>([])
  const [drafts, setDrafts] = useState<AttachmentView[]>([])
  const [input, setInput] = useState('')
  const [quote, setQuote] = useState<ChatMessageView | null>(null)
  const [run, setRun] = useState<RunStateView | null>(null)
  const [directContext, setDirectContext] = useState<ContextUsage | null>(null)
  const [teamContext, setTeamContext] = useState<TeamContextUsage | null>(null)
  const [limit, setLimit] = useState<LimitState | null>(null)
  const [newLimit, setNewLimit] = useState('')
  const [limitPrompt, setLimitPrompt] = useState<LimitPrompt | null>(null)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const retryRef = useRef<(() => void) | null>(null)
  const roomRef = useRef<string | null>(null)
  const roomsRef = useRef({ directRooms, teamRooms })
  roomsRef.current = { directRooms, teamRooms }

  const kind = roomKey?.startsWith('team:')
    ? 'team'
    : roomKey?.startsWith('direct:')
      ? 'direct'
      : null
  const roomId = kind && roomKey ? roomKey.slice(kind === 'team' ? 5 : 7) : null
  const activeTeam = useMemo(
    () => teamRooms.find((room) => room.id === roomId) ?? null,
    [teamRooms, roomId],
  )
  const activeDirect = useMemo(
    () => directRooms.find((room) => room.id === roomId) ?? null,
    [directRooms, roomId],
  )
  const roomName = activeTeam?.name ?? activeDirect?.name ?? t('mini.selectRoom')
  const roomPreview = activeTeam?.lastPreview ?? activeDirect?.lastPreview ?? ''
  const runState = composerRunState(run?.status)

  const loadRooms = useCallback(async (): Promise<void> => {
    if (!bridge) return
    try {
      const [direct, teams] = await Promise.all([
        unwrap(bridge.rooms.listDirect()),
        unwrap(bridge.team.listRooms()),
      ])
      setDirectRooms(direct)
      setTeamRooms(teams)
    } catch {
      // The mini window stays usable; the next rooms broadcast will retry.
    }
  }, [bridge])

  const refreshDrafts = useCallback(async (): Promise<void> => {
    if (!bridge || !roomId) {
      setDrafts([])
      return
    }
    try {
      setDrafts(await unwrap(bridge.attachments.listDrafts(roomId)))
    } catch {
      setDrafts([])
    }
  }, [bridge, roomId])

  useEffect(() => {
    void loadRooms()
    return bridge?.rooms.onChanged(() => void loadRooms())
  }, [bridge, loadRooms])

  useEffect(() => {
    void refreshDrafts()
    return bridge?.attachments.onChanged((event) => {
      if (event.roomId === roomRef.current) void refreshDrafts()
    })
  }, [bridge, refreshDrafts])

  useEffect(() => {
    roomRef.current = roomId
    setMessages([])
    setQuote(null)
    setLimitPrompt(null)
    setError('')
    setRun(null)
    setDirectContext(null)
    setTeamContext(null)
    if (!bridge || !roomId || !kind) return
    void Promise.all([
      unwrap(bridge.chat.listMessages(roomId))
        .then((list) => setMessages(list.slice(-120)))
        .catch(() => undefined),
      unwrap(bridge.chat.getContext(roomId))
        .then((usage) => {
          if (kind === 'direct') setDirectContext(usage)
          else
            setTeamContext({
              roomId,
              roomType: 'team',
              members: [],
              totals: usage.totals,
              updatedAt: usage.updatedAt,
            })
        })
        .catch(() => undefined),
    ])
    const current =
      kind === 'team'
        ? roomsRef.current.teamRooms.find((room) => room.id === roomId)?.run
        : roomsRef.current.directRooms.find((room) => room.id === roomId)?.run
    setRun(current ?? null)
  }, [bridge, roomId, kind])

  useEffect(() => {
    if (!bridge) return
    const offDelta = bridge.chat.onDelta((event: ChatDeltaEvent) => {
      if (event.roomId === roomRef.current) setMessages((list) => applyDelta(list, event))
    })
    const offMessage = bridge.chat.onMessage((event: ChatMessageEvent) => {
      if (event.roomId === roomRef.current)
        setMessages((list) => upsertMessage(list, event.message))
    })
    const offRun = bridge.chat.onRunState((event: RunStateEvent) => {
      if (event.roomId === roomRef.current) setRun(event.run)
    })
    const offContext = bridge.chat.onContext((usage) => {
      if (usage.roomId !== roomRef.current) return
      if (usage.roomType === 'direct') setDirectContext(usage)
    })
    const offLimit = bridge.dashboard.onLimitChanged(setLimit)
    return () => {
      offDelta()
      offMessage()
      offRun()
      offContext()
      offLimit()
    }
  }, [bridge])

  useEffect(() => {
    if (!bridge) return
    let alive = true
    void unwrap(bridge.dashboard.getLimitState())
      .then((state) => {
        if (alive) {
          setLimit(state)
          setNewLimit(String(Math.max(10000, state.limitValue * 2)))
        }
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [bridge])

  const roomOptions = useMemo(
    () => [
      { value: '', label: t('mini.selectRoom') },
      ...directRooms.map((room) => ({ value: `direct:${room.id}`, label: room.name })),
      ...teamRooms.map((room) => ({ value: `team:${room.id}`, label: room.name })),
    ],
    [directRooms, teamRooms, t],
  )

  const targetOptions = useMemo(
    () => [
      { value: '', label: t('mini.selectTarget') },
      ...(activeTeam?.members.map((member) => ({ value: member.id, label: member.name })) ?? []),
    ],
    [activeTeam, t],
  )

  const lastMessage = useMemo(
    () => [...messages].reverse().find((message) => message.role !== 'system') ?? null,
    [messages],
  )

  const send = async (): Promise<void> => {
    if (!bridge || !roomId || !kind || sending) return
    const content = input.trim()
    const attachmentIds = drafts.map((item) => item.id)
    if (!content && attachmentIds.length === 0) return
    setSending(true)
    setError('')
    retryRef.current = () => void send()
    try {
      const replyTo = quote?.id ?? null
      if (kind === 'team') {
        const result = await unwrap(
          bridge.team.send({
            roomId,
            content,
            replyTo,
            attachmentIds,
            mentions: targetId ? [targetId] : [],
          }),
        )
        setMessages((list) => upsertMessage(list, result.userMessage))
      } else {
        const result = await unwrap(bridge.chat.send({ roomId, content, replyTo, attachmentIds }))
        setMessages((list) =>
          upsertMessage(upsertMessage(list, result.userMessage), result.assistantMessage),
        )
      }
      setInput('')
      setQuote(null)
      setDrafts([])
      setLimitPrompt(null)
      retryRef.current = null
    } catch (cause) {
      if (
        cause instanceof IpcCallError &&
        (cause.code === 'LIMIT_CONFIRM' || cause.code === 'LIMIT_BLOCK')
      ) {
        setLimitPrompt({ kind: cause.code === 'LIMIT_BLOCK' ? 'block' : 'confirm' })
      } else {
        setError(cause instanceof Error ? cause.message : String(cause))
      }
    } finally {
      setSending(false)
    }
  }

  const confirmLimit = async (): Promise<void> => {
    if (!bridge || !roomId) return
    try {
      await unwrap(bridge.dashboard.confirm({ roomId, estimatedTokens: 0, maxTokens: 0 }))
      setLimitPrompt(null)
      const retry = retryRef.current
      retryRef.current = null
      retry?.()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  const raiseLimit = async (): Promise<void> => {
    if (!bridge || !roomId) return
    const value = Number(newLimit)
    if (!Number.isFinite(value) || value <= 0) return
    try {
      await unwrap(bridge.dashboard.raise(value))
      setLimitPrompt(null)
      const retry = retryRef.current
      retryRef.current = null
      retry?.()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  const toggleRun = async (): Promise<void> => {
    if (!bridge || !roomId || !kind) return
    try {
      const bridgeForRoom = kind === 'direct' ? bridge.chat : bridge.team
      const result = (
        runState === 'running'
          ? await unwrap(bridgeForRoom.pause(roomId))
          : await unwrap(bridgeForRoom.resume(roomId))
      ) as RunStateView | null
      if (result) setRun(result)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  const pickAttachment = async (): Promise<void> => {
    if (!bridge || !roomId) return
    try {
      await unwrap(bridge.attachments.pick(roomId, { multiple: true }))
      await refreshDrafts()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  const removeDraft = async (id: string): Promise<void> => {
    if (!bridge) return
    try {
      await unwrap(bridge.attachments.discard(id))
      setDrafts((list) => list.filter((item) => item.id !== id))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  if (!bridge) {
    return <div className="p-4 text-footnote text-destructive">Floating bridge unavailable</div>
  }

  const limitStatus = limit?.status ?? 'off'
  const limitColor =
    limitStatus === 'block'
      ? 'text-destructive'
      : limitStatus === 'warn'
        ? 'text-warning'
        : 'text-muted-foreground'

  return (
    <div
      className="flex h-screen flex-col overflow-hidden bg-background text-foreground"
      data-mini-window
    >
      <header className="window-drag flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <span className="truncate text-callout font-semibold" data-mini-title>
          {roomName}
        </span>
        <div className="window-no-drag flex shrink-0 gap-1">
          <Button
            variant="plain"
            size="icon"
            aria-label={t('mini.openMain')}
            data-mini-focus-main
            onClick={() => void unwrap(bridge.window.focusMain())}
          >
            <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />
          </Button>
          <Button
            variant="plain"
            size="icon"
            aria-label={t('close')}
            data-mini-close
            onClick={() => void unwrap(bridge.window.hide())}
          >
            <X size={14} strokeWidth={1.5} aria-hidden="true" />
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 py-2">
        {showUsage !== '0' ? (
          <section className="rounded-xl border border-border bg-card p-2.5" data-mini-usage>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-caption font-medium text-muted-foreground">
                {t('usage.title')}
              </span>
              {limit?.enabled ? (
                <span
                  className={cn('text-caption tabular-nums', limitColor)}
                  data-mini-limit-percent
                >
                  {limit.percent}%
                </span>
              ) : (
                <span className="text-caption text-muted-foreground">{t('usage.none')}</span>
              )}
            </div>
            <div className="mt-1 flex items-center justify-between gap-2 text-footnote tabular-nums">
              <span>
                {t('usage.used')} {formatCompactTokens(limit?.usedTokens ?? 0)}
              </span>
              <span data-mini-limit-remaining>
                {t('usage.remaining')}{' '}
                {limit?.enabled
                  ? formatCompactTokens(limit.remainingTokens ?? 0)
                  : t('usage.unlimited')}
              </span>
            </div>
            {limit?.enabled ? (
              <div className="mt-2 h-1 overflow-hidden rounded-full bg-muted">
                <div
                  className={cn(
                    'h-full rounded-full',
                    limitStatus === 'block'
                      ? 'bg-destructive'
                      : limitStatus === 'warn'
                        ? 'bg-warning'
                        : 'bg-primary',
                  )}
                  style={{ width: `${Math.min(100, Math.max(0, limit.percent))}%` }}
                />
              </div>
            ) : null}
            {limit?.pendingConfirmation ? (
              <div className="mt-2 flex flex-wrap items-center gap-1.5" data-mini-limit-pending>
                <span className="text-caption text-destructive">{t('usage.pending')}</span>
                <Button
                  size="sm"
                  variant="glass"
                  onClick={() => void confirmLimit()}
                  data-mini-limit-confirm
                >
                  {t('usage.confirm')}
                </Button>
                <Input
                  type="number"
                  min={1}
                  value={newLimit}
                  aria-label={t('usage.raise')}
                  data-mini-limit-value
                  className="h-control-sm w-24"
                  onChange={(event) => setNewLimit(event.target.value)}
                />
                <Button
                  size="sm"
                  variant="plain"
                  onClick={() => void raiseLimit()}
                  data-mini-limit-raise
                >
                  {t('usage.raise')}
                </Button>
              </div>
            ) : null}
          </section>
        ) : null}

        {showCurrentRoom !== '0' ? (
          <button
            type="button"
            className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-2.5 py-2 text-start hover:bg-accent"
            data-mini-current-room
            onClick={() => void unwrap(bridge.window.focusMain())}
          >
            <span className="min-w-0">
              <span className="block text-caption text-muted-foreground">{t('mini.current')}</span>
              <span className="block truncate text-footnote">{roomName}</span>
              {roomPreview ? (
                <span className="block truncate text-caption text-muted-foreground">
                  {roomPreview}
                </span>
              ) : null}
            </span>
            <ExternalLink
              size={14}
              strokeWidth={1.5}
              className="shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          </button>
        ) : null}

        {showChat !== '0' ? (
          <>
            <div className="flex gap-1.5" data-mini-targets>
              <Select
                value={roomKey ?? ''}
                onValueChange={(value) => {
                  setRoomKey(value)
                  setTargetId('')
                }}
                options={roomOptions}
                placeholder={t('mini.selectRoom')}
                aria-label={t('room')}
                size="sm"
                className="min-w-0 flex-1"
              />
              <Select
                value={targetId ?? ''}
                onValueChange={setTargetId}
                options={targetOptions}
                placeholder={t('mini.selectTarget')}
                aria-label={t('target')}
                disabled={kind !== 'team'}
                size="sm"
                className="min-w-0 flex-1"
              />
            </div>

            <div
              className="flex min-h-24 flex-1 flex-col gap-1 overflow-y-auto rounded-xl border border-border bg-card p-2"
              data-mini-messages
            >
              {messages.length === 0 ? (
                <p className="text-caption text-muted-foreground">{t('mini.placeholder')}</p>
              ) : (
                messages.slice(-40).map((message) => (
                  <div
                    key={message.id}
                    className="rounded-lg bg-muted/50 px-2 py-1 text-caption leading-relaxed"
                    data-mini-message={message.role}
                  >
                    <span className="me-1 font-medium text-muted-foreground">
                      {message.role === 'user'
                        ? 'Me'
                        : message.role === 'assistant'
                          ? (message.modelName ?? 'AI')
                          : ''}
                    </span>
                    <span className="whitespace-pre-wrap break-words">{message.content}</span>
                  </div>
                ))
              )}
            </div>

            {quote ? (
              <div
                className="flex items-start justify-between gap-2 rounded-lg bg-accent px-2 py-1 text-caption"
                data-mini-quote
              >
                <Quote size={12} strokeWidth={1.5} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{quote.content}</span>
                <button
                  type="button"
                  aria-label={t('mini.closeQuote')}
                  onClick={() => setQuote(null)}
                >
                  <X size={12} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </div>
            ) : null}

            {drafts.length > 0 ? (
              <div className="flex flex-wrap gap-1" data-mini-attachments>
                {drafts.map((draft) => (
                  <button
                    key={draft.id}
                    type="button"
                    className="rounded-full bg-muted px-2 py-0.5 text-caption text-muted-foreground"
                    onClick={() => void removeDraft(draft.id)}
                    title={draft.fileName}
                  >
                    {draft.fileName} ×
                  </button>
                ))}
              </div>
            ) : null}

            {limitPrompt ? (
              <div
                className="rounded-lg border border-destructive/40 bg-destructive/10 p-2"
                data-mini-limit-dialog
              >
                <p className="text-caption font-medium text-destructive">
                  {t(
                    limitPrompt.kind === 'block'
                      ? 'mini.limitBlockTitle'
                      : 'mini.limitConfirmTitle',
                  )}
                </p>
                <p className="mt-0.5 text-caption text-muted-foreground">
                  {t('mini.limitConfirmBody', {
                    tokens: (limit?.remainingTokens ?? 0).toLocaleString(),
                  })}
                </p>
                <div className="mt-1.5 flex gap-1.5">
                  <Button
                    size="sm"
                    variant="prominent"
                    onClick={() => void confirmLimit()}
                    data-mini-confirm-retry
                  >
                    {t('mini.confirmAndRetry')}
                  </Button>
                  <Button
                    size="sm"
                    variant="plain"
                    onClick={() => {
                      setLimitPrompt(null)
                      retryRef.current = null
                    }}
                  >
                    {t('mini.cancel')}
                  </Button>
                </div>
              </div>
            ) : null}

            {error ? (
              <p className="text-caption text-destructive" data-mini-error>
                {error}
              </p>
            ) : null}

            <div className="flex items-end gap-1.5" data-mini-composer>
              <Button
                variant="plain"
                size="icon"
                aria-label={t('mini.attach')}
                data-mini-attach
                onClick={() => void pickAttachment()}
                disabled={!roomId}
              >
                <Paperclip size={14} strokeWidth={1.5} aria-hidden="true" />
              </Button>
              <Button
                variant="plain"
                size="icon"
                aria-label={t('mini.quote')}
                data-mini-quote-latest
                onClick={() => lastMessage && setQuote(lastMessage)}
                disabled={!lastMessage}
              >
                <Quote size={14} strokeWidth={1.5} aria-hidden="true" />
              </Button>
              <Textarea
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault()
                    void send()
                  }
                }}
                placeholder={t('mini.placeholder')}
                aria-label={t('mini.placeholder')}
                data-mini-input
                className="min-h-9 max-h-24 flex-1 resize-none py-2"
                disabled={!roomId}
              />
              <Button
                variant="prominent"
                size="icon"
                aria-label={
                  runState === 'running'
                    ? t('mini.stop')
                    : runState === 'paused'
                      ? t('mini.resume')
                      : t('mini.send')
                }
                data-mini-send-state={runState}
                onClick={() => void (runState === 'idle' ? send() : toggleRun())}
                disabled={sending || (!roomId && runState === 'idle')}
              >
                {runState === 'running' ? (
                  <Pause size={14} strokeWidth={1.5} aria-hidden="true" />
                ) : runState === 'paused' ? (
                  <Play size={14} strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <ArrowUp size={14} strokeWidth={1.5} aria-hidden="true" />
                )}
              </Button>
            </div>

            {kind === 'direct' && directContext ? (
              <ContextMeter usage={directContext} className="px-0" />
            ) : teamContext ? (
              <div
                className="flex items-center gap-2 px-1 text-footnote text-muted-foreground"
                data-context-meter="collapsed"
              >
                <span>{t('mini.context')}</span>
                <span className="tabular-nums">
                  {formatCompactTokens(teamContext.totals.tokensIn + teamContext.totals.tokensOut)}
                </span>
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  )
}
