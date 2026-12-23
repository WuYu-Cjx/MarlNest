import type { ResolvedTheme } from './constants'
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
} from './chat'
import type { UsageRecordView } from './usage'
import type {
  AttachmentAddBytesInput,
  AttachmentAddResult,
  AttachmentPickOptions,
  AttachmentSaveResult,
  AttachmentView,
} from './attachments'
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
} from './providers'
import type {
  MemberCreateInput,
  MemberUpdateInput,
  MemberView,
  PositionCreateInput,
  PositionUpdateInput,
  PositionView,
} from './roster'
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
} from './team'
import type { MemoryChangedEvent, MemoryCreateInput, MemoryUpdateInput, MemoryView } from './memory'
import type {
  DashboardData,
  DashboardRange,
  LimitCheckInput,
  LimitCheckResult,
  LimitDecision,
  LimitState,
} from './dashboard'
import type { FloatingBounds } from './floating'
import type { SkillImportInput, SkillView } from './skills'
import type {
  ProactiveLimitEvent,
  ProactiveMissedEvent,
  ProactiveNotifyEvent,
  ProactiveTaskCreateInput,
  ProactiveTaskUpdateInput,
  ProactiveTaskView,
} from './proactive'
import type {
  CleanupPreview,
  ClearChatsInput,
  ClearChatsResult,
  ExportBackupResult,
} from './cleanup'
import type {
  ApprovalDecision,
  ApprovalRequest,
  ApprovalResolvedEvent,
  ConversationChangedEvent,
  ConversationSettings,
  ConversationSettingsUpdate,
} from './conversation'

/**
 * Single source of truth for the renderer <-> main bridge (S12).
 *
 * Every invoke channel answers with `IpcResult<T>` (`{ ok, data }` or
 * `{ ok: false, error }`), so the renderer never sees a raw rejected promise
 * from an unhandled main-process error. Events (main -> renderer) are plain
 * one-way broadcasts and carry no envelope.
 */

export type IpcErrorCode =
  | 'INVALID_ARGUMENT'
  | 'UNKNOWN_SETTING'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'OPEN_FAILED'
  | 'UNSUPPORTED'
  | 'LIMIT_CONFIRM'
  | 'LIMIT_BLOCK'
  | 'INTERNAL'

export interface IpcError {
  code: IpcErrorCode
  message: string
}

export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: IpcError }

export const IPC_CHANNELS = {
  // theme
  themeGetSystem: 'theme:get-system',
  themeSystemChanged: 'theme:system-changed',
  // settings
  settingsGet: 'settings:get',
  settingsGetAll: 'settings:get-all',
  settingsSet: 'settings:set',
  settingsReset: 'settings:reset',
  settingsChanged: 'settings:changed',
  // system (links, installed browsers)
  systemGetBrowsers: 'system:get-browsers',
  systemOpenExternal: 'system:open-external',
  // app shell / about
  appGetInfo: 'app:get-info',
  appOpenDataDir: 'app:open-data-dir',
  appOpenLogsDir: 'app:open-logs-dir',
  // window chrome (frameless title bar)
  windowMinimize: 'window:minimize',
  windowMaximize: 'window:maximize',
  windowClose: 'window:close',
  windowIsMaximized: 'window:is-maximized',
  windowMaximizedChanged: 'window:maximized-changed',
  // providers & models (S16)
  providersList: 'providers:list',
  providersCreate: 'providers:create',
  providersUpdate: 'providers:update',
  providersRemove: 'providers:remove',
  providersChanged: 'providers:changed',
  modelsCreate: 'models:create',
  modelsUpdate: 'models:update',
  modelsRemove: 'models:remove',
  // connectivity test (S20)
  llmTestConnection: 'llm:test-connection',
  llmListModels: 'llm:list-models',
  // direct rooms & messages (S21–S26)
  roomsListDirect: 'rooms:list-direct',
  roomsCreateDirect: 'rooms:create-direct',
  roomsRename: 'rooms:rename',
  roomsRemove: 'rooms:remove',
  roomsChanged: 'rooms:changed',
  chatListMessages: 'chat:list-messages',
  chatSend: 'chat:send',
  chatDeleteMessage: 'chat:delete-message',
  chatPause: 'chat:pause',
  chatResume: 'chat:resume',
  chatCancel: 'chat:cancel',
  chatGetContext: 'chat:get-context',
  chatDelta: 'chat:delta',
  chatMessage: 'chat:message',
  chatMessageRemoved: 'chat:message-removed',
  chatRunState: 'run:state',
  chatContextUpdate: 'context:update',
  usageNew: 'usage:new',
  // attachments (S27–S31)
  attachmentsPick: 'attachments:pick',
  attachmentsAddPaths: 'attachments:add-paths',
  attachmentsAddBytes: 'attachments:add-bytes',
  attachmentsListDrafts: 'attachments:list-drafts',
  attachmentsDiscard: 'attachments:discard',
  attachmentsOpen: 'attachments:open',
  attachmentsSave: 'attachments:save',
  attachmentsChanged: 'attachments:changed',
  // positions & members (S32–S34)
  rosterListPositions: 'roster:list-positions',
  rosterCreatePosition: 'roster:create-position',
  rosterUpdatePosition: 'roster:update-position',
  rosterRemovePosition: 'roster:remove-position',
  rosterListMembers: 'roster:list-members',
  rosterCreateMember: 'roster:create-member',
  rosterUpdateMember: 'roster:update-member',
  rosterRemoveMember: 'roster:remove-member',
  rosterChanged: 'roster:changed',
  // team rooms, group chat & task board (S35–S38)
  teamListRooms: 'team:list-rooms',
  teamCreateRoom: 'team:create-room',
  teamUpdateRoom: 'team:update-room',
  teamRemoveRoom: 'team:remove-room',
  teamAddMember: 'team:add-member',
  teamRemoveMember: 'team:remove-member',
  teamSend: 'team:send',
  teamPause: 'team:pause',
  teamResume: 'team:resume',
  teamCancel: 'team:cancel',
  teamGetContext: 'team:get-context',
  teamContextUpdate: 'team:context-update',
  teamChanged: 'team:changed',
  tasksList: 'tasks:list',
  tasksCreate: 'tasks:create',
  tasksChanged: 'tasks:changed',
  // employee memories (S40–S41)
  memoryList: 'memory:list',
  memoryCreate: 'memory:create',
  memoryUpdate: 'memory:update',
  memoryRemove: 'memory:remove',
  memoryClear: 'memory:clear',
  memoryChanged: 'memory:changed',
  // dashboard & usage limits (S46–S51)
  dashboardGet: 'dashboard:get',
  limitGet: 'limit:get',
  limitState: 'limit:state',
  limitCheck: 'limit:check',
  limitConfirm: 'limit:confirm',
  limitRaise: 'limit:raise',
  limitCancel: 'limit:cancel',
  // floating window (S52–S55)
  floatingShow: 'floating:show',
  floatingHide: 'floating:hide',
  floatingFocusMain: 'floating:focus-main',
  // skills (S56–S58)
  skillsList: 'skills:list',
  skillsGet: 'skills:get',
  skillsAttach: 'skills:attach',
  skillsDetach: 'skills:detach',
  skillsSetEnabled: 'skills:set-enabled',
  skillsConfirmRisk: 'skills:confirm-risk',
  skillsRemove: 'skills:remove',
  skillsPick: 'skills:pick',
  skillsImport: 'skills:import',
  skillsChanged: 'skills:changed',
  // proactive message tasks (S60–S63)
  proactiveList: 'proactive:list',
  proactiveGet: 'proactive:get',
  proactiveCreate: 'proactive:create',
  proactiveUpdate: 'proactive:update',
  proactiveRemove: 'proactive:remove',
  proactiveSetEnabled: 'proactive:set-enabled',
  proactiveAckMissed: 'proactive:ack-missed',
  proactiveRunNow: 'proactive:run-now',
  proactiveChanged: 'proactive:changed',
  proactiveMissed: 'proactive:missed',
  proactiveLimitSkipped: 'proactive:limit-skipped',
  proactiveNotify: 'proactive:notify',
  // data cleanup (S64)
  dataPreview: 'data:preview',
  dataExport: 'data:export',
  dataClearChats: 'data:clear-chats',
  dataChanged: 'data:changed',
  // conversations: per-room settings, approvals, workspace & artifacts
  roomsEnsureMemberDirect: 'rooms:ensure-member-direct',
  conversationUpdateSettings: 'conversation:update-settings',
  conversationPickWorkspace: 'conversation:pick-workspace',
  conversationOpenPath: 'conversation:open-path',
  conversationChanged: 'conversation:changed',
  agentListApprovals: 'agent:list-approvals',
  agentDecideApproval: 'agent:decide-approval',
  agentApprovalRequest: 'agent:approval-request',
  agentApprovalResolved: 'agent:approval-resolved',
} as const

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS]

export interface SettingsChange {
  key: string
  value: string
}

export interface BrowserInfo {
  id: string
  name: string
  exePath: string
  /** Data URL of the executable icon, or null when unavailable. */
  iconDataUrl: string | null
}

export interface GetBrowsersOptions {
  /** Bypass the short-lived detection cache. */
  refresh?: boolean
}

export interface OpenExternalResult {
  /** `'system'` or the id of the browser that actually handled the URL. */
  used: string
  /** True when the configured browser was missing / failed and the system default was used. */
  fellBack: boolean
}

export interface AppInfo {
  name: string
  version: string
  electron: string
  chrome: string
  node: string
  platform: string
  /** True when running from an MSIX/AppX package (Windows Store deployment). */
  windowsStore: boolean
  dataDir: string
  logsDir: string
}

export interface ThemeBridge {
  getSystemTheme: () => Promise<IpcResult<ResolvedTheme>>
  onSystemThemeChanged: (listener: (theme: ResolvedTheme) => void) => () => void
}

export interface SettingsBridge {
  get: (key: string) => Promise<IpcResult<string | undefined>>
  getAll: () => Promise<IpcResult<Record<string, string>>>
  set: (key: string, value: string) => Promise<IpcResult<void>>
  reset: (key: string) => Promise<IpcResult<void>>
  onChanged: (listener: (change: SettingsChange) => void) => () => void
}

export interface SystemBridge {
  getBrowsers: (options?: GetBrowsersOptions) => Promise<IpcResult<BrowserInfo[]>>
  openExternal: (url: string) => Promise<IpcResult<OpenExternalResult>>
}

export interface AppBridge {
  getInfo: () => Promise<IpcResult<AppInfo>>
  openDataDir: () => Promise<IpcResult<void>>
  openLogsDir: () => Promise<IpcResult<void>>
}

/** Chrome actions for the frameless main window (HIG: system-style controls). */
export interface WindowChromeBridge {
  minimize: () => Promise<IpcResult<void>>
  maximize: () => Promise<IpcResult<void>>
  close: () => Promise<IpcResult<void>>
  isMaximized: () => Promise<IpcResult<boolean>>
  onMaximizedChanged: (listener: (maximized: boolean) => void) => () => void
}

export interface ProvidersBridge {
  list: () => Promise<IpcResult<ProviderView[]>>
  create: (input: ProviderCreateInput) => Promise<IpcResult<ProviderView>>
  update: (input: ProviderUpdateInput) => Promise<IpcResult<ProviderView>>
  remove: (id: string) => Promise<IpcResult<void>>
  onChanged: (listener: () => void) => () => void
}

export interface ModelsBridge {
  create: (input: ModelCreateInput) => Promise<IpcResult<ProviderView>>
  update: (input: ModelUpdateInput) => Promise<IpcResult<ProviderView>>
  remove: (id: string) => Promise<IpcResult<ProviderView>>
}

export interface LlmBridge {
  testConnection: (input: ConnectionTestInput) => Promise<IpcResult<ConnectionTestResult>>
  listModels: (input: ModelDiscoveryInput) => Promise<IpcResult<ModelDiscoveryResult>>
}

export interface RoomsBridge {
  listDirect: () => Promise<IpcResult<DirectRoomView[]>>
  createDirect: (input: DirectRoomCreateInput) => Promise<IpcResult<DirectRoomView>>
  /** Find or create the private chat (DM) for one member. */
  ensureMemberDirect: (memberId: string) => Promise<IpcResult<DirectRoomView>>
  rename: (id: string, name: string) => Promise<IpcResult<DirectRoomView>>
  remove: (id: string) => Promise<IpcResult<void>>
  onChanged: (listener: () => void) => () => void
}

export interface ConversationBridge {
  updateSettings: (
    input: ConversationSettingsUpdate,
  ) => Promise<IpcResult<ConversationSettings>>
  /** Native folder picker; resolves null when cancelled. */
  pickWorkspace: () => Promise<IpcResult<string | null>>
  /** Open a delivered file/folder with the OS default handler. */
  openPath: (path: string) => Promise<IpcResult<void>>
  onChanged: (listener: (event: ConversationChangedEvent) => void) => () => void
}

export interface AgentBridge {
  listApprovals: (roomId?: string) => Promise<IpcResult<ApprovalRequest[]>>
  decide: (decision: ApprovalDecision) => Promise<IpcResult<void>>
  onApprovalRequest: (listener: (request: ApprovalRequest) => void) => () => void
  onApprovalResolved: (listener: (event: ApprovalResolvedEvent) => void) => () => void
}

export interface ChatBridge {
  listMessages: (roomId: string) => Promise<IpcResult<ChatMessageView[]>>
  send: (input: ChatSendInput) => Promise<IpcResult<ChatSendResult>>
  deleteMessage: (messageId: string) => Promise<IpcResult<void>>
  pause: (roomId: string) => Promise<IpcResult<RunStateView | null>>
  resume: (roomId: string) => Promise<IpcResult<RunStateView | null>>
  cancel: (roomId: string) => Promise<IpcResult<RunStateView | null>>
  getContext: (roomId: string) => Promise<IpcResult<ContextUsage>>
  onDelta: (listener: (event: ChatDeltaEvent) => void) => () => void
  onMessage: (listener: (event: ChatMessageEvent) => void) => () => void
  onMessageRemoved: (listener: (event: ChatMessageRemovedEvent) => void) => () => void
  onRunState: (listener: (event: RunStateEvent) => void) => () => void
  onContext: (listener: (usage: ContextUsage) => void) => () => void
}

export interface UsageBridge {
  onNew: (listener: (record: UsageRecordView) => void) => () => void
}

export interface AttachmentsChangeEvent {
  roomId: string
}

export interface AttachmentsBridge {
  pick: (roomId: string, options?: AttachmentPickOptions) => Promise<IpcResult<AttachmentAddResult>>
  addPaths: (roomId: string, paths: string[]) => Promise<IpcResult<AttachmentAddResult>>
  addBytes: (input: AttachmentAddBytesInput) => Promise<IpcResult<AttachmentAddResult>>
  listDrafts: (roomId: string) => Promise<IpcResult<AttachmentView[]>>
  discard: (id: string) => Promise<IpcResult<void>>
  /** Open the stored copy with the OS default app (explicit user action). */
  open: (id: string) => Promise<IpcResult<void>>
  /** Save-as dialog + copy the stored file to the chosen path. */
  save: (id: string) => Promise<IpcResult<AttachmentSaveResult>>
  /** Resolve a dropped/pasted File to its absolute path ('' when unavailable). */
  pathForFile: (file: File) => string
  onChanged: (listener: (event: AttachmentsChangeEvent) => void) => () => void
}

export interface RosterBridge {
  listPositions: () => Promise<IpcResult<PositionView[]>>
  createPosition: (input: PositionCreateInput) => Promise<IpcResult<PositionView>>
  updatePosition: (input: PositionUpdateInput) => Promise<IpcResult<PositionView>>
  removePosition: (id: string) => Promise<IpcResult<void>>
  listMembers: () => Promise<IpcResult<MemberView[]>>
  createMember: (input: MemberCreateInput) => Promise<IpcResult<MemberView>>
  updateMember: (input: MemberUpdateInput) => Promise<IpcResult<MemberView>>
  removeMember: (id: string) => Promise<IpcResult<void>>
  onChanged: (listener: () => void) => () => void
}

export interface TeamBridge {
  listRooms: () => Promise<IpcResult<TeamRoomView[]>>
  createRoom: (input: TeamRoomCreateInput) => Promise<IpcResult<TeamRoomView>>
  updateRoom: (input: TeamRoomUpdateInput) => Promise<IpcResult<TeamRoomView>>
  removeRoom: (id: string) => Promise<IpcResult<void>>
  addMember: (roomId: string, memberId: string) => Promise<IpcResult<TeamRoomView>>
  removeMember: (roomId: string, memberId: string) => Promise<IpcResult<TeamRoomView>>
  send: (input: TeamSendInput) => Promise<IpcResult<TeamSendResult>>
  pause: (roomId: string) => Promise<IpcResult<RunStateView | null>>
  resume: (roomId: string) => Promise<IpcResult<RunStateView | null>>
  cancel: (roomId: string) => Promise<IpcResult<RunStateView | null>>
  getContext: (roomId: string) => Promise<IpcResult<TeamContextUsage>>
  onChanged: (listener: () => void) => () => void
  onContext: (listener: (usage: TeamContextUsage) => void) => () => void
}

export interface TasksBridge {
  list: (roomId: string) => Promise<IpcResult<TaskView[]>>
  create: (input: TaskCreateInput) => Promise<IpcResult<TaskView>>
  onChanged: (listener: (event: TasksChangedEvent) => void) => () => void
}

export interface MemoryBridge {
  list: (memberId: string) => Promise<IpcResult<MemoryView[]>>
  create: (memberId: string, input: MemoryCreateInput) => Promise<IpcResult<MemoryView>>
  update: (id: string, input: MemoryUpdateInput) => Promise<IpcResult<MemoryView>>
  remove: (id: string) => Promise<IpcResult<void>>
  clear: (memberId: string) => Promise<IpcResult<number>>
  onChanged: (listener: (event: MemoryChangedEvent) => void) => () => void
}

export interface DashboardBridge {
  getData: (range?: DashboardRange) => Promise<IpcResult<DashboardData>>
  getLimitState: () => Promise<IpcResult<LimitState>>
  check: (input: LimitCheckInput) => Promise<IpcResult<LimitCheckResult>>
  confirm: (input: LimitCheckInput) => Promise<IpcResult<LimitDecision>>
  raise: (limitValue: number) => Promise<IpcResult<LimitState>>
  cancel: (roomId: string, reservationId?: string) => Promise<IpcResult<void>>
  onLimitChanged: (listener: (state: LimitState) => void) => () => void
}

/** Window actions a floating window is allowed to trigger. */
export interface SkillsBridge {
  list: () => Promise<IpcResult<SkillView[]>>
  get: (id: string) => Promise<IpcResult<SkillView | null>>
  attach: (memberId: string, skillId: string) => Promise<IpcResult<void>>
  detach: (memberId: string, skillId: string) => Promise<IpcResult<void>>
  setEnabled: (id: string, enabled: boolean) => Promise<IpcResult<SkillView>>
  confirmRisk: (id: string) => Promise<IpcResult<SkillView>>
  remove: (id: string) => Promise<IpcResult<void>>
  pick: () => Promise<IpcResult<string | null>>
  import: (input: SkillImportInput) => Promise<IpcResult<SkillView>>
  onChanged: (listener: () => void) => () => void
}

export interface ProactiveBridge {
  list: () => Promise<IpcResult<ProactiveTaskView[]>>
  get: (id: string) => Promise<IpcResult<ProactiveTaskView | null>>
  create: (input: ProactiveTaskCreateInput) => Promise<IpcResult<ProactiveTaskView>>
  update: (id: string, input: ProactiveTaskUpdateInput) => Promise<IpcResult<ProactiveTaskView>>
  remove: (id: string) => Promise<IpcResult<void>>
  setEnabled: (id: string, enabled: boolean) => Promise<IpcResult<ProactiveTaskView>>
  ackMissed: (taskIds: string[]) => Promise<IpcResult<string[]>>
  runNow: (id: string) => Promise<IpcResult<string>>
  onChanged: (listener: () => void) => () => void
  onMissed: (listener: (event: ProactiveMissedEvent) => void) => () => void
  onLimitSkipped: (listener: (event: ProactiveLimitEvent) => void) => () => void
  onNotify: (listener: (event: ProactiveNotifyEvent) => void) => () => void
}

export interface DataBridge {
  preview: () => Promise<IpcResult<CleanupPreview>>
  exportBackup: () => Promise<IpcResult<ExportBackupResult | null>>
  clearChats: (input: ClearChatsInput) => Promise<IpcResult<ClearChatsResult>>
  onChanged: (listener: () => void) => () => void
}

export interface FloatingWindowBridge {
  show: () => Promise<IpcResult<void>>
  hide: () => Promise<IpcResult<void>>
  focusMain: () => Promise<IpcResult<void>>
}

/**
 * Deliberately narrow bridge for the frameless floating renderer (S52).
 * It cannot touch providers, memory, task board, data cleanup or the tray.
 */
export interface FloatingBridge {
  theme: ThemeBridge
  settings: Pick<SettingsBridge, 'get' | 'getAll' | 'set' | 'reset' | 'onChanged'>
  rooms: Pick<RoomsBridge, 'listDirect' | 'onChanged'>
  chat: Pick<
    ChatBridge,
    | 'listMessages'
    | 'send'
    | 'pause'
    | 'resume'
    | 'cancel'
    | 'getContext'
    | 'onDelta'
    | 'onMessage'
    | 'onRunState'
    | 'onContext'
  >
  team: Pick<TeamBridge, 'listRooms' | 'send' | 'pause' | 'resume' | 'cancel' | 'getContext'>
  conversation: Pick<ConversationBridge, 'onChanged'>
  agent: Pick<AgentBridge, 'listApprovals' | 'decide' | 'onApprovalRequest' | 'onApprovalResolved'>
  attachments: Pick<
    AttachmentsBridge,
    'pick' | 'addPaths' | 'addBytes' | 'listDrafts' | 'discard' | 'onChanged' | 'pathForFile'
  >
  dashboard: Pick<
    DashboardBridge,
    'getLimitState' | 'confirm' | 'raise' | 'cancel' | 'onLimitChanged'
  >
  window: FloatingWindowBridge
}

export type FloatingSettingsChanged = SettingsChange
export type FloatingBoundsPayload = FloatingBounds

export interface MarlBridge {
  theme: ThemeBridge
  settings: SettingsBridge
  system: SystemBridge
  app: AppBridge
  windowChrome: WindowChromeBridge
  providers: ProvidersBridge
  models: ModelsBridge
  llm: LlmBridge
  rooms: RoomsBridge
  chat: ChatBridge
  usage: UsageBridge
  attachments: AttachmentsBridge
  roster: RosterBridge
  team: TeamBridge
  tasks: TasksBridge
  memory: MemoryBridge
  dashboard: DashboardBridge
  skills: SkillsBridge
  proactive: ProactiveBridge
  data: DataBridge
  floating: FloatingWindowBridge
  conversation: ConversationBridge
  agent: AgentBridge
}
