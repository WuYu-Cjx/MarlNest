/**
 * OS notification sink — disabled by product decision.
 *
 * The app must never write to the Windows notification centre. All callers
 * still funnel through `sendSystemNotice` so this stays the single place that
 * controls OS notifications; it now deliberately does nothing.
 *
 * `isSystemNoticeAllowed` is kept as the public guard for callers that check
 * before doing expensive work. It always returns false.
 */
export type SystemNoticeKind = 'task-done' | 'task-interrupted' | 'reply'

export interface SystemNotice {
  kind: SystemNoticeKind
  title: string
  body: string
}

/** No event is allowed to reach the OS notification centre. */
export function isSystemNoticeAllowed(_kind: string): boolean {
  return false
}

/** No-op: notifications to Windows are disabled. */
export function sendSystemNotice(_notice: SystemNotice): void {
  return
}
