import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useVirtualizer } from '@tanstack/react-virtual'
import { ListChecks, MessageSquare, PanelRightClose, Plus, Settings, Users } from 'lucide-react'
import {
  buildExcerpt,
  type ChatMessageView,
  type RunStateView,
  type ThinkingEffort,
} from '@shared/chat'
import type { ConversationSettings } from '@shared/conversation'
import type { MemberView } from '@shared/roster'
import type { TeamContextUsage, TeamMemberView, TeamRoomView } from '@shared/team'
import { Composer, type ComposerQuote } from '@/components/Composer'
import { composerRunState } from '@/lib/chatState'
import { ApprovalBar } from '@/components/chat/ApprovalBar'
import { ConversationSettingsDialog } from '@/components/chat/ConversationSettingsDialog'
import { ChatMessageItem, type ChatMessageIdentity } from '@/components/chat/ChatMessageItem'
import { Avatar, Badge, Button, ConfirmDialog, EmptyState } from '@/components/ui'
import { useSetting } from '@/hooks/useSetting'
import { useAttachmentQueue } from '@/hooks/useAttachmentQueue'
import { useWorkspacePicker } from '@/hooks/useWorkspacePicker'
import { useLimitState } from '@/hooks/useLimitState'
import { reportIpcError, unwrap } from '@/lib/ipc'
import { handleLimitIpcError } from '@/lib/limit'
import { matchShortcut } from '@/lib/shortcuts'
import { positionIdentity } from '@/lib/roster'
import { describeTeamError } from '@/lib/team'
import { toast } from '@/stores/toast'
import { TeamContextMeter } from '@/components/team/TeamContextMeter'
import { TeamUsageMeter } from '@/components/team/TeamUsageMeter'
import { TeamMembersPanel } from '@/components/team/TeamMembersPanel'
import { TeamRoomList } from '@/components/team/TeamRoomList'
import { TeamSettingsDialog } from '@/components/team/TeamSettingsDialog'
import { TeamTaskBoard } from '@/components/team/TeamTaskBoard'
import { TeamWizardDialog } from '@/components/team/TeamWizardDialog'

const ACTIVE_ROOM_KEY = 'marl.team.activeRoom'
const DELTA_FLUSH_MS = 50

interface PendingDelta {
  text: string
  thinking: string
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
    // Selection persistence is a convenience only.
  }
}

function upsertMessage(list: ChatMessageView[], message: ChatMessageView): ChatMessageView[] {
  const index = list.findIndex((item) => item.id === message.id)
  if (index === -1) return [...list, message]
  const next = list.slice()
  next[index] = message
  return next
}

export default function TeamPage() {
  const { t, i18n } = useTranslation('team')
  const { t: tRoles } = useTranslation('roles')
  const { t: tChat } = useTranslation('chat')
  const { t: tTasks } = useTranslation('tasks')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const currency = useSetting('currency').value ?? 'USD'
  const fxSetting = useSetting('fxRate').value
  const fxRate = Number.isFinite(Number(fxSetting)) && Number(fxSetting) > 0 ? Number(fxSetting) : 1

  const [rooms, setRooms] = useState<TeamRoomView[] | null>(null)
  const [rosterMembers, setRosterMembers] = useState<MemberView[]>([])
  const [activeRoomId, setActiveRoomId] = useState<string | null>(
    () => searchParams.get('room') || readStoredRoom(),
  )
  const [messages, setMessages] = useState<ChatMessageView[]>([])
  const [messagesLoading, setMessagesLoading] = useState(false)
  const [runByRoom, setRunByRoom] = useState<Record<string, RunStateView | null>>({})
  const [context, setContext] = useState<TeamContextUsage | null>(null)
  const [contextLoading, setContextLoading] = useState(false)
  const limit = useLimitState()
  const [input, setInput] = useState('')
  const [thinkingEffort, setThinkingEffort] = useState<ThinkingEffort>(0)
  const [quote, setQuote] = useState<ChatMessageView | null>(null)
  const [sending, setSending] = useState(false)
  const queue = useAttachmentQueue(activeRoomId)
  const [highlightedId, setHighlightedId] = useState<string | null>(null)

  const [panelOpen, setPanelOpen] = useState(true)
  const [panelTab, setPanelTab] = useState<'members' | 'tasks'>('members')
  const [mentionOpen, setMentionOpen] = useState(false)
  const [wizardOpen, setWizardOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [conversationSettingsOpen, setConversationSettingsOpen] = useState(false)
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false)
  const [deleteMessageTarget, setDeleteMessageTarget] = useState<ChatMessageView | null>(null)

  const activeRoomIdRef = useRef<string | null>(activeRoomId)
  useEffect(() => {
    activeRoomIdRef.current = activeRoomId
  }, [activeRoomId])

  const messagesRef = useRef<ChatMessageView[]>(messages)
  messagesRef.current = messages

  const pendingDeltasRef = useRef<Map<string, PendingDelta>>(new Map())
  const flushTimerRef = useRef<number | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const stickRef = useRef(true)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const highlightTimerRef = useRef<number | null>(null)
  const loadSeqRef = useRef(0)
  const pendingJumpRef = useRef<string | null>(searchParams.get('message'))

  const activeRoom = useMemo(
    () => (rooms && activeRoomId ? (rooms.find((room) => room.id === activeRoomId) ?? null) : null),
    [rooms, activeRoomId],
  )

  const rosterById = useMemo(() => {
    const map = new Map<string, MemberView>()
    for (const member of rosterMembers) map.set(member.id, member)
    return map
  }, [rosterMembers])

  const activeRun = useMemo<RunStateView | null>(() => {
    if (!activeRoom) return null
    if (Object.prototype.hasOwnProperty.call(runByRoom, activeRoom.id)) {
      return runByRoom[activeRoom.id] ?? null
    }
    return activeRoom.run
  }, [activeRoom, runByRoom])

  const runState = composerRunState(activeRun?.status ?? null)

  const updateRoomSettings = useCallback((roomId: string, settings: ConversationSettings): void => {
    setRooms((prev) =>
      prev ? prev.map((room) => (room.id === roomId ? { ...room, settings } : room)) : prev,
    )
  }, [])

  const workspacePicker = useWorkspacePicker(activeRoomId, updateRoomSettings)

  // -------------------------------------------------------------------------
  // Data loading
  // -------------------------------------------------------------------------

  const loadRooms = useCallback(async (): Promise<void> => {
    const bridge = window.marl?.team
    if (!bridge) {
      setRooms([])
      return
    }
    try {
      setRooms(await unwrap(bridge.listRooms()))
    } catch (error) {
      reportIpcError(error)
      setRooms((prev) => prev ?? [])
    }
  }, [])

  const loadRoster = useCallback(async (): Promise<void> => {
    const bridge = window.marl?.roster
    if (!bridge) {
      setRosterMembers([])
      return
    }
    try {
      setRosterMembers(await unwrap(bridge.listMembers()))
    } catch {
      // The roster is supporting data for wizards and badges; keep the last copy.
    }
  }, [])

  const refreshContext = useCallback(async (roomId: string): Promise<void> => {
    const bridge = window.marl?.team
    if (!bridge) return
    setContextLoading(true)
    try {
      const usage = await unwrap(bridge.getContext(roomId))
      if (activeRoomIdRef.current === roomId) {
        setContext(usage)
        setContextLoading(false)
      }
    } catch (error) {
      if (activeRoomIdRef.current === roomId) {
        setContextLoading(false)
        reportIpcError(error)
      }
    }
  }, [])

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
    const team = window.marl?.team
    const chat = window.marl?.chat
    const roster = window.marl?.roster
    if (!team || !chat) {
      setRooms([])
      return
    }
    void loadRooms()
    void loadRoster()
    const offs: Array<() => void> = []
    offs.push(
      team.onChanged(() => {
        void loadRooms()
        const id = activeRoomIdRef.current
        if (id) void refreshContext(id)
      }),
    )
    offs.push(
      team.onContext((usage) => {
        if (usage.roomId !== activeRoomIdRef.current) return
        setContext(usage)
        setContextLoading(false)
      }),
    )
    if (roster) {
      offs.push(
        roster.onChanged(() => {
          void loadRoster()
        }),
      )
    }
    const conversation = window.marl?.conversation
    if (conversation) {
      offs.push(
        conversation.onChanged((event) => {
          if (event.kind === 'team') void loadRooms()
        }),
      )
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
        if (
          event.roomId === activeRoomIdRef.current &&
          (event.run === null ||
            event.run.status === 'paused' ||
            event.run.status === 'paused_limit' ||
            event.run.status === 'done' ||
            event.run.status === 'cancelled' ||
            event.run.status === 'failed')
        ) {
          void refreshContext(event.roomId)
        }
      }),
    )
    return () => {
      for (const off of offs) off()
    }
  }, [loadRooms, loadRoster, refreshContext, scheduleDeltaFlush])

  useEffect(
    () => () => {
      if (flushTimerRef.current !== null) window.clearTimeout(flushTimerRef.current)
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current)
      pendingDeltasRef.current.clear()
    },
    [],
  )

  // Keep the selected room valid and hydrate run states from the room list.
  useEffect(() => {
    if (!rooms) return
    if (!activeRoomId || !rooms.some((room) => room.id === activeRoomId)) {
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

  // Load messages and per-member context on room switch.
  useEffect(() => {
    pendingDeltasRef.current.clear()
    if (flushTimerRef.current !== null) {
      window.clearTimeout(flushTimerRef.current)
      flushTimerRef.current = null
    }
    setQuote(null)
    setHighlightedId(null)
    setMentionOpen(false)
    setPanelTab('members')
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
    setMessages([])
    setContext(null)
    setContextLoading(true)
    stickRef.current = true

    void unwrap(chat.listMessages(activeRoomId))
      .then((list) => {
        if (cancelled || loadSeqRef.current !== seq) return
        setMessages(list)
        setMessagesLoading(false)
        stickRef.current = true
        const pendingJump = pendingJumpRef.current
        if (pendingJump && list.some((message) => message.id === pendingJump)) {
          requestAnimationFrame(() => {
            const index = list.findIndex((message) => message.id === pendingJump)
            if (index >= 0) {
              stickRef.current = false
              virtualizerRef.current?.scrollToIndex(index, { align: 'center' })
              setHighlightedId(pendingJump)
              if (highlightTimerRef.current !== null) {
                window.clearTimeout(highlightTimerRef.current)
              }
              highlightTimerRef.current = window.setTimeout(() => {
                setHighlightedId(null)
                highlightTimerRef.current = null
              }, 2000)
              pendingJumpRef.current = null
            }
          })
        }
      })
      .catch((error: unknown) => {
        if (cancelled || loadSeqRef.current !== seq) return
        setMessagesLoading(false)
        reportIpcError(error)
      })
    void refreshContext(activeRoomId)
    return () => {
      cancelled = true
    }
  }, [activeRoomId, refreshContext])

  // Close the mention picker on outside click.
  useEffect(() => {
    if (!mentionOpen) return
    const close = (event: PointerEvent): void => {
      const target = event.target as HTMLElement | null
      if (target?.closest('[data-mention-menu]') || target?.closest('[data-composer-mention]'))
        return
      setMentionOpen(false)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [mentionOpen])

  // -------------------------------------------------------------------------
  // Virtual list + auto scroll + jump
  // -------------------------------------------------------------------------

  const virtualizer = useVirtualizer({
    count: messages.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 150,
    overscan: 6,
    getItemKey: (index) => messages[index]?.id ?? index,
  })
  const virtualizerRef = useRef(virtualizer)
  virtualizerRef.current = virtualizer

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

  const highlightMessage = useCallback((messageId: string): void => {
    setHighlightedId(messageId)
    if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current)
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedId(null)
      highlightTimerRef.current = null
    }, 2000)
  }, [])

  const jumpToMessage = useCallback(
    (messageId: string): void => {
      const index = messagesRef.current.findIndex((message) => message.id === messageId)
      if (index === -1) {
        pendingJumpRef.current = messageId
        const chat = window.marl?.chat
        const roomId = activeRoomIdRef.current
        if (chat && roomId) {
          void unwrap(chat.listMessages(roomId))
            .then((list) => {
              if (activeRoomIdRef.current !== roomId) return
              if (!list.some((message) => message.id === messageId)) {
                pendingJumpRef.current = null
                toast({ title: t('tasks.card.jumpMissing'), variant: 'error' })
                return
              }
              setMessages(list)
              const nextIndex = list.findIndex((message) => message.id === messageId)
              pendingJumpRef.current = null
              requestAnimationFrame(() => {
                stickRef.current = false
                virtualizerRef.current?.scrollToIndex(nextIndex, { align: 'center' })
                highlightMessage(messageId)
              })
            })
            .catch((error: unknown) => {
              pendingJumpRef.current = null
              reportIpcError(error)
            })
        }
        return
      }
      stickRef.current = false
      virtualizer.scrollToIndex(index, { align: 'center' })
      highlightMessage(messageId)
    },
    [highlightMessage, t, virtualizer],
  )

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------

  const selectRoom = useCallback((roomId: string): void => {
    activeRoomIdRef.current = roomId
    setActiveRoomId(roomId)
    setPanelOpen(true)
  }, [])

  const handleRoomCreated = useCallback(
    (room: TeamRoomView): void => {
      setRooms((prev) => [room, ...(prev ?? []).filter((item) => item.id !== room.id)])
      activeRoomIdRef.current = room.id
      setActiveRoomId(room.id)
      setWizardOpen(false)
      toast({ title: t('errors.roomCreated'), variant: 'success' })
    },
    [t],
  )

  const handleRoomDeleted = useCallback((roomId: string): void => {
    setSettingsOpen(false)
    setRooms((prev) => {
      const next = (prev ?? []).filter((room) => room.id !== roomId)
      if (activeRoomIdRef.current === roomId) {
        const first = next[0]?.id ?? null
        activeRoomIdRef.current = first
        setActiveRoomId(first)
      }
      return next
    })
  }, [])

  const startQuote = useCallback((message: ChatMessageView): void => {
    setQuote(message)
    setMentionOpen(false)
    window.requestAnimationFrame(() => inputRef.current?.focus())
  }, [])

  const insertMention = useCallback((member: TeamMemberView): void => {
    setInput((prev) => {
      const separator = prev && !/\s$/.test(prev) ? ' ' : ''
      return `${prev}${separator}@${member.name} `
    })
    setMentionOpen(false)
    window.requestAnimationFrame(() => inputRef.current?.focus())
  }, [])

  const handleSend = async (): Promise<void> => {
    const bridge = window.marl?.team
    if (!bridge || !activeRoomId || runState !== 'idle' || sending) return
    const content = input.trim()
    const attachmentIds = queue.attachments.map((attachment) => attachment.id)
    if (!content && attachmentIds.length === 0) return
    setSending(true)
    try {
      stickRef.current = true
      const result = await unwrap(
        bridge.send({
          roomId: activeRoomId,
          content,
          replyTo: quote?.id ?? null,
          attachmentIds,
          deepThink: thinkingEffort > 0,
          thinkingEffort,
        }),
      )
      setMessages((prev) => upsertMessage(prev, result.userMessage))
      setInput('')
      setQuote(null)
      setMentionOpen(false)
      queue.reset()
    } catch (error) {
      const handled = handleLimitIpcError(
        error,
        {
          roomId: activeRoomId,
          estimatedTokens: Math.ceil(content.length / 2),
          maxTokens: 4096,
        },
        () => void handleSend(),
      )
      if (!handled) toast({ title: describeTeamError(error, t), variant: 'error' })
    } finally {
      setSending(false)
    }
  }

  const handlePause = async (): Promise<void> => {
    const bridge = window.marl?.team
    if (!bridge || !activeRoomId) return
    try {
      await unwrap(bridge.pause(activeRoomId))
    } catch (error) {
      toast({ title: describeTeamError(error, t), variant: 'error' })
    }
  }

  const handleResume = async (): Promise<void> => {
    const bridge = window.marl?.team
    if (!bridge || !activeRoomId) return
    try {
      stickRef.current = true
      await unwrap(bridge.resume(activeRoomId))
    } catch (error) {
      toast({ title: describeTeamError(error, t), variant: 'error' })
    }
  }

  const confirmCancelRun = async (): Promise<void> => {
    const bridge = window.marl?.team
    if (!bridge || !activeRoomId) return
    try {
      await unwrap(bridge.cancel(activeRoomId))
      setCancelConfirmOpen(false)
    } catch (error) {
      toast({ title: describeTeamError(error, t), variant: 'error' })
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
      toast({ title: describeTeamError(error, t), variant: 'error' })
      throw error
    }
  }

  // Keyboard shortcuts: Esc closes mention menu / pauses or resumes; Ctrl+Shift+Backspace cancels.
  const keyHandlerRef = useRef<(event: KeyboardEvent) => void>(() => undefined)
  keyHandlerRef.current = (event: KeyboardEvent): void => {
    if (event.defaultPrevented) return
    const overlayOpen = Boolean(
      document.querySelector(
        '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"]',
      ),
    )
    if (event.key === 'Escape') {
      if (mentionOpen) {
        event.preventDefault()
        setMentionOpen(false)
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
    }
  }

  useEffect(() => {
    const listener = (event: KeyboardEvent): void => keyHandlerRef.current(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  // -------------------------------------------------------------------------
  // Derived render helpers
  // -------------------------------------------------------------------------

  const identityFor = useCallback(
    (message: ChatMessageView): ChatMessageIdentity | undefined => {
      if (message.role !== 'assistant') return undefined
      if (!message.memberId) {
        return {
          name: message.modelName ?? t('chat.positionFallback'),
          modelLabel: message.modelName ?? undefined,
        }
      }
      const inRoom = activeRoom?.members.find((member) => member.id === message.memberId) ?? null
      const base = inRoom ?? rosterById.get(message.memberId) ?? null
      if (!base) {
        return {
          name: message.modelName ?? t('chat.positionFallback'),
          modelLabel: message.modelName ?? undefined,
        }
      }
      const position = positionIdentity(base.position, tRoles, t('member.positionMissing'))
      return {
        name: base.name,
        color: base.color,
        positionLabel: position.raw ? undefined : position.label || undefined,
        positionRaw: position.raw,
        modelLabel: base.modelName || undefined,
        isSecretary: Boolean(inRoom?.isSecretary),
        secretaryLabel: t('chat.secretaryBadge'),
      }
    },
    [activeRoom, rosterById, t, tRoles],
  )

  const speakerOf = useCallback(
    (message: ChatMessageView): string => {
      if (message.role === 'user') return t('chat.you')
      if (message.memberId) {
        const member =
          activeRoom?.members.find((item) => item.id === message.memberId) ??
          rosterById.get(message.memberId)
        if (member) return member.name
      }
      return message.modelName ?? t('chat.positionFallback')
    },
    [activeRoom, rosterById, t],
  )

  const composerQuote: ComposerQuote | null = quote
    ? {
        speaker: speakerOf(quote),
        excerpt: buildExcerpt(quote.content || quote.thinking),
      }
    : null

  const secretary = activeRoom?.members.find((member) => member.isSecretary) ?? null

  return (
    <div className="flex h-full min-h-0 w-full overflow-hidden" data-team-page>
      <TeamRoomList
        rooms={rooms}
        activeRoomId={activeRoomId}
        onSelect={selectRoom}
        onNew={() => setWizardOpen(true)}
      />

      <section className="flex min-h-0 min-w-0 flex-1 flex-col">
        {!activeRoom ? (
          <div className="flex min-h-0 flex-1 items-center justify-center p-6">
            {rooms === null ? (
              <div className="w-full max-w-md space-y-3" aria-hidden="true">
                <div className="mx-auto h-12 w-12 animate-pulse rounded-full bg-muted/60" />
                <div className="mx-auto h-4 w-48 animate-pulse rounded bg-muted/60" />
                <div className="mx-auto h-3 w-64 animate-pulse rounded bg-muted/60" />
              </div>
            ) : rooms.length === 0 && rosterMembers.length === 0 ? (
              <EmptyState
                icon={Users}
                title={t('empty.noMembersTitle')}
                description={t('empty.noMembersDescription')}
                action={
                  <Button variant="prominent" onClick={() => navigate('/members')}>
                    {t('empty.goMembers')}
                  </Button>
                }
              />
            ) : rooms.length === 0 ? (
              <EmptyState
                icon={MessageSquare}
                title={t('empty.noRoomTitle')}
                description={t('empty.noRoomDescription')}
                action={
                  <Button
                    variant="prominent"
                    onClick={() => setWizardOpen(true)}
                    data-empty-new-room
                  >
                    <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
                    {t('list.new')}
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icon={MessageSquare}
                title={t('empty.noRoomTitle')}
                description={t('empty.noRoomDescription')}
              />
            )}
          </div>
        ) : (
          <>
            <header className="flex items-center gap-2 border-b border-border/60 px-4 py-3">
              <div className="min-w-0 flex-1">
                <h1 className="truncate text-title-3 font-semibold">
                  <bdi>{activeRoom.name}</bdi>
                </h1>
                <p className="truncate text-footnote text-muted-foreground">
                  {secretary
                    ? t('header.secretary', { name: secretary.name })
                    : t('list.noSecretary')}
                </p>
              </div>
              <Button
                variant="plain"
                size="icon"
                onClick={() => setSettingsOpen(true)}
                aria-label={t('header.settings')}
                title={t('header.settings')}
                data-open-settings
              >
                <Settings size={16} strokeWidth={1.6} aria-hidden="true" />
              </Button>
            </header>

            <div
              ref={scrollRef}
              onScroll={handleScroll}
              className="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-2 sm:px-6"
              data-team-scroll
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
                    if (message.role === 'task_card') {
                      const lines = message.content.split('\n')
                      const taskIdLine = lines.find((line) => line.startsWith('marl-task-id:'))
                      const proactiveTaskId = taskIdLine?.slice('marl-task-id:'.length) ?? ''
                      const visible = lines.filter((line) => !line.startsWith('marl-task-id:'))
                      const [firstLine, ...rest] = visible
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
                          <div
                            data-task-card-message
                            data-message-id={message.id}
                            className="mx-auto w-full max-w-3xl rounded-2xl border border-primary/40 bg-primary/5 px-4 py-2.5"
                          >
                            <div className="flex items-center gap-2 text-footnote font-medium">
                              <ListChecks size={14} strokeWidth={1.5} aria-hidden="true" />
                              <bdi>{firstLine}</bdi>
                              {proactiveTaskId ? (
                                <Button
                                  variant="plain"
                                  size="sm"
                                  className="ml-auto"
                                  data-proactive-undo={proactiveTaskId}
                                  onClick={() => {
                                    const proactiveBridge = window.marl?.proactive
                                    if (!proactiveBridge) return
                                    void unwrap(proactiveBridge.remove(proactiveTaskId))
                                      .then(() => {
                                        toast({
                                          title: tTasks('attached.undone'),
                                          variant: 'success',
                                        })
                                      })
                                      .catch((error) => reportIpcError(error))
                                  }}
                                >
                                  {tTasks('attached.undo')}
                                </Button>
                              ) : null}
                            </div>
                            {rest.length ? (
                              <p className="mt-1 whitespace-pre-wrap text-footnote text-muted-foreground">
                                {rest.join('\n')}
                              </p>
                            ) : null}
                          </div>
                        </div>
                      )
                    }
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
                          highlighted={highlightedId === message.id}
                          currency={currency}
                          fxRate={fxRate}
                          locale={i18n.language}
                          identity={identityFor(message)}
                          onJumpTo={jumpToMessage}
                          onQuote={startQuote}
                          onDelete={setDeleteMessageTarget}
                          onContextMenu={() => undefined}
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
            <div className="relative mx-auto w-full max-w-3xl px-4 pb-4 sm:px-6">
              {mentionOpen ? (
                <div
                  role="listbox"
                  aria-label={t('chat.mentionTitle')}
                  data-mention-menu
                  className="absolute inset-x-4 bottom-full z-20 mb-2 max-h-56 overflow-y-auto rounded-xl p-1.5 glass-popover sm:inset-x-6"
                >
                  {activeRoom.members.length === 0 ? (
                    <p className="px-2 py-1.5 text-footnote text-muted-foreground">
                      {t('chat.mentionEmpty')}
                    </p>
                  ) : (
                    activeRoom.members.map((member) => {
                      const identity = positionIdentity(
                        member.position,
                        tRoles,
                        t('member.positionMissing'),
                      )
                      return (
                        <button
                          key={member.id}
                          type="button"
                          role="option"
                          aria-selected={false}
                          data-mention-option={member.id}
                          data-mention-name={member.name}
                          onClick={() => insertMention(member)}
                          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-footnote transition-colors outline-none hover:bg-accent focus-visible:bg-accent"
                        >
                          <Avatar name={member.name} color={member.color} size="sm" />
                          <span className="min-w-0 max-w-40 truncate font-medium">
                            <bdi>{member.name}</bdi>
                          </span>
                          <Badge
                            variant="secondary"
                            className="max-w-32 min-w-0"
                            title={identity.raw ?? identity.label}
                          >
                            {identity.raw ? (
                              <bdi className="truncate">{identity.raw}</bdi>
                            ) : (
                              identity.label
                            )}
                          </Badge>
                          {member.isSecretary ? (
                            <Badge variant="warning">{t('chat.secretaryBadge')}</Badge>
                          ) : null}
                        </button>
                      )
                    })
                  )}
                </div>
              ) : null}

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
                placeholder={t('chat.placeholder')}
                onMention={() => setMentionOpen((open) => !open)}
                mentionActive={mentionOpen}
                attachments={queue.attachments}
                attachmentRejects={queue.rejected}
                attachmentBusy={queue.busy}
                modelSupportsImages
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
                onOpenSettings={() => setConversationSettingsOpen(true)}
                footer={
                  <div className="flex flex-col gap-0.5">
                    <TeamContextMeter usage={context} loading={contextLoading} className="mt-1.5" />
                    <TeamUsageMeter usage={context} limit={limit} loading={contextLoading} />
                  </div>
                }
              />
            </div>
          </>
        )}
      </section>

      {panelOpen && activeRoom ? (
        <aside
          className="flex w-80 shrink-0 flex-col border-s border-border/60 bg-card/40"
          data-team-panel
          data-panel-tab={panelTab}
        >
          <header className="flex items-center gap-1 border-b border-border/60 px-3 py-2">
            <div className="flex items-center gap-1" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={panelTab === 'members'}
                data-panel-tab="members"
                onClick={() => setPanelTab('members')}
                className={
                  panelTab === 'members'
                    ? 'rounded-lg bg-accent px-2.5 py-1 text-footnote font-medium text-accent-foreground'
                    : 'rounded-lg px-2.5 py-1 text-footnote text-muted-foreground hover:bg-accent/60'
                }
              >
                {t('header.members')} ({activeRoom.members.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={panelTab === 'tasks'}
                data-panel-tab="tasks"
                onClick={() => setPanelTab('tasks')}
                className={
                  panelTab === 'tasks'
                    ? 'rounded-lg bg-accent px-2.5 py-1 text-footnote font-medium text-accent-foreground'
                    : 'rounded-lg px-2.5 py-1 text-footnote text-muted-foreground hover:bg-accent/60'
                }
              >
                {t('header.tasks')}
              </button>
            </div>
            <Button
              variant="plain"
              size="icon"
              className="ms-auto"
              onClick={() => setPanelOpen(false)}
              aria-label={t('header.collapsePanel')}
              title={t('header.collapsePanel')}
              data-collapse-panel
            >
              <PanelRightClose size={16} strokeWidth={1.6} aria-hidden="true" />
            </Button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {panelTab === 'members' ? (
              <TeamMembersPanel room={activeRoom} context={context?.members ?? null} />
            ) : (
              <TeamTaskBoard room={activeRoom} onJumpToMessage={jumpToMessage} />
            )}
          </div>
        </aside>
      ) : null}

      <TeamWizardDialog
        open={wizardOpen}
        members={rosterMembers}
        onClose={() => setWizardOpen(false)}
        onCreated={handleRoomCreated}
      />

      {settingsOpen && activeRoom ? (
        <TeamSettingsDialog
          open
          room={activeRoom}
          allMembers={rosterMembers}
          onClose={() => setSettingsOpen(false)}
          onDeleted={handleRoomDeleted}
        />
      ) : null}

      {conversationSettingsOpen && activeRoom ? (
        <ConversationSettingsDialog
          open
          roomId={activeRoom.id}
          roomName={activeRoom.name}
          settings={activeRoom.settings}
          onClose={() => setConversationSettingsOpen(false)}
          onUpdated={(next: ConversationSettings) => {
            updateRoomSettings(activeRoom.id, next)
          }}
        />
      ) : null}

      <ConfirmDialog
        open={cancelConfirmOpen}
        onOpenChange={setCancelConfirmOpen}
        title={tChat('composer.cancelTitle')}
        description={tChat('composer.cancelDescription')}
        confirmLabel={tChat('composer.cancelConfirm')}
        variant="destructive"
        onConfirm={confirmCancelRun}
      />

      <ConfirmDialog
        open={deleteMessageTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteMessageTarget(null)
        }}
        title={tChat('message.deleteTitle')}
        description={tChat('message.deleteDescription')}
        confirmLabel={tChat('message.deleteConfirm')}
        variant="destructive"
        onConfirm={confirmDeleteMessage}
      />
    </div>
  )
}
