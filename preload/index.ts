import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import {
  IPC_CHANNELS,
  type AgentBridge,
  type AppBridge,
  type AppInfo,
  type AttachmentsBridge,
  type AttachmentsChangeEvent,
  type BrowserInfo,
  type ChatBridge,
  type ConversationBridge,
  type DashboardBridge,
  type DataBridge,
  type FloatingBridge,
  type FloatingWindowBridge,
  type GetBrowsersOptions,
  type IpcResult,
  type LlmBridge,
  type MarlBridge,
  type MemoryBridge,
  type ModelsBridge,
  type OpenExternalResult,
  type ProactiveBridge,
  type ProvidersBridge,
  type RosterBridge,
  type RoomsBridge,
  type SettingsBridge,
  type SettingsChange,
  type SkillsBridge,
  type SystemBridge,
  type TasksBridge,
  type TeamBridge,
  type ThemeBridge,
  type UsageBridge,
  type WindowChromeBridge,
} from '@shared/ipc'
import type {
  ChatDeltaEvent,
  ChatMessageEvent,
  ChatMessageRemovedEvent,
  ChatMessageView,
  ChatSendInput,
  ChatSendResult,
  ContextUsage,
  DirectRoomCreateInput,
  DirectRoomView,
  RunStateEvent,
  RunStateView,
} from '@shared/chat'
import type { UsageRecordView } from '@shared/usage'
import type {
  ApprovalDecision,
  ApprovalRequest,
  ApprovalResolvedEvent,
  ConversationChangedEvent,
  ConversationSettings,
  ConversationSettingsUpdate,
} from '@shared/conversation'
import type {
  MemoryChangedEvent,
  MemoryCreateInput,
  MemoryUpdateInput,
  MemoryView,
} from '@shared/memory'
import type {
  ConnectionTestInput,
  ConnectionTestResult,
  ModelCreateInput,
  ModelDiscoveryInput,
  ModelDiscoveryResult,
  ModelUpdateInput,
  ProviderCreateInput,
  ProviderUpdateInput,
  ProviderView,
} from '@shared/providers'
import type {
  AttachmentAddBytesInput,
  AttachmentAddResult,
  AttachmentPickOptions,
  AttachmentSaveResult,
  AttachmentView,
} from '@shared/attachments'
import type {
  MemberCreateInput,
  MemberUpdateInput,
  MemberView,
  PositionCreateInput,
  PositionUpdateInput,
  PositionView,
} from '@shared/roster'
import type {
  TaskCreateInput,
  TaskView,
  TasksChangedEvent,
  TeamContextUsage,
  TeamRoomCreateInput,
  TeamRoomUpdateInput,
  TeamRoomView,
  TeamSendInput,
  TeamSendResult,
} from '@shared/team'
import type { ResolvedTheme } from '@shared/constants'
import type { SkillImportInput, SkillView } from '@shared/skills'
import type {
  DashboardData,
  LimitCheckInput,
  LimitCheckResult,
  LimitDecision,
  LimitState,
} from '@shared/dashboard'
import type {
  ProactiveLimitEvent,
  ProactiveMissedEvent,
  ProactiveNotifyEvent,
  ProactiveTaskCreateInput,
  ProactiveTaskUpdateInput,
  ProactiveTaskView,
} from '@shared/proactive'
import type {
  CleanupPreview,
  ClearChatsInput,
  ClearChatsResult,
  ExportBackupResult,
} from '@shared/cleanup'

/**
 * The only bridge between the renderer and the main process (S12).
 *
 * - Whitelisted, typed methods only; `ipcRenderer` / Node objects are never
 *   exposed. There is no generic `invoke(channel)` escape hatch.
 * - Every invoke resolves to `IpcResult<T>`; failures come back as
 *   `{ ok: false, error }` rather than a rejected promise from main.
 */
function invoke<T>(channel: string, ...args: unknown[]): Promise<IpcResult<T>> {
  return ipcRenderer.invoke(channel, ...args) as Promise<IpcResult<T>>
}

function subscribe<T>(channel: string, listener: (payload: T) => void): () => void {
  const handler = (_event: IpcRendererEvent, payload: T): void => listener(payload)
  ipcRenderer.on(channel, handler)
  return () => {
    ipcRenderer.removeListener(channel, handler)
  }
}

const theme: ThemeBridge = {
  getSystemTheme: () => invoke<ResolvedTheme>(IPC_CHANNELS.themeGetSystem),
  onSystemThemeChanged: (listener) =>
    subscribe<ResolvedTheme>(IPC_CHANNELS.themeSystemChanged, listener),
}

const settings: SettingsBridge = {
  get: (key) => invoke<string | undefined>(IPC_CHANNELS.settingsGet, key),
  getAll: () => invoke<Record<string, string>>(IPC_CHANNELS.settingsGetAll),
  set: (key, value) => invoke<void>(IPC_CHANNELS.settingsSet, key, value),
  reset: (key) => invoke<void>(IPC_CHANNELS.settingsReset, key),
  onChanged: (listener) => subscribe<SettingsChange>(IPC_CHANNELS.settingsChanged, listener),
}

const system: SystemBridge = {
  getBrowsers: (options?: GetBrowsersOptions) =>
    invoke<BrowserInfo[]>(IPC_CHANNELS.systemGetBrowsers, options),
  openExternal: (url) => invoke<OpenExternalResult>(IPC_CHANNELS.systemOpenExternal, url),
}

const app: AppBridge = {
  getInfo: () => invoke<AppInfo>(IPC_CHANNELS.appGetInfo),
  openDataDir: () => invoke<void>(IPC_CHANNELS.appOpenDataDir),
  openLogsDir: () => invoke<void>(IPC_CHANNELS.appOpenLogsDir),
}

const windowChrome: WindowChromeBridge = {
  minimize: () => invoke<void>(IPC_CHANNELS.windowMinimize),
  maximize: () => invoke<void>(IPC_CHANNELS.windowMaximize),
  close: () => invoke<void>(IPC_CHANNELS.windowClose),
  isMaximized: () => invoke<boolean>(IPC_CHANNELS.windowIsMaximized),
  onMaximizedChanged: (listener) =>
    subscribe<boolean>(IPC_CHANNELS.windowMaximizedChanged, listener),
}

const providers: ProvidersBridge = {
  list: () => invoke<ProviderView[]>(IPC_CHANNELS.providersList),
  create: (input: ProviderCreateInput) => invoke<ProviderView>(IPC_CHANNELS.providersCreate, input),
  update: (input: ProviderUpdateInput) => invoke<ProviderView>(IPC_CHANNELS.providersUpdate, input),
  remove: (id) => invoke<void>(IPC_CHANNELS.providersRemove, id),
  onChanged: (listener) => subscribe<null>(IPC_CHANNELS.providersChanged, () => listener()),
}

const models: ModelsBridge = {
  create: (input: ModelCreateInput) => invoke<ProviderView>(IPC_CHANNELS.modelsCreate, input),
  update: (input: ModelUpdateInput) => invoke<ProviderView>(IPC_CHANNELS.modelsUpdate, input),
  remove: (id) => invoke<ProviderView>(IPC_CHANNELS.modelsRemove, id),
}

const llm: LlmBridge = {
  testConnection: (input: ConnectionTestInput) =>
    invoke<ConnectionTestResult>(IPC_CHANNELS.llmTestConnection, input),
  listModels: (input: ModelDiscoveryInput) =>
    invoke<ModelDiscoveryResult>(IPC_CHANNELS.llmListModels, input),
}

const rooms: RoomsBridge = {
  listDirect: () => invoke<DirectRoomView[]>(IPC_CHANNELS.roomsListDirect),
  createDirect: (input: DirectRoomCreateInput) =>
    invoke<DirectRoomView>(IPC_CHANNELS.roomsCreateDirect, input),
  ensureMemberDirect: (memberId: string) =>
    invoke<DirectRoomView>(IPC_CHANNELS.roomsEnsureMemberDirect, memberId),
  rename: (id, name) => invoke<DirectRoomView>(IPC_CHANNELS.roomsRename, id, name),
  remove: (id) => invoke<void>(IPC_CHANNELS.roomsRemove, id),
  onChanged: (listener) => subscribe<null>(IPC_CHANNELS.roomsChanged, () => listener()),
}

const conversation: ConversationBridge = {
  updateSettings: (input: ConversationSettingsUpdate) =>
    invoke<ConversationSettings>(IPC_CHANNELS.conversationUpdateSettings, input),
  pickWorkspace: () => invoke<string | null>(IPC_CHANNELS.conversationPickWorkspace),
  openPath: (path: string) => invoke<void>(IPC_CHANNELS.conversationOpenPath, path),
  onChanged: (listener) =>
    subscribe<ConversationChangedEvent>(IPC_CHANNELS.conversationChanged, listener),
}

const agent: AgentBridge = {
  listApprovals: (roomId?: string) =>
    invoke<ApprovalRequest[]>(IPC_CHANNELS.agentListApprovals, roomId),
  decide: (decision: ApprovalDecision) => invoke<void>(IPC_CHANNELS.agentDecideApproval, decision),
  onApprovalRequest: (listener) =>
    subscribe<ApprovalRequest>(IPC_CHANNELS.agentApprovalRequest, listener),
  onApprovalResolved: (listener) =>
    subscribe<ApprovalResolvedEvent>(IPC_CHANNELS.agentApprovalResolved, listener),
}

const chat: ChatBridge = {
  listMessages: (roomId) => invoke<ChatMessageView[]>(IPC_CHANNELS.chatListMessages, roomId),
  send: (input: ChatSendInput) => invoke<ChatSendResult>(IPC_CHANNELS.chatSend, input),
  deleteMessage: (messageId) => invoke<void>(IPC_CHANNELS.chatDeleteMessage, messageId),
  pause: (roomId) => invoke<RunStateView | null>(IPC_CHANNELS.chatPause, roomId),
  resume: (roomId) => invoke<RunStateView | null>(IPC_CHANNELS.chatResume, roomId),
  cancel: (roomId) => invoke<RunStateView | null>(IPC_CHANNELS.chatCancel, roomId),
  getContext: (roomId) => invoke<ContextUsage>(IPC_CHANNELS.chatGetContext, roomId),
  onDelta: (listener) => subscribe<ChatDeltaEvent>(IPC_CHANNELS.chatDelta, listener),
  onMessage: (listener) => subscribe<ChatMessageEvent>(IPC_CHANNELS.chatMessage, listener),
  onMessageRemoved: (listener) =>
    subscribe<ChatMessageRemovedEvent>(IPC_CHANNELS.chatMessageRemoved, listener),
  onRunState: (listener) => subscribe<RunStateEvent>(IPC_CHANNELS.chatRunState, listener),
  onContext: (listener) => subscribe<ContextUsage>(IPC_CHANNELS.chatContextUpdate, listener),
}

const usage: UsageBridge = {
  onNew: (listener) => subscribe<UsageRecordView>(IPC_CHANNELS.usageNew, listener),
}

const attachments: AttachmentsBridge = {
  pick: (roomId, options: AttachmentPickOptions = {}) =>
    invoke<AttachmentAddResult>(IPC_CHANNELS.attachmentsPick, roomId, options),
  addPaths: (roomId, paths) =>
    invoke<AttachmentAddResult>(IPC_CHANNELS.attachmentsAddPaths, roomId, paths),
  addBytes: (input: AttachmentAddBytesInput) =>
    invoke<AttachmentAddResult>(IPC_CHANNELS.attachmentsAddBytes, input),
  listDrafts: (roomId) => invoke<AttachmentView[]>(IPC_CHANNELS.attachmentsListDrafts, roomId),
  discard: (id) => invoke<void>(IPC_CHANNELS.attachmentsDiscard, id),
  open: (id) => invoke<void>(IPC_CHANNELS.attachmentsOpen, id),
  save: (id) => invoke<AttachmentSaveResult>(IPC_CHANNELS.attachmentsSave, id),
  pathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file)
    } catch {
      return ''
    }
  },
  onChanged: (listener) =>
    subscribe<AttachmentsChangeEvent>(IPC_CHANNELS.attachmentsChanged, listener),
}

const roster: RosterBridge = {
  listPositions: () => invoke<PositionView[]>(IPC_CHANNELS.rosterListPositions),
  createPosition: (input: PositionCreateInput) =>
    invoke<PositionView>(IPC_CHANNELS.rosterCreatePosition, input),
  updatePosition: (input: PositionUpdateInput) =>
    invoke<PositionView>(IPC_CHANNELS.rosterUpdatePosition, input),
  removePosition: (id) => invoke<void>(IPC_CHANNELS.rosterRemovePosition, id),
  listMembers: () => invoke<MemberView[]>(IPC_CHANNELS.rosterListMembers),
  createMember: (input: MemberCreateInput) =>
    invoke<MemberView>(IPC_CHANNELS.rosterCreateMember, input),
  updateMember: (input: MemberUpdateInput) =>
    invoke<MemberView>(IPC_CHANNELS.rosterUpdateMember, input),
  removeMember: (id) => invoke<void>(IPC_CHANNELS.rosterRemoveMember, id),
  onChanged: (listener) => subscribe<null>(IPC_CHANNELS.rosterChanged, () => listener()),
}

const team: TeamBridge = {
  listRooms: () => invoke<TeamRoomView[]>(IPC_CHANNELS.teamListRooms),
  createRoom: (input: TeamRoomCreateInput) =>
    invoke<TeamRoomView>(IPC_CHANNELS.teamCreateRoom, input),
  updateRoom: (input: TeamRoomUpdateInput) =>
    invoke<TeamRoomView>(IPC_CHANNELS.teamUpdateRoom, input),
  removeRoom: (id) => invoke<void>(IPC_CHANNELS.teamRemoveRoom, id),
  addMember: (roomId, memberId) =>
    invoke<TeamRoomView>(IPC_CHANNELS.teamAddMember, roomId, memberId),
  removeMember: (roomId, memberId) =>
    invoke<TeamRoomView>(IPC_CHANNELS.teamRemoveMember, roomId, memberId),
  send: (input: TeamSendInput) => invoke<TeamSendResult>(IPC_CHANNELS.teamSend, input),
  pause: (roomId) => invoke<RunStateView | null>(IPC_CHANNELS.teamPause, roomId),
  resume: (roomId) => invoke<RunStateView | null>(IPC_CHANNELS.teamResume, roomId),
  cancel: (roomId) => invoke<RunStateView | null>(IPC_CHANNELS.teamCancel, roomId),
  getContext: (roomId) => invoke<TeamContextUsage>(IPC_CHANNELS.teamGetContext, roomId),
  onChanged: (listener) => subscribe<null>(IPC_CHANNELS.teamChanged, () => listener()),
  onContext: (listener) => subscribe<TeamContextUsage>(IPC_CHANNELS.teamContextUpdate, listener),
}

const tasks: TasksBridge = {
  list: (roomId) => invoke<TaskView[]>(IPC_CHANNELS.tasksList, roomId),
  create: (input: TaskCreateInput) => invoke<TaskView>(IPC_CHANNELS.tasksCreate, input),
  onChanged: (listener) => subscribe<TasksChangedEvent>(IPC_CHANNELS.tasksChanged, listener),
}

const memory: MemoryBridge = {
  list: (memberId) => invoke<MemoryView[]>(IPC_CHANNELS.memoryList, memberId),
  create: (memberId, input: MemoryCreateInput) =>
    invoke<MemoryView>(IPC_CHANNELS.memoryCreate, memberId, input),
  update: (id, input: MemoryUpdateInput) =>
    invoke<MemoryView>(IPC_CHANNELS.memoryUpdate, id, input),
  remove: (id) => invoke<void>(IPC_CHANNELS.memoryRemove, id),
  clear: (memberId) => invoke<number>(IPC_CHANNELS.memoryClear, memberId),
  onChanged: (listener) => subscribe<MemoryChangedEvent>(IPC_CHANNELS.memoryChanged, listener),
}

const dashboard: DashboardBridge = {
  getData: (range) => invoke<DashboardData>(IPC_CHANNELS.dashboardGet, range),
  getLimitState: () => invoke<LimitState>(IPC_CHANNELS.limitGet),
  check: (input: LimitCheckInput) => invoke<LimitCheckResult>(IPC_CHANNELS.limitCheck, input),
  confirm: (input: LimitCheckInput) => invoke<LimitDecision>(IPC_CHANNELS.limitConfirm, input),
  raise: (limitValue) => invoke<LimitState>(IPC_CHANNELS.limitRaise, limitValue),
  cancel: (roomId, reservationId) => invoke<void>(IPC_CHANNELS.limitCancel, roomId, reservationId),
  onLimitChanged: (listener) => subscribe<LimitState>(IPC_CHANNELS.limitState, listener),
}

/**
 * Narrow whitelist for the floating mini route (S52). Built from the same
 * invoke/subscribe primitives but without room management, provider writes,
 * memory, task board, data cleanup, attachment open/save or dashboard writes.
 * Kept in this single preload file because sandboxed preloads cannot load
 * emitted chunks from a multi-entry preload build.
 */
const skills: SkillsBridge = {
  list: () => invoke<SkillView[]>(IPC_CHANNELS.skillsList),
  get: (id) => invoke<SkillView | null>(IPC_CHANNELS.skillsGet, id),
  attach: (memberId, skillId) => invoke<void>(IPC_CHANNELS.skillsAttach, memberId, skillId),
  detach: (memberId, skillId) => invoke<void>(IPC_CHANNELS.skillsDetach, memberId, skillId),
  setEnabled: (id, enabled) => invoke<SkillView>(IPC_CHANNELS.skillsSetEnabled, id, enabled),
  confirmRisk: (id) => invoke<SkillView>(IPC_CHANNELS.skillsConfirmRisk, id),
  remove: (id) => invoke<void>(IPC_CHANNELS.skillsRemove, id),
  pick: () => invoke<string | null>(IPC_CHANNELS.skillsPick),
  import: (input: SkillImportInput) => invoke<SkillView>(IPC_CHANNELS.skillsImport, input),
  onChanged: (listener) => subscribe<null>(IPC_CHANNELS.skillsChanged, () => listener()),
}

const proactive: ProactiveBridge = {
  list: () => invoke<ProactiveTaskView[]>(IPC_CHANNELS.proactiveList),
  get: (id) => invoke<ProactiveTaskView | null>(IPC_CHANNELS.proactiveGet, id),
  create: (input: ProactiveTaskCreateInput) =>
    invoke<ProactiveTaskView>(IPC_CHANNELS.proactiveCreate, input),
  update: (id, input: ProactiveTaskUpdateInput) =>
    invoke<ProactiveTaskView>(IPC_CHANNELS.proactiveUpdate, id, input),
  remove: (id) => invoke<void>(IPC_CHANNELS.proactiveRemove, id),
  setEnabled: (id, enabled) =>
    invoke<ProactiveTaskView>(IPC_CHANNELS.proactiveSetEnabled, id, enabled),
  ackMissed: (taskIds) => invoke<string[]>(IPC_CHANNELS.proactiveAckMissed, taskIds),
  runNow: (id) => invoke<string>(IPC_CHANNELS.proactiveRunNow, id),
  onChanged: (listener) => subscribe<null>(IPC_CHANNELS.proactiveChanged, () => listener()),
  onMissed: (listener) => subscribe<ProactiveMissedEvent>(IPC_CHANNELS.proactiveMissed, listener),
  onLimitSkipped: (listener) =>
    subscribe<ProactiveLimitEvent>(IPC_CHANNELS.proactiveLimitSkipped, listener),
  onNotify: (listener) => subscribe<ProactiveNotifyEvent>(IPC_CHANNELS.proactiveNotify, listener),
}

const data: DataBridge = {
  preview: () => invoke<CleanupPreview>(IPC_CHANNELS.dataPreview),
  exportBackup: () => invoke<ExportBackupResult | null>(IPC_CHANNELS.dataExport),
  clearChats: (input: ClearChatsInput) =>
    invoke<ClearChatsResult>(IPC_CHANNELS.dataClearChats, input),
  onChanged: (listener) => subscribe<null>(IPC_CHANNELS.dataChanged, () => listener()),
}

const floatingBridge: FloatingBridge = {
  theme,
  settings: {
    get: settings.get,
    getAll: settings.getAll,
    set: settings.set,
    reset: settings.reset,
    onChanged: settings.onChanged,
  },
  rooms: {
    listDirect: rooms.listDirect,
    onChanged: rooms.onChanged,
  },
  chat: {
    listMessages: chat.listMessages,
    send: chat.send,
    pause: chat.pause,
    resume: chat.resume,
    cancel: chat.cancel,
    getContext: chat.getContext,
    onDelta: chat.onDelta,
    onMessage: chat.onMessage,
    onRunState: chat.onRunState,
    onContext: chat.onContext,
  },
  team: {
    listRooms: team.listRooms,
    send: team.send,
    pause: team.pause,
    resume: team.resume,
    cancel: team.cancel,
    getContext: team.getContext,
  },
  conversation: {
    onChanged: conversation.onChanged,
  },
  agent: {
    listApprovals: agent.listApprovals,
    decide: agent.decide,
    onApprovalRequest: agent.onApprovalRequest,
    onApprovalResolved: agent.onApprovalResolved,
  },
  attachments: {
    pick: attachments.pick,
    addPaths: attachments.addPaths,
    addBytes: attachments.addBytes,
    listDrafts: attachments.listDrafts,
    discard: attachments.discard,
    onChanged: attachments.onChanged,
    pathForFile: attachments.pathForFile,
  },
  dashboard: {
    getLimitState: dashboard.getLimitState,
    confirm: dashboard.confirm,
    raise: dashboard.raise,
    cancel: dashboard.cancel,
    onLimitChanged: dashboard.onLimitChanged,
  },
  window: {
    show: () => invoke<void>(IPC_CHANNELS.floatingShow),
    hide: () => invoke<void>(IPC_CHANNELS.floatingHide),
    focusMain: () => invoke<void>(IPC_CHANNELS.floatingFocusMain),
  },
}

const floating: FloatingWindowBridge = {
  show: () => invoke<void>(IPC_CHANNELS.floatingShow),
  hide: () => invoke<void>(IPC_CHANNELS.floatingHide),
  focusMain: () => invoke<void>(IPC_CHANNELS.floatingFocusMain),
}

const bridge: MarlBridge = {
  theme,
  settings,
  system,
  app,
  windowChrome,
  providers,
  models,
  llm,
  rooms,
  chat,
  usage,
  attachments,
  roster,
  team,
  tasks,
  memory,
  dashboard,
  skills,
  proactive,
  data,
  floating,
  conversation,
  agent,
}

// The floating renderer loads the same bundle under `/floating-mini`. It must
// never receive the full bridge; expose only the narrow whitelist there.
const rendererHash =
  (globalThis as typeof globalThis & { location?: { hash?: string } }).location?.hash ?? ''
const isMini = rendererHash.startsWith('#/floating-mini')
// Scope the rounded main-window frame to the main renderer only.
try {
  const doc = (
    globalThis as unknown as {
      document?: { documentElement?: { dataset?: Record<string, string> } }
    }
  ).document
  if (doc?.documentElement?.dataset) {
    doc.documentElement.dataset['window'] = isMini ? 'mini' : 'main'
  }
} catch {
  // preload may run before documentElement in some contexts
}
if (isMini) {
  contextBridge.exposeInMainWorld('marlFloating', floatingBridge)
  // The floating window has no dashboard first screen, so it never shows the
  // static "请稍等" boot layer: drop it as soon as the document exists.
  const doc = (
    globalThis as unknown as {
      document?: {
        readyState?: string
        addEventListener?: (
          type: string,
          listener: () => void,
          options?: { once?: boolean },
        ) => void
        getElementById?: (id: string) => { remove?: () => void } | null
      }
    }
  ).document
  const dropBoot = (): void => {
    doc?.getElementById?.('boot')?.remove?.()
  }
  if (doc?.readyState === 'loading' && doc.addEventListener) {
    doc.addEventListener('DOMContentLoaded', dropBoot, { once: true })
  } else {
    dropBoot()
  }
} else {
  contextBridge.exposeInMainWorld('marl', bridge)
}
