import { registerAppIpc } from './app'
import { registerAttachmentIpc } from './attachments'
import { registerChatIpc } from './chat'
import { registerConversationIpc } from './conversation'
import { registerDashboardIpc } from './dashboard'
import { registerFloatingIpc } from './floating'
import { registerMemoryIpc } from './memory'
import { registerProactiveIpc } from './proactive'
import { registerDataIpc } from './data'
import { registerProviderIpc } from './providers'
import { registerRosterIpc } from './roster'
import { registerSettingsIpc } from './settings'
import { registerSkillIpc } from './skills'
import { registerSystemIpc } from './system'
import { registerTeamIpc } from './team'
import { registerThemeIpc } from './theme'

/**
 * Registers every whitelisted invoke channel. Channels not registered here
 * cannot be reached from the renderer: preload only exposes the typed
 * `window.marl.*` methods and Electron rejects invokes without a handler.
 */
export function registerIpc(): void {
  registerThemeIpc()
  registerSettingsIpc()
  registerSystemIpc()
  registerAppIpc()
  registerProviderIpc()
  registerChatIpc()
  registerConversationIpc()
  registerAttachmentIpc()
  registerRosterIpc()
  registerTeamIpc()
  registerMemoryIpc()
  registerSkillIpc()
  registerDashboardIpc()
  registerProactiveIpc()
  registerDataIpc()
  registerFloatingIpc()
}

export { currentSystemTheme } from './theme'
