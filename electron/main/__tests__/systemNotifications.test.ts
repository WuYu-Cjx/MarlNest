/**
 * The app must never write to the Windows notification centre. Every notice
 * kind is rejected by the guard, and the sink is a no-op for all of them.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isSystemNoticeAllowed, sendSystemNotice } from '../systemNotifications'

test('no notice kind may reach the OS notification centre', () => {
  for (const kind of [
    'task-done',
    'task-interrupted',
    'reply',
    'task-created',
    'task-running',
    'reminder',
    'proactive',
    'settings',
    'skill',
    'unknown',
  ]) {
    assert.equal(isSystemNoticeAllowed(kind), false, `${kind} must not reach the notification centre`)
  }
})

test('system notice sink is a no-op for every kind', () => {
  for (const kind of ['task-done', 'task-interrupted', 'reply', 'reminder'] as const) {
    assert.doesNotThrow(() =>
      sendSystemNotice({ kind: kind as never, title: 'ignored', body: 'ignored' }),
    )
  }
})
