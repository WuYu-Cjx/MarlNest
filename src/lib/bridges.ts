import type { AttachmentsBridge, SettingsBridge, ThemeBridge } from '@shared/ipc'

/**
 * Shared renderer accessors that work in both the main window and the
 * floating mini window. The floating preload exposes a deliberately narrow
 * bridge, so never reach for `window.marl` from shared hooks/components.
 */
export function settingsBridge(): SettingsBridge | undefined {
  return window.marl?.settings ?? window.marlFloating?.settings
}

export function themeBridge(): ThemeBridge | undefined {
  return window.marl?.theme ?? window.marlFloating?.theme
}

export function attachmentsBridge(): AttachmentsBridge | undefined {
  return window.marl?.attachments ?? window.marlFloating?.attachments
}
