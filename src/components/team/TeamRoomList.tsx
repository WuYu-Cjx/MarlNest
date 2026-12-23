import { useTranslation } from 'react-i18next'
import { Loader2, Plus } from 'lucide-react'
import type { TeamRoomView } from '@shared/team'
import { Button } from '@/components/ui'
import { cn } from '@/lib/utils'

export interface TeamRoomListProps {
  rooms: TeamRoomView[] | null
  activeRoomId: string | null
  onSelect: (roomId: string) => void
  onNew: () => void
}

/** Left column of the team page: all team rooms plus the wizard entry (S35–S36). */
export function TeamRoomList({ rooms, activeRoomId, onSelect, onNew }: TeamRoomListProps) {
  const { t } = useTranslation('team')
  return (
    <aside
      className="flex w-60 shrink-0 flex-col border-e border-border/60 bg-card/40"
      data-team-room-list
    >
      <header className="flex items-center justify-between gap-2 px-3 py-2.5">
        <h2 className="text-footnote font-semibold text-foreground">{t('list.title')}</h2>
        <Button
          variant="plain"
          size="icon"
          onClick={onNew}
          aria-label={t('list.new')}
          title={t('list.new')}
          data-new-room
        >
          <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
        </Button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {rooms === null ? (
          <div className="flex flex-col gap-2" aria-hidden="true">
            <div className="h-14 w-full animate-pulse rounded-xl bg-muted/60" />
            <div className="h-14 w-full animate-pulse rounded-xl bg-muted/60" />
            <div className="h-14 w-full animate-pulse rounded-xl bg-muted/60" />
          </div>
        ) : rooms.length === 0 ? (
          <div className="px-2 py-6 text-center text-footnote text-muted-foreground">
            <p className="font-medium text-foreground">{t('list.empty')}</p>
            <p className="mt-1 leading-relaxed">{t('list.emptyHint')}</p>
          </div>
        ) : (
          <ul className="flex flex-col gap-1">
            {rooms.map((room) => {
              const active = room.id === activeRoomId
              const secretary = room.members.find((member) => member.isSecretary) ?? null
              return (
                <li key={room.id}>
                  <button
                    type="button"
                    data-team-room
                    data-room-id={room.id}
                    data-room-name={room.name}
                    data-active={active ? 'true' : undefined}
                    onClick={() => onSelect(room.id)}
                    className={cn(
                      'flex w-full flex-col gap-0.5 rounded-xl px-2.5 py-2 text-start transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                      active ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60',
                    )}
                  >
                    <span className="flex items-center gap-1.5">
                      <span className="min-w-0 flex-1 truncate text-footnote font-medium">
                        <bdi>{room.name}</bdi>
                      </span>
                      {room.run?.status === 'running' ? (
                        <span
                          className="flex shrink-0 items-center gap-1 text-caption text-muted-foreground"
                          data-room-running
                        >
                          <Loader2
                            size={11}
                            strokeWidth={2}
                            className="animate-spin"
                            aria-hidden="true"
                          />
                          {t('list.running')}
                        </span>
                      ) : room.run?.status === 'paused' ? (
                        <span className="shrink-0 text-caption text-warning" data-room-paused>
                          {t('list.paused')}
                        </span>
                      ) : null}
                    </span>
                    <span className="truncate text-caption text-muted-foreground">
                      {secretary
                        ? t('list.secretary', { name: secretary.name })
                        : t('list.noSecretary')}
                    </span>
                    <span className="flex items-center gap-2 text-caption text-muted-foreground">
                      <span className="min-w-0 flex-1 truncate">
                        {room.lastPreview || t('list.messages', { count: room.messageCount })}
                      </span>
                      {room.lastPreview ? (
                        <span className="shrink-0 tabular-nums" data-room-message-count>
                          {room.messageCount}
                        </span>
                      ) : null}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </aside>
  )
}
