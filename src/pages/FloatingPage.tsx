import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { AppWindow, MessageSquare, Settings2, UsersRound, type LucideIcon } from 'lucide-react'
import type { DirectRoomView } from '@shared/chat'
import type { TeamRoomView } from '@shared/team'
import { FLOATING_MIN_WIDTH } from '@shared/floating'
import { Button, Input, Select, Switch } from '@/components/ui'
import { useSetting } from '@/hooks/useSetting'
import { reportIpcError, unwrap } from '@/lib/ipc'

function Row({
  label,
  hint,
  control,
  testId,
}: {
  label: string
  hint?: string
  control: ReactNode
  testId?: string
}) {
  return (
    <div
      className="flex flex-col gap-3 border-t border-border py-4 first:border-t-0 sm:flex-row sm:items-center sm:justify-between sm:gap-8"
      data-floating-row={testId}
    >
      <div className="min-w-0">
        <div className="text-body font-medium text-foreground">{label}</div>
        {hint ? (
          <p className="mt-0.5 text-callout leading-relaxed text-muted-foreground">{hint}</p>
        ) : null}
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  )
}

function Section({
  title,
  icon: Icon,
  children,
}: {
  title: string
  icon: LucideIcon
  children: ReactNode
}) {
  const headingId = `floating-section-${title.replace(/\s+/g, '-')}`
  return (
    <section
      className="rounded-2xl border border-border bg-card text-card-foreground"
      aria-labelledby={headingId}
    >
      <header className="flex items-center gap-2 px-5 pt-4 pb-1">
        <Icon size={16} strokeWidth={1.5} className="text-muted-foreground" aria-hidden="true" />
        <h2 id={headingId} className="text-headline font-semibold">
          {title}
        </h2>
      </header>
      <div className="flex flex-col px-5 pb-2">{children}</div>
    </section>
  )
}

/** S53: floating-window settings, written straight through `useSetting`. */
export default function FloatingPage() {
  const { t } = useTranslation('floating')
  const { value: enabled, set: setEnabled } = useSetting('floatingEnabled')
  const { value: showUsage, set: setShowUsage } = useSetting('floatingShowUsage')
  const { value: showCurrentRoom, set: setShowCurrentRoom } = useSetting('floatingShowCurrentRoom')
  const { value: showChat, set: setShowChat } = useSetting('floatingShowChat')
  const { value: alwaysOnTop, set: setAlwaysOnTop } = useSetting('floatingAlwaysOnTop')
  const { value: opacity, set: setOpacity } = useSetting('floatingOpacity')
  const { value: width, set: setWidth } = useSetting('floatingWidth')
  const { value: snapEdges, set: setSnapEdges } = useSetting('floatingSnapEdges')
  const { value: followMainHidden, set: setFollowMainHidden } = useSetting(
    'floatingFollowMainHidden',
  )
  const { value: roomKey, set: setRoomKey } = useSetting('floatingChatRoomId')
  const { value: targetId, set: setTargetId } = useSetting('floatingChatTargetId')

  const [directRooms, setDirectRooms] = useState<DirectRoomView[]>([])
  const [teamRooms, setTeamRooms] = useState<TeamRoomView[]>([])

  const loadRooms = useCallback(async (): Promise<void> => {
    const bridge = window.marl
    if (!bridge) return
    try {
      const [direct, teams] = await Promise.all([
        unwrap(bridge.rooms.listDirect()),
        unwrap(bridge.team.listRooms()),
      ])
      setDirectRooms(direct)
      setTeamRooms(teams)
    } catch (error) {
      reportIpcError(error)
    }
  }, [])

  useEffect(() => {
    void loadRooms()
    const offRooms = window.marl?.rooms.onChanged(() => void loadRooms())
    const offTeams = window.marl?.team.onChanged(() => void loadRooms())
    return () => {
      offRooms?.()
      offTeams?.()
    }
  }, [loadRooms])

  const roomOptions = useMemo(
    () => [
      { value: '', label: t('notSelected') },
      ...directRooms.map((room) => ({ value: `direct:${room.id}`, label: room.name })),
      ...teamRooms.map((room) => ({ value: `team:${room.id}`, label: room.name })),
    ],
    [directRooms, teamRooms, t],
  )

  const selectedTeam = useMemo(() => {
    if (!roomKey?.startsWith('team:')) return null
    return teamRooms.find((room) => room.id === roomKey.slice(5)) ?? null
  }, [roomKey, teamRooms])

  const targetOptions = useMemo(
    () => [
      { value: '', label: t('notSelected') },
      ...(selectedTeam?.members.map((member) => ({
        value: member.id,
        label: member.name,
      })) ?? []),
    ],
    [selectedTeam, t],
  )

  const isEnabled = enabled === '1'
  const numericOpacity = Number(opacity)
  const opacityPercent = Number.isFinite(numericOpacity) ? Math.round(numericOpacity * 100) : 100
  const numericWidth = Number(width)

  const act = async (action: Promise<unknown>): Promise<void> => {
    try {
      await action
    } catch (error) {
      reportIpcError(error)
    }
  }

  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto p-6" data-floating-page>
      <header className="flex flex-col gap-1">
        <h1 className="text-title font-semibold text-foreground">{t('title')}</h1>
        <p className="text-body text-muted-foreground">{t('subtitle')}</p>
      </header>

      <Section title={t('enable')} icon={AppWindow}>
        <Row
          label={t('enable')}
          hint={t('enableHint')}
          control={
            <Switch
              checked={isEnabled}
              onCheckedChange={(checked) => setEnabled(checked ? '1' : '0')}
              aria-label={t('enable')}
              data-floating-enabled
            />
          }
          testId="enable"
        />
        <Row
          label={t('actions')}
          control={
            <div className="flex flex-wrap gap-2">
              <Button
                variant="prominent"
                size="sm"
                onClick={() => void act(window.marl.floating.show())}
                data-floating-open
              >
                {t('open')}
              </Button>
              <Button
                variant="glass"
                size="sm"
                onClick={() => void act(window.marl.floating.hide())}
                data-floating-close
              >
                {t('close')}
              </Button>
              <Button
                variant="plain"
                size="sm"
                onClick={() => void act(window.marl.floating.focusMain())}
                data-floating-focus-main
              >
                {t('focusMain')}
              </Button>
            </div>
          }
          testId="actions"
        />
      </Section>

      <Section title={t('display')} icon={MessageSquare}>
        <Row
          label={t('showUsage')}
          control={
            <Switch
              checked={showUsage !== '0'}
              onCheckedChange={(checked) => setShowUsage(checked ? '1' : '0')}
              aria-label={t('showUsage')}
              data-floating-show-usage
            />
          }
          testId="showUsage"
        />
        <Row
          label={t('showCurrentRoom')}
          control={
            <Switch
              checked={showCurrentRoom !== '0'}
              onCheckedChange={(checked) => setShowCurrentRoom(checked ? '1' : '0')}
              aria-label={t('showCurrentRoom')}
              data-floating-show-current
            />
          }
          testId="showCurrentRoom"
        />
        <Row
          label={t('showChat')}
          control={
            <Switch
              checked={showChat !== '0'}
              onCheckedChange={(checked) => setShowChat(checked ? '1' : '0')}
              aria-label={t('showChat')}
              data-floating-show-chat
            />
          }
          testId="showChat"
        />
      </Section>

      <Section title={t('window')} icon={Settings2}>
        <Row
          label={t('alwaysOnTop')}
          control={
            <Switch
              checked={alwaysOnTop !== '0'}
              onCheckedChange={(checked) => setAlwaysOnTop(checked ? '1' : '0')}
              aria-label={t('alwaysOnTop')}
              data-floating-always-on-top
            />
          }
          testId="alwaysOnTop"
        />
        <Row
          label={t('opacity')}
          control={
            <Input
              type="number"
              min={30}
              max={100}
              step={5}
              value={String(opacityPercent)}
              aria-label={t('opacity')}
              data-floating-opacity
              className="w-28"
              onChange={(event) => {
                const value = Number(event.target.value)
                if (Number.isFinite(value))
                  setOpacity((Math.min(100, Math.max(30, value)) / 100).toFixed(2))
              }}
            />
          }
          testId="opacity"
        />
        <Row
          label={t('width')}
          control={
            <Input
              type="number"
              min={FLOATING_MIN_WIDTH}
              max={1200}
              step={10}
              value={String(Number.isFinite(numericWidth) ? numericWidth : 320)}
              aria-label={t('width')}
              data-floating-width
              className="w-28"
              onChange={(event) => {
                const value = Number(event.target.value)
                if (Number.isFinite(value))
                  setWidth(String(Math.min(1200, Math.max(FLOATING_MIN_WIDTH, value))))
              }}
            />
          }
          testId="width"
        />
        <Row
          label={t('snapEdges')}
          control={
            <Switch
              checked={snapEdges !== '0'}
              onCheckedChange={(checked) => setSnapEdges(checked ? '1' : '0')}
              aria-label={t('snapEdges')}
              data-floating-snap
            />
          }
          testId="snapEdges"
        />
        <Row
          label={t('followMainHidden')}
          control={
            <Switch
              checked={followMainHidden === '1'}
              onCheckedChange={(checked) => setFollowMainHidden(checked ? '1' : '0')}
              aria-label={t('followMainHidden')}
              data-floating-follow-main
            />
          }
          testId="followMainHidden"
        />
      </Section>

      <Section title={t('chatTarget')} icon={UsersRound}>
        <Row
          label={t('room')}
          control={
            <Select
              value={roomKey ?? ''}
              onValueChange={(value) => {
                setRoomKey(value)
                setTargetId('')
              }}
              options={roomOptions}
              placeholder={t('mini.selectRoom')}
              aria-label={t('room')}
              className="w-56"
            />
          }
          testId="room"
        />
        <Row
          label={t('target')}
          hint={selectedTeam ? undefined : t('singleNoTarget')}
          control={
            <Select
              value={targetId ?? ''}
              onValueChange={setTargetId}
              options={targetOptions}
              placeholder={t('notSelected')}
              aria-label={t('target')}
              disabled={!selectedTeam}
              className="w-56"
            />
          }
          testId="target"
        />
        <p className="py-3 text-footnote text-muted-foreground">{t('preview')}</p>
      </Section>
    </div>
  )
}
