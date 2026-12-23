/**
 * Single source of truth for every settings key and its default value (S11).
 *
 * Mirrors PLAN 5.7 `settings` comment line-for-line. The renderer's
 * `useSetting` hook and the main-process settings service both read this
 * object so there is exactly one place to add a key.
 *
 * Values are stored as strings in SQLite (`settings(key PRIMARY KEY, value)`);
 * typed accessors live in `electron/services/settings.ts`.
 */
export interface SettingsDefaults {
  [key: string]: string
}

export const SETTINGS_DEFAULTS: SettingsDefaults = {
  // 外观
  theme: 'dark', // light | dark | system，默认 dark
  fontScale: 'md', // sm | md | lg | xl，默认 md
  language: 'zh-CN', // 界面语言，默认中文
  languageChosen: '0', // 0 | 1，MSIX 首次启动语言选择是否已完成
  // 链接
  linkBrowser: 'system', // 'system' 或浏览器 id，默认 system
  // 启动
  autoStart: '0', // 0 | 1，默认 0
  // 窗口
  sidebarCollapsed: '0', // 0 | 1
  closeBehavior: 'quit', // quit | tray，默认 quit
  // 成本 / 限额
  currency: 'USD', // 记账货币
  fxRate: '1', // 对 USD 汇率（当 currency != USD）
  dailyBudget: '0', // 0 表示不限
  concurrency: '3', // 并发派发信号量
  memberTimeoutSec: '120', // 单成员超时（秒）
  tokenLimitEnabled: '0', // 0 | 1，默认 0
  tokenLimitValue: '0', // tokens 限额值
  tokenLimitPeriod: 'day', // day | month | total，默认 day
  // 悬浮窗
  floatingEnabled: '0', // 0 | 1，默认 0
  floatingShowUsage: '1',
  floatingShowCurrentRoom: '1',
  floatingShowChat: '1',
  floatingAlwaysOnTop: '1',
  floatingOpacity: '1',
  floatingWidth: '320',
  floatingSnapEdges: '1',
  floatingFollowMainHidden: '0',
  floatingBounds: '', // json
  floatingChatRoomId: '',
  floatingChatTargetId: '',
  // 记忆
  memoryAutoExtract: '1', // 0 | 1，默认 1
  memoryMaxPerMember: '200', // 默认 200
  memoryTopK: '20', // 默认 20
  // 主动任务
  proactiveEnabled: '1', // 0 | 1，默认 1
  proactiveMissedPolicy: 'prompt', // prompt | skip，默认 prompt
  // 附件上限（PLAN 5.13，可在设置改）
  attachImageMaxMb: '20', // 单张图片上限 MB
  attachVideoMaxMb: '200', // 单个视频上限 MB
  attachFileMaxMb: '100', // 单个文档/其他文件上限 MB
  attachMaxImages: '10', // 单条消息图片数上限
  attachMaxVideos: '3', // 单条消息视频数上限
  attachMaxFiles: '10', // 单条消息文档数上限
  maxAttachmentChars: '30000', // 附件提取文本上限字符数
}

export type SettingKey = string

export function defaultOf(key: string): string | undefined {
  return SETTINGS_DEFAULTS[key]
}
