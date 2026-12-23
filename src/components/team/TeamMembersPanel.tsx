import { useTranslation } from 'react-i18next'
import { Crown } from 'lucide-react'
import type { TeamRoomView } from '@shared/team'
import type { TeamMemberContext } from '@shared/team'
import { Avatar, Badge } from '@/components/ui'
import { MemberUsageLine } from './MemberUsageLine'
import { positionIdentity } from '@/lib/roster'

export interface TeamMembersPanelProps {
  room: TeamRoomView
  /** Per-member context usage, null when not yet loaded. */
  context: TeamMemberContext[] | null
}

/** Right-drawer member list for the active team room (S36/S37). */
export function TeamMembersPanel({ room, context }: TeamMembersPanelProps) {
  const { t } = useTranslation('team')
  const { t: tRoles } = useTranslation('roles')
  return (
    <ul className="flex flex-col gap-1.5" data-team-members-panel>
      {room.members.map((member) => {
        const identity = positionIdentity(member.position, tRoles, t('member.positionMissing'))
        const usage = context?.find((item) => item.memberId === member.id) ?? null
        return (
          <li
            key={member.id}
            className="flex flex-col gap-1 rounded-xl border border-border bg-card px-2.5 py-2"
            data-room-member={member.id}
            data-room-member-secretary={member.isSecretary ? 'true' : undefined}
            data-room-member-name={member.name}
          >
            <div className="flex items-center gap-2">
              <Avatar name={member.name} color={member.color} size="md" />
              <span className="max-w-36 min-w-0 flex-1 truncate text-footnote font-medium">
                <bdi>{member.name}</bdi>
              </span>
              {member.isSecretary ? (
                <Badge variant="warning" data-room-member-secretary-badge>
                  <Crown size={11} strokeWidth={1.75} aria-hidden="true" />
                  {t('chat.secretaryBadge')}
                </Badge>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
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
            </div>
            {usage ? (
              <MemberUsageLine
                ctxWindow={usage.ctxWindow}
                usedTokens={usage.usedTokens}
                percent={usage.percent}
                estimated={usage.estimated}
                className="mt-0.5"
              />
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}
