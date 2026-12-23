import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Ellipsis, MessageSquarePlus, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import type { DirectRoomView } from '@shared/chat'
import type { MemberView } from '@shared/roster'
import {
  Avatar,
  Badge,
  Button,
  Dropdown,
  DropdownContent,
  DropdownItem,
  DropdownTrigger,
  Input,
} from '@/components/ui'
import { positionIdentity } from '@/lib/roster'
import { cn } from '@/lib/utils'

export interface ChatSessionListProps {
  rooms: DirectRoomView[] | null
  activeRoomId: string | null
  onSelect: (roomId: string) => void
  onNew: () => void
  onRename: (room: DirectRoomView) => void
  onDelete: (room: DirectRoomView) => void
  /** Roster members: one private chat (DM) per member. */
  members?: MemberView[] | null
  onDmMember?: (memberId: string) => void
  dmingMemberId?: string | null
  /** Open the roster / position manager. */
  onManageMembers?: () => void
}

/** Left pane of direct chat: DM sessions per member + the member roster. */
export function ChatSessionList({
  rooms,
  activeRoomId,
  onSelect,
  onNew,
  onRename,
  onDelete,
  members,
  onDmMember,
  dmingMemberId,
  onManageMembers,
}: ChatSessionListProps) {
  const { t } = useTranslation('chat')
  const { t: tRoles } = useTranslation('roles')
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState<'dms' | 'members'>(() => (rooms && rooms.length === 0 ? 'members' : 'dms'))
  const needle = query.trim().toLowerCase()

  const filtered = useMemo(() => {
    if (!rooms) return []
    if (!needle) return rooms
    return rooms.filter((room) => {
      const haystack = `${room.name} ${room.memberName ?? ''} ${room.modelName ?? ''} ${room.lastPreview}`.toLowerCase()
      return haystack.includes(needle)
    })
  }, [rooms, needle])

  const filteredMembers = useMemo(() => {
    const list = members ?? []
    if (!needle) return list
    return list.filter((member) => {
      const identity = positionIdentity(member.position, tRoles)
      const haystack = `${member.name} ${identity.raw ?? identity.label} ${member.modelName}`.toLowerCase()
      return haystack.includes(needle)
    })
  }, [members, needle, tRoles])

  const roomByMember = useMemo(() => {
    const map = new Map<string, DirectRoomView>()
    for (const room of rooms ?? []) {
      if (room.memberId) map.set(room.memberId, room)
    }
    return map
  }, [rooms])

  return (
    <aside
      className="flex w-64 shrink-0 flex-col border-e border-border bg-card/30"
      aria-label={t('sessions.title')}
      data-session-list
    >
      <div className="flex items-center gap-1 px-2 pt-2" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'dms'}
          data-session-tab="dms"
          onClick={() => setTab('dms')}
          className={cn(
            'flex-1 rounded-lg px-2 py-1.5 text-footnote font-medium transition-colors',
            tab === 'dms'
              ? 'bg-accent text-accent-foreground'
              : 'text-muted-foreground hover:bg-accent/50',
          )}
        >
          {t('sessions.tabDms')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'members'}
          data-session-tab="members"
          onClick={() => setTab('members')}
          className={cn(
            'flex-1 rounded-lg px-2 py-1.5 text-footnote font-medium transition-colors',
            tab === 'members'
              ? 'bg-accent text-accent-foreground'
              : 'text-muted-foreground hover:bg-accent/50',
          )}
        >
          {t('sessions.tabMembers')}
          {members ? ` (${members.length})` : ''}
        </button>
      </div>

      <div className="flex items-center gap-2 p-3">
        <div className="relative min-w-0 flex-1">
          <Search
            size={14}
            strokeWidth={1.75}
            className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('sessions.search')}
            aria-label={t('sessions.search')}
            className="h-control-sm ps-8 text-footnote"
          />
        </div>
        {tab === 'dms' ? (
          <Button
            variant="glass"
            size="icon"
            onClick={onNew}
            aria-label={t('sessions.new')}
            title={`${t('sessions.new')} (Ctrl + N)`}
            data-new-chat
          >
            <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
          </Button>
        ) : null}
      </div>

      {tab === 'dms' ? (
        rooms === null ? (
          <div className="flex flex-col gap-2 px-3 py-1" aria-hidden="true">
            {[0, 1, 2].map((key) => (
              <div key={key} className="h-12 animate-pulse rounded-xl bg-muted/60" />
            ))}
          </div>
        ) : rooms.length === 0 ? (
          <p className="px-4 py-6 text-center text-footnote text-muted-foreground">
            {t('sessions.empty')}
          </p>
        ) : filtered.length === 0 ? (
          <p className="px-4 py-6 text-center text-footnote text-muted-foreground">
            {t('sessions.searchEmpty')}
          </p>
        ) : (
          <ul className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-3">
            {filtered.map((room) => {
              const active = room.id === activeRoomId
              const runBadge = room.run
                ? {
                    label:
                      room.run.status === 'running'
                        ? t('sessions.status.running')
                        : room.run.status === 'paused_limit'
                          ? t('sessions.status.paused_limit')
                          : t('sessions.status.paused'),
                    variant:
                      room.run.status === 'running' ? ('default' as const) : ('warning' as const),
                  }
                : null
              return (
                <li key={room.id} className="group relative">
                  <button
                    type="button"
                    onClick={() => onSelect(room.id)}
                    aria-current={active ? 'true' : undefined}
                    data-room-id={room.id}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-xl px-2 py-2 pe-8 text-start outline-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                      active ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60',
                    )}
                  >
                    <Avatar name={room.memberName ?? room.name} size="sm" />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="flex items-center gap-1.5">
                        <span className="min-w-0 flex-1 truncate text-callout font-medium">
                          <bdi>{room.name}</bdi>
                        </span>
                        {runBadge ? (
                          <Badge
                            variant={runBadge.variant}
                            className="shrink-0 px-1.5 py-0 text-caption"
                          >
                            {runBadge.label}
                          </Badge>
                        ) : null}
                      </span>
                      <span className="truncate text-footnote text-muted-foreground">
                        {room.lastPreview || room.modelName || ''}
                      </span>
                    </span>
                  </button>
                  <div
                    className="absolute end-1 top-1.5"
                    onClick={(event) => event.stopPropagation()}
                    onPointerDown={(event) => event.stopPropagation()}
                  >
                    <Dropdown>
                      <DropdownTrigger asChild>
                        <button
                          type="button"
                          aria-label={t('sessions.more')}
                          title={t('sessions.more')}
                          className="inline-flex size-7 items-center justify-center rounded-full text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-[state=open]:bg-accent data-[state=open]:opacity-100 data-[state=open]:text-foreground"
                        >
                          <Ellipsis size={14} strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      </DropdownTrigger>
                      <DropdownContent align="end">
                        <DropdownItem
                          icon={<Pencil size={14} strokeWidth={1.5} />}
                          onSelect={() => onRename(room)}
                        >
                          {t('sessions.rename')}
                        </DropdownItem>
                        <DropdownItem
                          icon={<Trash2 size={14} strokeWidth={1.5} />}
                          destructive
                          onSelect={() => onDelete(room)}
                        >
                          {t('sessions.delete')}
                        </DropdownItem>
                      </DropdownContent>
                    </Dropdown>
                  </div>
                </li>
              )
            })}
          </ul>
        )
      ) : (
        <>
          {members === null || members === undefined ? (
            <div className="flex flex-col gap-2 px-3 py-1" aria-hidden="true">
              {[0, 1, 2].map((key) => (
                <div key={key} className="h-12 animate-pulse rounded-xl bg-muted/60" />
              ))}
            </div>
          ) : members.length === 0 ? (
            <p className="px-4 py-6 text-center text-footnote text-muted-foreground">
              {t('sessions.membersEmpty')}
            </p>
          ) : filteredMembers.length === 0 ? (
            <p className="px-4 py-6 text-center text-footnote text-muted-foreground">
              {t('sessions.searchEmpty')}
            </p>
          ) : (
            <ul className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-3" data-member-dm-list>
              {filteredMembers.map((member) => {
                const identity = positionIdentity(member.position, tRoles)
                const room = roomByMember.get(member.id)
                const active = room?.id === activeRoomId
                const busy = dmingMemberId === member.id
                return (
                  <li key={member.id}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onDmMember?.(member.id)}
                      data-dm-member={member.id}
                      aria-current={active ? 'true' : undefined}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-xl px-2 py-2 text-start outline-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60',
                        active ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60',
                      )}
                    >
                      <Avatar name={member.name} color={member.color} size="sm" />
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="truncate text-callout font-medium">
                          <bdi>{member.name}</bdi>
                        </span>
                        <span className="truncate text-footnote text-muted-foreground">
                          <bdi>{identity.raw ?? identity.label}</bdi>
                        </span>
                      </span>
                      <MessageSquarePlus
                        size={14}
                        strokeWidth={1.6}
                        className="shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          {onManageMembers ? (
            <div className="border-t border-border/60 p-2">
              <Button
                variant="glass"
                size="sm"
                className="w-full"
                onClick={onManageMembers}
                data-manage-members
              >
                {t('sessions.manageMembers')}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </aside>
  )
}
