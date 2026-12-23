import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  Cable,
  Copy,
  MessageSquare,
  MessageSquareQuote,
  Plus,
  Settings,
  Trash2,
} from 'lucide-react'
import {
  buildExcerpt,
  type ChatMessageView,
  type ContextUsage,
  type DirectRoomView,
  type RunStateView,
  type ThinkingEffort,
} from '@shared/chat'
import type { ConversationSettings } from '@shared/conversation'
import type { MemberView } from '@shared/roster'
import type { ProviderView } from '@shared/providers'
import { Composer, type ComposerQuote } from '@/components/Composer'
import { composerRunState } from '@/lib/chatState'
import { ApprovalBar } from '@/components/chat/ApprovalBar'
import { ChatMessageItem } from '@/components/chat/ChatMessageItem'
import { ChatSessionList } from '@/components/chat/ChatSessionList'
import { ContextMeter } from '@/components/chat/ContextMeter'
import { UsageStrip } from '@/components/chat/UsageStrip'
import { ConversationSettingsDialog } from '@/components/chat/ConversationSettingsDialog'
import { NewChatDialog } from '@/components/chat/NewChatDialog'
import MembersPage from '@/pages/MembersPage'
import {
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Input,
} from '@/components/ui'
import { useSetting } from '@/hooks/useSetting'
import { useAttachmentQueue } from '@/hooks/useAttachmentQueue'
import { useWorkspacePicker } from '@/hooks/useWorkspacePicker'
import { useLimitState } from '@/hooks/useLimitState'
import { copyText } from '@/lib/clipboard'
import { IpcCallError, reportIpcError, unwrap } from '@/lib/ipc'
import { handleLimitIpcError } from '@/lib/limit'
import { matchShortcut } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast'

const ACTIVE_ROOM_KEY = 'marl.chat.activeRoom'
const DELTA_FLUSH_MS = 50

interface PendingDelta {
  text: string
  thinking: string
}

interface ContextMenuState {
  x: number
  y: number
  message: ChatMessageView
}

function readStoredRoom(): string | null {
  try {
    return window.localStorage.getItem(ACTIVE_ROOM_KEY)
  } catch {
    return null
  }
}

function storeActiveRoom(id: string | null): void {
  try {
    if (id) window.localStorage.setItem(ACTIVE_ROOM_KEY, id)
    else window.localStorage.removeItem(ACTIVE_ROOM_KEY)
  } catch {
    // Persisting the selection is a convenience only.
  }
}

function hasEnabledModel(providers: ProviderView[]): boolean {
  return providers.some(
    (provider) => provider.enabled && provider.models.some((model) => model.enabled),
  )
}

function upsertMessage(list: ChatMessageView[], message: ChatMessageView): ChatMessageView[] {
  const index = list.findIndex((item) => item.id === message.id)
  if (index === -1) return [...list, message]
  const next = list.slice()
  next[index] = message
  return next
}

function ContextMenuRow({
  icon,
  label,
  destructive = false,
  onClick,
}: {
  icon: ReactNode
  label: string
  destructive?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cn(
        'flex h-control-md w-full items-center gap-2 rounded-md px-2 text-body outline-none transition-colors',
        destructive
          ? 'text-destructive hover:bg-destructive-solid hover:text-destructive-foreground'
          : 'hover:bg-accent hover:text-accent-foreground',
      )}
    >
      <span
        className={cn('shrink-0', destructive ? '' : 'text-muted-foreground')}
        aria-hidden="true"
      >
        {icon}
      </span>
      <span className="flex-1 truncate text-start">{label}</span>
    </button>
  )
}

export default function ChatPage() {
  const { t, i18n } = useTranslation('chat')
  const { t: tCommon } = useTranslation('common')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const currency = useSetting('currency').value ?? 'USD'
  const fxSetting = useSetting('fxRate').value
  const fxRate = Number.isFinite(Number(fxSetting)) && Number(fxSetting) > 0 ? Number(fxSetting) : 1

  const [rooms, setRooms] = useState<DirectRoomView[] | null>(null)
  const [members, setMembers] = useState<MemberView[] | null>(null)
  const [dmingMemberId, setDmingMemberId] = useState<string | null>(null)
  const [hasModels, setHasModels] = useState<boolean | null>(null)
  const [activeRoomId, setActiveRoomId] = useState<string | null>(
    () => searchParams.get('room') || readStoredRoom(),
  )
  const [view, setView] = useState<'chat' | 'roster'>('chat')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [messages, setMessages] = useState<ChatMessageView[]>([])
  const [messagesLoading, setMessagesLoading] = useState(false)
  const [runByRoom, setRunByRoom] = useState<Record<string, RunStateView | null>>({})
  const [context, setContext] = useState<ContextUsage | null>(null)
  const [contextLoading, setContextLoading] = useState(false)
  const limit = useLimitState()
  const [input, setInput] = useState('')
  const [thinkingEffort, setThinkingEffort] = useState<ThinkingEffort>(0)
  const [quote, setQuote] = useState<ChatMessageView | null>(null)
  const [sending, setSending] = useState(false)
  const queue = useAttachmentQueue(activeRoomId)
  const [highlightedId, setHighlightedId] = useState<string | null>(null)
  const [menu, setMenu] = useState<ContextMenuState | null>(null)

  const [newDialogOpen, setNewDialogOpen] = useState(false)
  const [renameTarget, setRenameTarget] = useState<DirectRoomView | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [deleteRoomTarget, setDeleteRoomTarget] = useState<DirectRoomView | null>(null)
  const [deleteMessageTarget, setDeleteMessageTarget] = useState<ChatMessageView | null>(null)
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false)

  const activeRoomIdRef = useRef<string | null>(activeRoomId)
  const activeRoomIdRefValue = activeRoomId
  useEffect(() => {
    activeRoomIdRef.current = activeRoomIdRefValue
  }, [activeRoomIdRefValue])

  const messagesRef = useRef<ChatMessageView[]>(messages)
  messagesRef.current = messages

  const pendingDeltasRef = useRef<Map<string, PendingDelta>>(new Map())
  const flushTimerRef = useRef<number | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const stickRef = useRef(true)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const highlightTimerRef = useRef<number | null>(null)
  const loadSeqRef = useRef(0)

  const activeRoom = useMemo(
    () => (rooms && activeRoomId ? (rooms.find((room) => room.id === activeRoomId) ?? null) : null),
    [rooms, activeRoomId],
  )

  const activeRun = useMemo<RunStateView | null>(() => {
    if (!activeRoom) return null
    if (Object.prototype.hasOwnProperty.call(runByRoom, activeRoom.id)) {
      return runByRoom[activeRoom.id] ?? null
    }
    return activeRoom.run
  }, [activeRoom, runByRoom])

  const runState = composerRunState(activeRun?.status ?? null)

  const describeError = useCallback(
    (error: unknown): string => {
      if (error instanceof IpcCallError) {
        if (error.code === 'CONFLICT') {
          return error.message === 'run_in_progress'
            ? t('errors.runInProgress')
            : t('errors.conflict')
        }
        if (error.code === 'NOT_FOUND') return t('errors.notFound')
        if (error.code === 'INVALID_ARGUMENT') return t('errors.invalidArgument')
        if (error.code === 'UNSUPPORTED') {
          return t('errors.unsupported', {
            reason: t(`errors.reason.${error.message}`, { defaultValue: error.message }),
          })
        }
        return t('errors.failed', { message: error.message })
      }
      return t('errors.failed', {
        message: error instanceof Error ? error.message : String(error),
      })
    },
    [t],
  )

  // -------------------------------------------------------------------------
  // Data loading
  // -------------------------------------------------------------------------

  const loadRooms = useCallback(async (): Promise<void> => {
    const bridge = window.marl?.rooms
    if (!bridge) {
      setRooms([])
      return
    }
    try {
      setRooms(await unwrap(bridge.listDirect()))
    } catch (error) {
      setRooms([])
      reportIpcError(error)
    }
  }, [])

  const loadModelAvailability = useCallback(async (): Promise<void> => {
    const bridge = window.marl?.providers
    if (!bridge) {
      setHasModels(false)
      return
    }
    try {
      setHasModels(hasEnabledModel(await unwrap(bridge.list())))
    } catch {
      setHasModels(null)
    }
  }, [])

  const loadMembers = useCallback(async (): Promise<void> => {
    const bridge = window.marl?.roster
    if (!bridge) {
      setMembers([])
      return
    }
    try {
      setMembers(await unwrap(bridge.listMembers()))
    } catch {
      setMembers([])
    }
  }, [])

  const handleDmMember = useCallback(
    async (memberId: string): Promise<void> => {
      const bridge = window.marl?.rooms
      if (!bridge) return
      setDmingMemberId(memberId)
      try {
        const room = await unwrap(bridge.ensureMemberDirect(memberId))
        setRooms((prev) => [room, ...(prev ?? []).filter((item) => item.id !== room.id)])
        activeRoomIdRef.current = room.id
        setActiveRoomId(room.id)
        setView('chat')
      } catch (error) {
        reportIpcError(error)
        toast({ title: t('errors.conflict'), variant: 'error' })
      } finally {
        setDmingMemberId(null)
      }
    },
    [t],
  )

  const updateRoomSettings = useCallback((roomId: string, settings: ConversationSettings): void => {
    setRooms((prev) =>
      prev ? prev.map((room) => (room.id === roomId ? { ...room, settings } : room)) : prev,
    )
  }, [])

  const workspacePicker = useWorkspacePicker(activeRoomId, updateRoomSettings)

  // -------------------------------------------------------------------------
  // Streaming delta batching (50 ms)
  // -------------------------------------------------------------------------
  const applyPendingDeltas = useCallback((): void => {
    flushTimerRef.current = null
    const pending = pendingDeltasRef.current
    if (pending.size === 0) return
    const batch = new Map(pending)
    pending.clear()
    setMessages((prev) => {
      let changed = false
      const next = prev.map((message) => {
        const delta = batch.get(message.id)
        if (!delta) return message
        changed = true
        return {
          ...message,
          content: message.content + delta.text,
          thinking: message.thinking + delta.thinking,
        }
      })
      return changed ? next : prev
    })
  }, [])

  const scheduleDeltaFlush = useCallback((): void => {
    if (flushTimerRef.current !== null) return
    flushTimerRef.current = window.setTimeout(applyPendingDeltas, DELTA_FLUSH_MS)
  }, [applyPendingDeltas])

  // -------------------------------------------------------------------------
  // Subscriptions
  // -------------------------------------------------------------------------

  useEffect(() => {
    const chat = window.marl?.chat
    const roomsBridge = window.marl?.rooms
    const providersBridge = window.marl?.providers
    const rosterBridge = window.marl?.roster
    const conversationBridge = window.marl?.conversation
    if (!chat || !roomsBridge) {
      setRooms([])
      setHasModels(false)
      return
    }
    void loadRooms()
    void loadModelAvailability()
    void loadMembers()

    const offs: Array<() => void> = []
    offs.push(roomsBridge.onChanged(() => void loadRooms()))
    offs.push(
      conversationBridge?.onChanged((event) => {
        if (event.kind === 'direct') void loadRooms()
      }) ?? (() => undefined),
    )
    if (rosterBridge) {
      offs.push(rosterBridge.onChanged(() => void loadMembers()))
    }
    if (providersBridge) {
      offs.push(providersBridge.onChanged(() => void loadModelAvailability()))
    }
    offs.push(
      chat.onMessage((event) => {
        if (event.roomId !== activeRoomIdRef.current) return
        setMessages((prev) => upsertMessage(prev, event.message))
      }),
    )
    offs.push(
      chat.onMessageRemoved((event) => {
        if (event.roomId !== activeRoomIdRef.current) return
        setMessages((prev) =>
          prev
            .filter((message) => message.id !== event.messageId)
            .map((message) =>
              message.reply?.messageId === event.messageId
                ? { ...message, replyExists: false }
                : message,
            ),
        )
        setQuote((prev) => (prev && prev.id === event.messageId ? null : prev))
      }),
    )
    offs.push(
      chat.onDelta((event) => {
        if (event.roomId !== activeRoomIdRef.current) return
        const pending = pendingDeltasRef.current
        const entry = pending.get(event.messageId) ?? { text: '', thinking: '' }
        if (event.kind === 'text') entry.text += event.delta
        else entry.thinking += event.delta
        pending.set(event.messageId, entry)
        scheduleDeltaFlush()
      }),
    )
    offs.push(
      chat.onRunState((event) => {
        setRunByRoom((prev) => ({ ...prev, [event.roomId]: event.run }))
      }),
    )
    offs.push(
      chat.onContext((usage) => {
        if (usage.roomId !== activeRoomIdRef.current) return
        setContext(usage)
        setContextLoading(false)
      }),
    )
    return () => {
      for (const off of offs) off()
    }
  }, [loadMembers, loadModelAvailability, loadRooms, scheduleDeltaFlush])

  // Clear pending stream buffers and timers on unmount.
  useEffect(
    () => () => {
      if (flushTimerRef.current !== null) window.clearTimeout(flushTimerRef.current)
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current)
      pendingDeltasRef.current.clear()
    },
    [],
  )

  // Keep the selected room valid whenever the room list changes; hydrate run states.
  useEffect(() => {
    if (!rooms) return
    if (activeRoomId && rooms.some((room) => room.id === activeRoomId)) {
      // still valid
    } else if (
      !activeRoomId ||
      rooms.length === 0 ||
      !rooms.some((room) => room.id === activeRoomId)
    ) {
      const first = rooms[0]?.id ?? null
      if (first !== activeRoomId) {
        activeRoomIdRef.current = first
        setActiveRoomId(first)
      }
    }
    setRunByRoom((prev) => {
      let changed = false
      const next = { ...prev }
      for (const room of rooms) {
        const current = prev[room.id]
        if (room.run) {
          if (
            !current ||
            current.id !== room.run.id ||
            current.status !== room.run.status ||
            current.messageId !== room.run.messageId
          ) {
            next[room.id] = room.run
            changed = true
          }
        } else if (current) {
          next[room.id] = null
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [rooms, activeRoomId])

  useEffect(() => {
    storeActiveRoom(activeRoomId)
  }, [activeRoomId])

  // Load messages + context on room switch.
  useEffect(() => {
    pendingDeltasRef.current.clear()
    if (flushTimerRef.current !== null) {
      window.clearTimeout(flushTimerRef.current)
      flushTimerRef.current = null
    }
    setQuote(null)
    setHighlightedId(null)
    setMenu(null)
    const chat = window.marl?.chat
    if (!activeRoomId || !chat) {
      setMessages([])
      setMessagesLoading(false)
      setContext(null)
      setContextLoading(false)
      return
    }
    const seq = loadSeqRef.current + 1
    loadSeqRef.current = seq
    let cancelled = false
    setMessagesLoading(true)
    setContextLoading(true)
    setMessages([])
    setContext(null)
    stickRef.current = true

    void unwrap(chat.listMessages(activeRoomId))
      .then((list) => {
        if (cancelled || loadSeqRef.current !== seq) return
        setMessages(list)
        setMessagesLoading(false)
        stickRef.current = true
      })
      .catch((error: unknown) => {
        if (cancelled || loadSeqRef.current !== seq) return
        setMessagesLoading(false)
        reportIpcError(error)
      })
    void unwrap(chat.getContext(activeRoomId))
      .then((usage) => {
        if (cancelled || loadSeqRef.current !== seq) return
        setContext(usage)
        setContextLoading(false)
      })
      .catch((error: unknown) => {
        if (cancelled || loadSeqRef.current !== seq) return
        setContextLoading(false)
        reportIpcError(error)
      })
    return () => {
      cancelled = true
    }
  }, [activeRoomId])

  // Close the custom context menu on outside interaction.
  useEffect(() => {
    if (!menu) return
    const close = (): void => setMenu(null)
    window.addEventListener('pointerdown', close)
    window.addEventListener('blur', close)
    window.addEventListener('resize', close)
    window.addEventListener('wheel', close, { passive: true })
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', close)
      window.removeEventListener('wheel', close)
    }
  }, [menu])

  // -------------------------------------------------------------------------
  // Virtual list + auto scroll
  // -------------------------------------------------------------------------

  const virtualizer = useVirtualizer({
    count: messages.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 140,
    overscan: 6,
    getItemKey: (index) => messages[index]?.id ?? index,
  })

  const handleScroll = useCallback((): void => {
    const element = scrollRef.current
    if (!element) return
    stickRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80
  }, [])

  useEffect(() => {
    if (!stickRef.current || messages.length === 0) return
    const frame = window.requestAnimationFrame(() => {
      virtualizer.scrollToIndex(messages.length - 1, { align: 'end' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [messages, virtualizer])

  const jumpToMessage = useCallback(
    (messageId: string): void => {
      const index = messagesRef.current.findIndex((message) => message.id === messageId)
      if (index === -1) return
      stickRef.current = false
      virtualizer.scrollToIndex(index, { align: 'center' })
      setHighlightedId(messageId)
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current)
      highlightTimerRef.current = window.setTimeout(() => {
        setHighlightedId(null)
        highlightTimerRef.current = null
      }, 2000)
    },
    [virtualizer],
  )

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------

  const selectRoom = useCallback((roomId: string): void => {
    activeRoomIdRef.current = roomId
    setActiveRoomId(roomId)
  }, [])

  const handleRoomCreated = useCallback(
    (room: DirectRoomView): void => {
      setRooms((prev) => [room, ...(prev ?? []).filter((item) => item.id !== room.id)])
      activeRoomIdRef.current = room.id
      setActiveRoomId(room.id)
      setNewDialogOpen(false)
      toast({ title: t('toast.created'), variant: 'success' })
    },
    [t],
  )

  const startQuote = useCallback((message: ChatMessageView): void => {
    setQuote(message)
    window.requestAnimationFrame(() => inputRef.current?.focus())
  }, [])

  const handleSend = async (): Promise<void> => {
    const chat = window.marl?.chat
    if (!chat || !activeRoomId || runState !== 'idle' || sending) return
    const content = input.trim()
    const attachmentIds = queue.attachments.map((attachment) => attachment.id)
    if (!content && attachmentIds.length === 0) return
    setSending(true)
    try {
      stickRef.current = true
      const result = await unwrap(
        chat.send({
          roomId: activeRoomId,
          content,
          replyTo: quote?.id ?? null,
          attachmentIds,
          deepThink: thinkingEffort > 0,
          thinkingEffort,
        }),
      )
      setMessages((prev) =>
        upsertMessage(upsertMessage(prev, result.userMessage), result.assistantMessage),
      )
      setInput('')
      setQuote(null)
      queue.reset()
    } catch (error) {
      const handled = handleLimitIpcError(
        error,
        {
          roomId: activeRoomId,
          estimatedTokens: Math.ceil(content.length / 2),
          maxTokens: 2500,
        },
        () => void handleSend(),
      )
      if (!handled) toast({ title: describeError(error), variant: 'error' })
    } finally {
      setSending(false)
    }
  }

  const handlePause = async (): Promise<void> => {
    const bridge = window.marl?.chat
    if (!bridge || !activeRoomId) return
    try {
      await unwrap(bridge.pause(activeRoomId))
    } catch (error) {
      toast({ title: describeError(error), variant: 'error' })
    }
  }

  const handleResume = async (): Promise<void> => {
    const bridge = window.marl?.chat
    if (!bridge || !activeRoomId) return
    try {
      stickRef.current = true
      await unwrap(bridge.resume(activeRoomId))
    } catch (error) {
      toast({ title: describeError(error), variant: 'error' })
    }
  }

  const confirmCancelRun = async (): Promise<void> => {
    const bridge = window.marl?.chat
    if (!bridge || !activeRoomId) return
    try {
      await unwrap(bridge.cancel(activeRoomId))
      setCancelConfirmOpen(false)
    } catch (error) {
      toast({ title: describeError(error), variant: 'error' })
      throw error
    }
  }

  const openRename = useCallback((room: DirectRoomView): void => {
    setRenameTarget(room)
    setRenameValue(room.name)
  }, [])

  const submitRename = async (): Promise<void> => {
    const bridge = window.marl?.rooms
    if (!bridge || !renameTarget) return
    const name = renameValue.trim()
    if (!name) return
    setRenaming(true)
    try {
      await unwrap(bridge.rename(renameTarget.id, name))
      setRenameTarget(null)
      toast({ title: t('toast.renamed'), variant: 'success' })
    } catch (error) {
      toast({ title: describeError(error), variant: 'error' })
    } finally {
      setRenaming(false)
    }
  }

  const confirmDeleteRoom = async (): Promise<void> => {
    const bridge = window.marl?.rooms
    if (!bridge || !deleteRoomTarget) return
    try {
      await unwrap(bridge.remove(deleteRoomTarget.id))
      setDeleteRoomTarget(null)
      toast({ title: t('sessions.deleted'), variant: 'success' })
    } catch (error) {
      toast({ title: describeError(error), variant: 'error' })
      throw error
    }
  }

  const confirmDeleteMessage = async (): Promise<void> => {
    const bridge = window.marl?.chat
    if (!bridge || !deleteMessageTarget) return
    try {
      await unwrap(bridge.deleteMessage(deleteMessageTarget.id))
      setDeleteMessageTarget(null)
    } catch (error) {
      toast({ title: describeError(error), variant: 'error' })
      throw error
    }
  }

  const copyMessage = useCallback(
    (message: ChatMessageView): void => {
      const text = message.content || message.thinking
      if (!text) return
      void copyText(text).then((ok) => {
        if (ok) toast({ title: t('message.copied'), variant: 'success', duration: 1400 })
      })
    },
    [t],
  )

  // -------------------------------------------------------------------------
  // Keyboard shortcuts: Esc pause/resume, Ctrl+Shift+Backspace cancel, Ctrl+N new
  // -------------------------------------------------------------------------
  const keyHandlerRef = useRef<(event: KeyboardEvent) => void>(() => undefined)
  keyHandlerRef.current = (event: KeyboardEvent): void => {
    if (event.defaultPrevented) return
    const overlayOpen = Boolean(
      document.querySelector(
        '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"]',
      ),
    )
    if (event.key === 'Escape') {
      if (menu) {
        event.preventDefault()
        setMenu(null)
        return
      }
      if (overlayOpen || !activeRoomId) return
      if (runState === 'running') {
        event.preventDefault()
        void handlePause()
      } else if (runState === 'paused') {
        event.preventDefault()
        void handleResume()
      }
      return
    }
    const hit = matchShortcut(event, { implementedOnly: true })
    if (!hit) return
    if (hit.def.id === 'cancelRun') {
      if (overlayOpen || !activeRoomId || runState === 'idle') return
      event.preventDefault()
      setCancelConfirmOpen(true)
      return
    }
    if (hit.def.id === 'newChat') {
      if (overlayOpen) return
      event.preventDefault()
      setNewDialogOpen(true)
    }
  }

  useEffect(() => {
    const listener = (event: KeyboardEvent): void => keyHandlerRef.current(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  const composerQuote: ComposerQuote | null = quote
    ? {
        speaker: quote.role === 'user' ? t('message.you') : (quote.modelName ?? 'AI'),
        excerpt: buildExcerpt(quote.content || quote.thinking),
      }
    : null

  const menuLeft = menu ? Math.max(8, Math.min(menu.x, window.innerWidth - 190)) : 0
  const menuTop = menu ? Math.max(8, Math.min(menu.y, window.innerHeight - 150)) : 0

  if (view === 'roster') {
    return (
      <div
        className="flex h-full min-h-0 w-full flex-col overflow-hidden"
        data-chat-page
        data-chat-view="roster"
      >
        <div className="flex items-center gap-2 border-b border-border/60 px-4 py-2">
          <Button variant="glass" size="sm" onClick={() => setView('chat')} data-back-to-chat>
            <MessageSquare size={14} strokeWidth={1.6} aria-hidden="true" />
            {t('settings.backToChat')}
          </Button>
          <span className="text-footnote text-muted-foreground">{t('settings.rosterTitle')}</span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <MembersPage embedded onMessage={(member) => void handleDmMember(member.id)} />
        </div>
      </div>
    )
  }

  return (
    <div
      className="flex h-full min-h-0 w-full overflow-hidden"
      data-chat-page
      data-chat-view="chat"
    >
      <ChatSessionList
        rooms={rooms}
        members={members}
        activeRoomId={activeRoomId}
        onSelect={selectRoom}
        onNew={() => setNewDialogOpen(true)}
        onRename={openRename}
        onDelete={setDeleteRoomTarget}
        onDmMember={(memberId) => void handleDmMember(memberId)}
        dmingMemberId={dmingMemberId}
        onManageMembers={() => setView('roster')}
      />

      <section className="flex min-h-0 min-w-0 flex-1 flex-col">
        {!activeRoom ? (
          <div className="flex min-h-0 flex-1 items-center justify-center p-6">
            {rooms === null || (hasModels === null && rooms.length === 0) ? (
              <div className="w-full max-w-md space-y-3" aria-hidden="true">
                <div className="mx-auto h-12 w-12 animate-pulse rounded-full bg-muted/60" />
                <div className="mx-auto h-4 w-48 animate-pulse rounded bg-muted/60" />
                <div className="mx-auto h-3 w-64 animate-pulse rounded bg-muted/60" />
              </div>
            ) : rooms.length === 0 && hasModels === false ? (
              <EmptyState
                icon={Cable}
                title={t('empty.noModelTitle')}
                description={t('empty.noModelDescription')}
                action={
                  <Button variant="prominent" onClick={() => navigate('/providers')}>
                    {t('empty.goProviders')}
                  </Button>
                }
              />
            ) : rooms.length === 0 ? (
              <EmptyState
                icon={MessageSquare}
                title={t('empty.noRoomsTitle')}
                description={t('empty.noRoomsDescription')}
                action={
                  <Button variant="prominent" onClick={() => setNewDialogOpen(true)}>
                    <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
                    {t('empty.newChat')}
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icon={MessageSquare}
                title={t('empty.selectRoomTitle')}
                description={t('empty.selectRoomDescription')}
              />
            )}
          </div>
        ) : (
          <>
            <header className="flex items-center gap-2 border-b border-border/60 px-5 py-3">
              <div className="min-w-0 flex-1">
                <h1 className="truncate text-title-3 font-semibold">
                  <bdi>{activeRoom.name}</bdi>
                </h1>
                <p className="truncate text-footnote text-muted-foreground">
                  {activeRoom.modelName ?? t('sessions.noModel')}
                  {activeRoom.providerName ? ` · ${activeRoom.providerName}` : ''}
                  {` · ${t(`settings.permissionShort.${activeRoom.settings.permissionMode}`)}`}
                  {activeRoom.settings.workspaceDir
                    ? ` · ${t('settings.workspaceSet')}`
                    : ` · ${t('settings.wholeComputer')}`}
                </p>
              </div>
              <Button
                variant="plain"
                size="icon"
                onClick={() => setSettingsOpen(true)}
                aria-label={t('settings.open')}
                title={t('settings.open')}
                data-open-conversation-settings
              >
                <Settings size={16} strokeWidth={1.6} aria-hidden="true" />
              </Button>
            </header>

            <div
              ref={scrollRef}
              onScroll={handleScroll}
              className="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-2 sm:px-6"
              data-chat-scroll
            >
              {messagesLoading ? (
                <div
                  className="mx-auto flex w-full max-w-3xl flex-col gap-3 py-2"
                  aria-hidden="true"
                >
                  <div className="ms-auto h-10 w-2/5 animate-pulse rounded-2xl bg-muted/60" />
                  <div className="h-28 w-full animate-pulse rounded-2xl bg-muted/60" />
                  <div className="ms-auto h-10 w-1/3 animate-pulse rounded-2xl bg-muted/60" />
                </div>
              ) : messages.length === 0 ? (
                <div className="flex h-full items-center justify-center">
                  <EmptyState
                    icon={MessageSquare}
                    title={t('empty.noMessagesTitle')}
                    description={t('empty.noMessagesDescription')}
                  />
                </div>
              ) : (
                <div
                  style={{
                    height: `${virtualizer.getTotalSize()}px`,
                    width: '100%',
                    position: 'relative',
                  }}
                >
                  {virtualizer.getVirtualItems().map((item) => {
                    const message = messages[item.index]
                    if (!message) return null
                    return (
                      <div
                        key={item.key}
                        data-index={item.index}
                        ref={virtualizer.measureElement}
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: '100%',
                          transform: `translateY(${item.start}px)`,
                        }}
                        className="pb-3"
                      >
                        <ChatMessageItem
                          message={message}
                          identity={
                            activeRoom.memberName ? { name: activeRoom.memberName } : undefined
                          }
                          highlighted={highlightedId === message.id}
                          currency={currency}
                          fxRate={fxRate}
                          locale={i18n.language}
                          onJumpTo={jumpToMessage}
                          onQuote={startQuote}
                          onDelete={setDeleteMessageTarget}
                          onContextMenu={(event, target) => {
                            setMenu({ x: event.clientX, y: event.clientY, message: target })
                          }}
                        />
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            <ApprovalBar
              roomId={activeRoomId}
              className="mx-auto mt-2 w-full max-w-3xl px-4 sm:px-6"
            />

            <div className="mx-auto w-full max-w-3xl px-4 pb-4 sm:px-6">
              <Composer
                value={input}
                onValueChange={setInput}
                onSend={() => void handleSend()}
                onPause={() => void handlePause()}
                onResume={() => void handleResume()}
                onCancel={() => setCancelConfirmOpen(true)}
                runState={runState}
                sending={sending}
                quote={composerQuote}
                onClearQuote={() => setQuote(null)}
                inputRef={inputRef}
                autoFocus
                attachments={queue.attachments}
                attachmentRejects={queue.rejected}
                attachmentBusy={queue.busy}
                modelSupportsImages={activeRoom.modelCapabilities?.includes('image') ?? true}
                onAttach={() => void queue.pick()}
                onRemoveAttachment={(id) => void queue.remove(id)}
                onDropFiles={(files) => void queue.addFiles(files)}
                onPasteFiles={(files) => void queue.addFiles(files)}
                thinkingEffort={thinkingEffort}
                onThinkingEffortChange={setThinkingEffort}
                workspaceDir={activeRoom.settings.workspaceDir}
                onPickWorkspace={() => void workspacePicker.pick()}
                onClearWorkspace={() => void workspacePicker.clear()}
                workspaceBusy={workspacePicker.busy}
                footer={
                  <div className="flex flex-col gap-0.5">
                    <ContextMeter
                      usage={context}
                      loading={contextLoading}
                      onNewChat={() => setNewDialogOpen(true)}
                      className="mt-1.5"
                    />
                    <UsageStrip usage={context} limit={limit} loading={contextLoading} />
                  </div>
                }
              />
            </div>
          </>
        )}
      </section>

      {menu ? (
        <div
          role="menu"
          className="fixed z-50 min-w-40 rounded-xl p-1.5 text-popover-foreground glass-popover"
          style={{ left: menuLeft, top: menuTop }}
          onContextMenu={(event) => event.preventDefault()}
          data-message-menu
        >
          <ContextMenuRow
            icon={<Copy size={14} strokeWidth={1.5} />}
            label={t('message.copy')}
            onClick={() => {
              copyMessage(menu.message)
              setMenu(null)
            }}
          />
          <ContextMenuRow
            icon={<MessageSquareQuote size={14} strokeWidth={1.5} />}
            label={t('message.quote')}
            onClick={() => {
              startQuote(menu.message)
              setMenu(null)
            }}
          />
          <ContextMenuRow
            icon={<Trash2 size={14} strokeWidth={1.5} />}
            label={t('message.delete')}
            destructive
            onClick={() => {
              setDeleteMessageTarget(menu.message)
              setMenu(null)
            }}
          />
        </div>
      ) : null}

      <NewChatDialog
        open={newDialogOpen}
        onOpenChange={setNewDialogOpen}
        onCreated={handleRoomCreated}
      />

      <Dialog
        open={renameTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRenameTarget(null)
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('sessions.renameTitle')}</DialogTitle>
          </DialogHeader>
          <Input
            value={renameValue}
            onChange={(event) => setRenameValue(event.target.value)}
            placeholder={t('sessions.renamePlaceholder')}
            aria-label={t('sessions.renamePlaceholder')}
            autoFocus
            maxLength={80}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault()
                void submitRename()
              }
            }}
          />
          <DialogFooter>
            <Button variant="glass" onClick={() => setRenameTarget(null)} disabled={renaming}>
              {tCommon('actions.cancel')}
            </Button>
            <Button
              variant="prominent"
              loading={renaming}
              disabled={!renameValue.trim()}
              onClick={() => void submitRename()}
            >
              {t('sessions.renameConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteRoomTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteRoomTarget(null)
        }}
        title={t('sessions.deleteTitle', { name: deleteRoomTarget?.name ?? '' })}
        description={t('sessions.deleteDescription')}
        confirmLabel={t('sessions.deleteConfirm')}
        variant="destructive"
        onConfirm={confirmDeleteRoom}
      />

      <ConfirmDialog
        open={deleteMessageTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteMessageTarget(null)
        }}
        title={t('message.deleteTitle')}
        description={t('message.deleteDescription')}
        confirmLabel={t('message.deleteConfirm')}
        variant="destructive"
        onConfirm={confirmDeleteMessage}
      />

      <ConfirmDialog
        open={cancelConfirmOpen}
        onOpenChange={setCancelConfirmOpen}
        title={t('composer.cancelTitle')}
        description={t('composer.cancelDescription')}
        confirmLabel={t('composer.cancelConfirm')}
        variant="destructive"
        onConfirm={confirmCancelRun}
      />

      {activeRoom ? (
        <ConversationSettingsDialog
          open={settingsOpen}
          roomId={activeRoom.id}
          roomName={activeRoom.name}
          settings={activeRoom.settings}
          onClose={() => setSettingsOpen(false)}
          onUpdated={(next) => updateRoomSettings(activeRoom.id, next)}
        />
      ) : null}
    </div>
  )
}
