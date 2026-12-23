/**
 * Agent tool runtime: executes filesystem / shell / room-management tools on
 * behalf of an AI employee, gated by the conversation's permission mode, and
 * streams the multi-step tool loop back to the chat engines.
 *
 * Permission modes (per conversation):
 * - full   : every tool call executes immediately;
 * - auto   : only sensitive calls (overwrite, delete, move, run_command,
 *            membership changes) wait for the user's approval;
 * - manual : every tool call waits for approval.
 *
 * Approval prompts are broadcast to the renderer (`agent:approval-request`)
 * and resolved through `decideApproval` (`agent:decide-approval`).
 */
import { exec } from 'node:child_process'
import { promises as fs, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import type { ChatTool, Chunk } from '../adapters/types'
import type { ChatWithModelRequest, LlmService } from './llm'
import type { SkillService } from './skills'
import type { SkillStreamState } from './skillRuntime'
import { USE_SKILL_TOOL } from './skillRuntime'
import { CREATE_TASK_TOOL } from './proactive'
import { getProactiveServiceOrNull } from './proactive'
import { extractSkillRequests, SKILL_TOOL_NAME } from '@shared/skills'
import { MARL_ACTION_MARKER } from '@shared/proactive'
import {
  type ApprovalDecision,
  type ApprovalRequest,
  type ApprovalResolvedEvent,
  type MessageArtifact,
  type PermissionMode,
} from '@shared/conversation'
import { IPC_CHANNELS } from '@shared/ipc'
import { logger } from '../main/logger'

export const MAX_AGENT_STEPS = 12
const MAX_READ_CHARS = 16_000
const MAX_WRITE_CHARS = 200_000
const MAX_COMMAND_OUTPUT = 12_000
const COMMAND_TIMEOUT_MS = 120_000
export const CREATE_PROACTIVE_TASK_TOOL = CREATE_TASK_TOOL.name

const CORE_TOOLS: ChatTool[] = [
  {
    name: 'list_directory',
    description:
      'List files and folders in a directory (default: the working folder). Returns names, types and sizes.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Directory path (relative to the working folder or absolute)' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'read_file',
    description: 'Read a UTF-8 text file. Optionally pass offset (line number, 1-based) and limit.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path (relative or absolute)' },
        offset: { type: 'number', description: 'First line to read (1-based)' },
        limit: { type: 'number', description: 'Maximum number of lines to return' },
      },
      required: ['path'],
      additionalProperties: false,
    },
  },
  {
    name: 'write_file',
    description:
      'Create or overwrite a file with the full content provided. Parent folders are created automatically. Prefer this over pasting code into the chat.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path (relative or absolute)' },
        content: { type: 'string', description: 'Full file content' },
      },
      required: ['path', 'content'],
      additionalProperties: false,
    },
  },
  {
    name: 'make_directory',
    description: 'Create a directory (including parents).',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Directory path' } },
      required: ['path'],
      additionalProperties: false,
    },
  },
  {
    name: 'delete_path',
    description: 'Delete a file or a directory recursively. SENSITIVE: needs user approval in auto mode.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Path to delete' } },
      required: ['path'],
      additionalProperties: false,
    },
  },
  {
    name: 'move_path',
    description: 'Move or rename a file or directory. SENSITIVE: needs user approval in auto mode.',
    parameters: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Existing path' },
        to: { type: 'string', description: 'Destination path' },
      },
      required: ['from', 'to'],
      additionalProperties: false,
    },
  },
  {
    name: 'run_command',
    description:
      'Run a shell command in the working folder (cmd.exe on Windows, sh elsewhere) and return stdout/stderr. SENSITIVE: needs user approval in auto mode. Use it to build, test or verify the delivered files.',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Command to execute' },
        cwd: { type: 'string', description: 'Working directory (default: the working folder)' },
      },
      required: ['command'],
      additionalProperties: false,
    },
  },
]

const REMOVE_MEMBER_TOOL: ChatTool = {
  name: 'remove_room_member',
  description:
    'Remove a member from this group chat by name or id. Only the room secretary may use it. SENSITIVE: needs user approval in auto mode.',
  parameters: {
    type: 'object',
    properties: { member: { type: 'string', description: 'Member name or id' } },
    required: ['member'],
    additionalProperties: false,
  },
}

const ADD_MEMBER_TOOL: ChatTool = {
  name: 'add_room_member',
  description:
    'Add an existing roster member back into this group chat by name or id. Only the room secretary may use it. SENSITIVE: needs user approval in auto mode.',
  parameters: {
    type: 'object',
    properties: { member: { type: 'string', description: 'Member name or id' } },
    required: ['member'],
    additionalProperties: false,
  },
}

export const AGENT_TOOL_NAMES = new Set([
  ...CORE_TOOLS.map((tool) => tool.name),
  REMOVE_MEMBER_TOOL.name,
  ADD_MEMBER_TOOL.name,
])

export interface AgentToolContextOptions {
  roomId: string
  runId: string
  messageId: string
  memberId: string | null
  memberName: string
  permissionMode: PermissionMode
  /** Explicit workspace folder; empty string = whole computer. */
  workspaceDir: string
  /** Folder used for relative paths when workspaceDir is empty. */
  defaultWorkspaceDir: string
  proactiveEnabled: boolean
  /** True when the acting member may add/remove room members (secretary). */
  canManageMembers: boolean
  signal: AbortSignal
  emit: (channel: string, payload: unknown) => void
  recordArtifacts: (artifacts: MessageArtifact[]) => void
  manageMembers?: {
    remove: (target: string) => string
    add: (target: string) => string
  }
  /** Called when the user allows everything for the rest of the conversation. */
  onAlwaysAllow?: () => void
  /**
   * Mode decided by the model for the current turn. 'chat' blocks every
   * mutating tool and path display; null means the model did not declare one.
   */
  mode?: TurnMode | null
  maxSteps?: number
}

export type AgentToolContext = AgentToolContextOptions

export interface AgentStreamOptions {
  llm: LlmService
  modelId: string
  request: ChatWithModelRequest
  ctx: AgentToolContext
  memberId: string | null
  skills: SkillService | null
  state: SkillStreamState
}

// ---------------------------------------------------------------------------
// Approvals (in-memory: pending only while a run is waiting)
// ---------------------------------------------------------------------------

interface PendingApproval {
  request: ApprovalRequest
  emit: (channel: string, payload: unknown) => void
  resolve: (decision: ApprovalDecision) => void
  cleanup: () => void
  settled: boolean
}

const pendingApprovals = new Map<string, PendingApproval>()

export function listPendingApprovals(roomId?: string): ApprovalRequest[] {
  const list: ApprovalRequest[] = []
  for (const entry of pendingApprovals.values()) {
    if (!entry.settled && (!roomId || entry.request.roomId === roomId)) list.push(entry.request)
  }
  return list
}

/**
 * Resolve a pending approval. `alwaysAllow` also switches the conversation to
 * full permission (the caller wires that through `onAlwaysAllow`).
 */
export function decideApproval(decision: ApprovalDecision): boolean {
  if (!decision || typeof decision.id !== 'string') return false
  const entry = pendingApprovals.get(decision.id)
  if (!entry || entry.settled) return false
  entry.resolve({
    id: decision.id,
    approved: decision.approved === true,
    alwaysAllow: decision.alwaysAllow === true,
  })
  return true
}

function settleApproval(entry: PendingApproval, approved: boolean): void {
  if (entry.settled) return
  entry.settled = true
  pendingApprovals.delete(entry.request.id)
  entry.cleanup()
  const event: ApprovalResolvedEvent = {
    id: entry.request.id,
    roomId: entry.request.roomId,
    approved,
  }
  try {
    entry.emit(IPC_CHANNELS.agentApprovalResolved, event)
  } catch (error) {
    logger.warn('failed to broadcast approval resolution', { error })
  }
}

function requestToolApproval(
  ctx: AgentToolContext,
  tool: string,
  summary: string,
  detail: string,
  sensitive: boolean,
): Promise<ApprovalDecision> {
  if (ctx.signal.aborted) {
    return Promise.resolve({ id: 'aborted', approved: false })
  }
  const request: ApprovalRequest = {
    id: `appr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
    roomId: ctx.roomId,
    runId: ctx.runId,
    memberId: ctx.memberId,
    memberName: ctx.memberName,
    tool,
    summary,
    detail: detail.length > 4000 ? `${detail.slice(0, 4000)}…` : detail,
    sensitive,
    createdAt: new Date().toISOString(),
  }
  return new Promise<ApprovalDecision>((resolveDecision) => {
    const onAbort = (): void => {
      const entry = pendingApprovals.get(request.id)
      if (entry) settleApproval(entry, false)
      resolveDecision({ id: request.id, approved: false })
    }
    const entry: PendingApproval = {
      request,
      emit: ctx.emit,
      resolve: (decision) => {
        if (entry.settled) return
        entry.settled = true
        pendingApprovals.delete(request.id)
        entry.cleanup()
        const event: ApprovalResolvedEvent = {
          id: request.id,
          roomId: request.roomId,
          approved: decision.approved,
        }
        try {
          entry.emit(IPC_CHANNELS.agentApprovalResolved, event)
        } catch (error) {
          logger.warn('failed to broadcast approval resolution', { error })
        }
        if (decision.approved && decision.alwaysAllow) ctx.onAlwaysAllow?.()
        resolveDecision(decision)
      },
      cleanup: () => {
        ctx.signal.removeEventListener('abort', onAbort)
      },
      settled: false,
    }
    pendingApprovals.set(request.id, entry)
    ctx.signal.addEventListener('abort', onAbort, { once: true })
    try {
      ctx.emit(IPC_CHANNELS.agentApprovalRequest, request)
    } catch (error) {
      logger.warn('failed to broadcast approval request', { error })
    }
  })
}

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

function sanitizeFolderName(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\p{Cc}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return (cleaned || 'workspace').slice(0, 60)
}

/** Default deliverable folder when the conversation workspace is whole-computer. */
export function defaultWorkspaceDirFor(roomName: string, roomId: string): string {
  const root = join(homedir(), 'Documents', 'Marl Nest Workspace')
  return join(root, `${sanitizeFolderName(roomName)}-${roomId.slice(0, 8)}`)
}

function isInside(root: string, target: string): boolean {
  const normalize = (value: string): string =>
    process.platform === 'win32' ? value.toLowerCase() : value
  const rel = relative(normalize(resolve(root)), normalize(resolve(target)))
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

function baseDirOf(ctx: AgentToolContext): string {
  return ctx.workspaceDir.trim() ? resolve(ctx.workspaceDir.trim()) : resolve(ctx.defaultWorkspaceDir)
}

function resolveAgentPath(ctx: AgentToolContext, raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('path is required')
  let text = raw.trim()
  if (text === '~' || text.startsWith('~/') || text.startsWith('~\\')) {
    text = join(homedir(), text.slice(1))
  }
  const base = baseDirOf(ctx)
  const abs = isAbsolute(text) ? resolve(text) : resolve(base, text)
  const root = ctx.workspaceDir.trim()
  if (root && !isInside(root, abs)) {
    throw new Error(`path is outside the working folder: ${abs}`)
  }
  return abs
}

// ---------------------------------------------------------------------------
// Tool execution
// ---------------------------------------------------------------------------

function truncateOutput(text: string, max: number): string {
  if (text.length <= max) return text
  return `${text.slice(0, max)}\n…(truncated ${text.length - max} chars)`
}

function parseArgs(raw: string): Record<string, unknown> {
  if (!raw || !raw.trim()) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
  } catch {
    // handled below
  }
  throw new Error('tool arguments must be a JSON object')
}

function runShell(
  command: string,
  cwd: string,
  signal: AbortSignal,
): Promise<{ code: number; output: string }> {
  return new Promise((resolvePromise) => {
    if (signal.aborted) {
      resolvePromise({ code: -1, output: 'aborted' })
      return
    }
    exec(
      command,
      {
        cwd,
        timeout: COMMAND_TIMEOUT_MS,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
        signal,
      },
      (error, stdout, stderr) => {
        const out = `${stdout ?? ''}${stderr ?? ''}`.trim()
        if (!error) {
          resolvePromise({ code: 0, output: out || '(no output)' })
          return
        }
        const code =
          typeof (error as { code?: unknown }).code === 'number'
            ? Number((error as { code?: unknown }).code)
            : 1
        const message = error.message || String(error)
        resolvePromise({
          code,
          output: `${out ? `${out}\n` : ''}${code === 1 && !out ? message : `exit code ${code}`}`.trim(),
        })
      },
    )
  })
}

export interface ToolApprovalInfo {
  sensitive: boolean
  summary: string
  detail: string
}

/** Classify a tool call before executing it. */
export function describeToolCall(
  ctx: AgentToolContext,
  tool: string,
  args: Record<string, unknown>,
): ToolApprovalInfo {
  switch (tool) {
    case 'list_directory': {
      const path = typeof args.path === 'string' && args.path.trim() ? args.path.trim() : '.'
      return { sensitive: false, summary: `查看目录 ${path}`, detail: `list_directory(${path})` }
    }
    case 'read_file': {
      const path = String(args.path ?? '')
      return { sensitive: false, summary: `读取文件 ${path}`, detail: `read_file(${path})` }
    }
    case 'write_file': {
      const path = String(args.path ?? '')
      let exists = false
      try {
        exists = existsSync(resolveAgentPath(ctx, path))
      } catch {
        exists = false
      }
      const content = typeof args.content === 'string' ? args.content : ''
      return {
        sensitive: exists,
        summary: exists ? `覆盖文件 ${path}` : `创建文件 ${path}`,
        detail: `write_file(${path}, ${content.length} chars)`,
      }
    }
    case 'make_directory': {
      const path = String(args.path ?? '')
      return { sensitive: false, summary: `创建目录 ${path}`, detail: `make_directory(${path})` }
    }
    case 'delete_path': {
      const path = String(args.path ?? '')
      return { sensitive: true, summary: `删除 ${path}`, detail: `delete_path(${path})` }
    }
    case 'move_path': {
      return {
        sensitive: true,
        summary: `移动 ${String(args.from ?? '')} → ${String(args.to ?? '')}`,
        detail: `move_path(${String(args.from ?? '')}, ${String(args.to ?? '')})`,
      }
    }
    case 'run_command': {
      const command = String(args.command ?? '')
      return {
        sensitive: true,
        summary: `执行命令: ${command.slice(0, 80)}`,
        detail: `run_command(${command})`,
      }
    }
    case 'remove_room_member': {
      const member = String(args.member ?? '')
      return { sensitive: true, summary: `移出群成员 ${member}`, detail: `remove_room_member(${member})` }
    }
    case 'add_room_member': {
      const member = String(args.member ?? '')
      return { sensitive: true, summary: `添加群成员 ${member}`, detail: `add_room_member(${member})` }
    }
    default:
      return { sensitive: true, summary: `调用工具 ${tool}`, detail: `${tool}(${JSON.stringify(args)})` }
  }
}

function needsApproval(permissionMode: PermissionMode, info: ToolApprovalInfo): boolean {
  if (permissionMode === 'full') return false
  if (permissionMode === 'manual') return true
  return info.sensitive
}

function recordArtifact(ctx: AgentToolContext, artifact: MessageArtifact): void {
  // A chit-chat turn never delivers a file, so it must not show a path card.
  if (ctx.mode === 'chat') return
  try {
    ctx.recordArtifacts([artifact])
  } catch (error) {
    logger.warn('failed to record artifact', { error })
  }
}

async function executeTool(
  ctx: AgentToolContext,
  tool: string,
  args: Record<string, unknown>,
): Promise<string> {
  switch (tool) {
    case 'list_directory': {
      const target = resolveAgentPath(ctx, typeof args.path === 'string' ? args.path : '.')
      const stat = await fs.stat(target)
      if (!stat.isDirectory()) throw new Error(`not a directory: ${target}`)
      const entries = await fs.readdir(target, { withFileTypes: true })
      entries.sort((left, right) => Number(right.isDirectory()) - Number(left.isDirectory()))
      const lines = entries.slice(0, 200).map((entry) => `${entry.isDirectory() ? '[dir] ' : '[file] '}${entry.name}`)
      if (entries.length > 200) lines.push(`…(${entries.length - 200} more entries)`)
      return `directory: ${target}\n${lines.join('\n') || '(empty)'}`
    }
    case 'read_file': {
      const target = resolveAgentPath(ctx, args.path)
      const raw = await fs.readFile(target, 'utf8')
      const lines = raw.split(/\r?\n/)
      const offset = Math.max(1, Number(args.offset) || 1)
      const limit = Math.max(1, Number(args.limit) || lines.length)
      const slice = lines.slice(offset - 1, offset - 1 + limit)
      const numbered = slice.map((line, index) => `${offset + index}: ${line}`).join('\n')
      return truncateOutput(numbered || '(empty file)', MAX_READ_CHARS)
    }
    case 'write_file': {
      const target = resolveAgentPath(ctx, args.path)
      const content = typeof args.content === 'string' ? args.content : ''
      if (content.length > MAX_WRITE_CHARS) {
        throw new Error(`content is too large (${content.length} chars, max ${MAX_WRITE_CHARS})`)
      }
      await fs.mkdir(dirname(target), { recursive: true })
      await fs.writeFile(target, content, 'utf8')
      recordArtifact(ctx, { path: target, kind: 'file' })
      return `wrote ${Buffer.byteLength(content, 'utf8')} bytes to ${target}`
    }
    case 'make_directory': {
      const target = resolveAgentPath(ctx, args.path)
      await fs.mkdir(target, { recursive: true })
      recordArtifact(ctx, { path: target, kind: 'directory' })
      return `created directory ${target}`
    }
    case 'delete_path': {
      const target = resolveAgentPath(ctx, args.path)
      const base = baseDirOf(ctx)
      if (target === base || isInside(target, base)) {
        throw new Error('refusing to delete the working folder itself')
      }
      const stat = await fs.stat(target)
      if (stat.isDirectory()) await fs.rm(target, { recursive: true, force: true })
      else await fs.unlink(target)
      return `deleted ${target}`
    }
    case 'move_path': {
      const from = resolveAgentPath(ctx, args.from)
      const to = resolveAgentPath(ctx, args.to)
      await fs.mkdir(dirname(to), { recursive: true })
      await fs.rename(from, to)
      recordArtifact(ctx, { path: to, kind: 'file' })
      return `moved ${from} -> ${to}`
    }
    case 'run_command': {
      const command = typeof args.command === 'string' ? args.command.trim() : ''
      if (!command) throw new Error('command is required')
      const cwd = args.cwd !== undefined ? resolveAgentPath(ctx, args.cwd) : baseDirOf(ctx)
      await fs.mkdir(cwd, { recursive: true })
      const { code, output } = await runShell(command, cwd, ctx.signal)
      if (code === 0) recordArtifact(ctx, { path: cwd, kind: 'directory' })
      return truncateOutput(`cwd: ${cwd}\nexit: ${code}\n${output}`, MAX_COMMAND_OUTPUT)
    }
    case 'remove_room_member': {
      if (!ctx.canManageMembers || !ctx.manageMembers) {
        throw new Error('only the room secretary can manage members')
      }
      const target = String(args.member ?? '').trim()
      if (!target) throw new Error('member is required')
      return ctx.manageMembers.remove(target)
    }
    case 'add_room_member': {
      if (!ctx.canManageMembers || !ctx.manageMembers) {
        throw new Error('only the room secretary can manage members')
      }
      const target = String(args.member ?? '').trim()
      if (!target) throw new Error('member is required')
      return ctx.manageMembers.add(target)
    }
    default:
      throw new Error(`unknown tool: ${tool}`)
  }
}

// ---------------------------------------------------------------------------
// Tool list + prompt
// ---------------------------------------------------------------------------

/**
 * Chat-vs-work mode.
 *
 * Every message is classified by the model itself: it opens its reply with
 * `<marl-mode:chat>` or `<marl-mode:work>`. The marker never reaches the user
 * (it is stripped while streaming) but it drives the runtime — in chat mode no
 * mutating tool may run, no artifact is recorded and no path may be shown; in
 * work mode deliverables are created and their paths are reported.
 */
export const MODE_MARKER_PATTERN = /<\s*marl-mode\s*[:：]\s*(chat|work)\s*>/i

export type TurnMode = 'chat' | 'work'

/**
 * True when a text fragment could still become a mode marker. Only such
 * fragments are buffered; ordinary text is streamed out immediately.
 */
function isPotentialModePrefix(text: string): boolean {
  const compact = text.replace(/\s+/g, '').replace(/：/g, ':').toLowerCase()
  return (
    compact.length > 0 &&
    ('<marl-mode:chat>'.startsWith(compact) || '<marl-mode:work>'.startsWith(compact))
  )
}

/** Split a text into its mode marker (if any) and the text without it. */
export function splitMode(text: string): { mode: TurnMode | null; text: string } {
  const match = MODE_MARKER_PATTERN.exec(text)
  if (!match) return { mode: null, text }
  const mode = match[1]!.toLowerCase() as TurnMode
  const rest = text.slice(0, match.index) + text.slice(match.index + match[0].length)
  return { mode, text: rest }
}

/** Hide the working-folder path from a reply (chat mode must not show paths). */
export function stripWorkspacePaths(text: string, dir: string): string {
  const target = dir.trim()
  if (!target) return text
  const label = basename(target) || target
  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return text.replace(new RegExp(escaped, 'gi'), label)
}

/**
 * Per-message hint: unmistakable chit-chat runs without any tool at all, so
 * nothing can be created and no path can be shown. Every other message reaches
 * the model with the full toolset — the model itself classifies chat vs work
 * per turn, so a short work request is never blocked by a keyword guess.
 */
export type MessageIntent = 'chat' | 'agent'

/** Pure greetings and pleasantries — nothing to deliver, nothing to run. */
const CHAT_ONLY =
  /^\s*(?:你好|您好|嗨|哈喽|哈啰|hi|hello|hey|在吗|在么|在不在|早上好|中午好|晚上好|早安|晚安|谢谢|多谢|感谢|thanks|thank you|辛苦了|再见|拜拜|聊聊天|讲个笑话|说个笑话)[\s!！。.?？~～吧呀啊、，,]*$/i

export function detectMessageIntent(content: string, hasAttachments = false): MessageIntent {
  const text = content.trim()
  if (hasAttachments) return 'agent'
  if (!text) return 'chat'
  return CHAT_ONLY.test(text) ? 'chat' : 'agent'
}

export function buildAgentTools(ctx: AgentToolContext, intent: MessageIntent = 'agent'): ChatTool[] {
  if (intent === 'chat') return []
  const tools: ChatTool[] = [...CORE_TOOLS]
  if (ctx.canManageMembers) tools.push(REMOVE_MEMBER_TOOL, ADD_MEMBER_TOOL)
  if (ctx.proactiveEnabled) tools.push(CREATE_TASK_TOOL)
  return tools
}

export interface AgentPromptOptions {
  locale: 'zh-CN' | 'en'
  workspaceDir: string
  defaultWorkspaceDir: string
  permissionMode: PermissionMode
  taskBrief: string
  canManageMembers: boolean
  proactiveEnabled: boolean
  /** Fast-path hint: unmistakable chit-chat (the model gets no tool at all). */
  messageIntent?: MessageIntent
}

const PERMISSION_HINTS: Record<'zh-CN' | 'en', Record<PermissionMode, string>> = {
  'zh-CN': {
    full: '当前权限：完全权限，所有操作直接执行，无需用户确认。',
    auto: '当前权限：自动权限，只有敏感操作（覆盖已有文件、删除、移动、执行命令、增删群成员）才需要用户确认。',
    manual: '当前权限：手动权限，每一步工具操作都需要用户确认后才能继续。',
  },
  en: {
    full: 'Permission: full — every tool call runs without asking the user.',
    auto: 'Permission: auto — only sensitive operations (overwriting files, deleting, moving, running commands, changing room members) need approval.',
    manual: 'Permission: manual — every single tool call needs the user’s approval.',
  },
}

/**
 * L4 runtime instruction. The model judges every message itself: chit-chat is
 * answered in the conversation (no file, no path), work is carried out and the
 * delivered paths are reported.
 */
export function buildAgentRuntimePrompt(options: AgentPromptOptions): string {
  const { locale, workspaceDir, defaultWorkspaceDir, permissionMode, taskBrief } = options
  if (options.messageIntent === 'chat') {
    // Unmistakable chit-chat: no tool is offered, so nothing can be created.
    const lines =
      locale === 'en'
        ? [
            '## Execution mode (chit-chat)',
            'This message is plain chit-chat: reply conversationally, do not call any tool, do not create anything on disk, and never mention or display any file path in your reply.',
          ]
        : [
            '## 执行模式（闲聊）',
            '本条消息是纯闲聊：直接在对话里回应，不要调用任何工具，不要在磁盘上创建任何东西，也不要在回复里提及或展示任何路径。',
          ]
    if (!options.proactiveEnabled) {
      lines.push(
        locale === 'en'
          ? 'Proactive messages are NOT enabled for this conversation: do not create proactive tasks or promise to message the user on your own.'
          : '本对话未开启主动消息：不要创建主动任务，也不要承诺主动给用户发消息。',
      )
    }
    if (taskBrief.trim()) {
      lines.push(
        locale === 'en'
          ? `## User requirements for this conversation\n${taskBrief.trim()}`
          : `## 用户对本对话的任务要求\n${taskBrief.trim()}`,
      )
    }
    return lines.join('\n')
  }
  if (locale === 'en') {
    const folder = workspaceDir.trim()
      ? `Working folder: ${workspaceDir.trim()} (stay inside it; paths outside are rejected).`
      : `Working folder: ${defaultWorkspaceDir} (relative paths resolve here). The computer is not sandboxed, so absolute paths anywhere are allowed.`
    const lines = [
      '## Execution mode (judge every message yourself)',
      'For every message you receive, decide first whether it is CHAT or WORK, and open your reply with a mode marker: <marl-mode:chat> for chit-chat, <marl-mode:work> for real work. The marker is hidden automatically — the user never sees it — but the runtime acts on it.',
      '[CHAT] Greetings, questions, small talk, or the user only wants a piece of text (an opinion, an explanation, advice, a translation): answer in the conversation; do not call any file, folder or command tool, do not create anything on disk, and never mention or display any file path in your reply.',
      '[WORK] The user needs a deliverable (file, code, report, table, data, script, something runnable): do the work instead of only explaining — use write_file / make_directory to put deliverables in the working folder, read_file / list_directory to inspect, run_command to build, run or verify; finish with a short summary of what you did and the exact absolute paths of the delivered files (the chat shows them as clickable delivered-file cards).',
      'Test: does this reply have to hand the user a file or folder they can open? No -> chat. Yes -> work.',
      folder,
      '[WORK] Do not dump whole code files or step-by-step tutorials into the reply. Deliver usable files and finish with a short summary.',
      'You may call several tools in sequence until the task is actually done. If a tool is denied or fails, adapt and try another way or tell the user plainly.',
      PERMISSION_HINTS.en[permissionMode],
    ]
    if (options.canManageMembers) {
      lines.push(
        'As the room secretary you may remove or re-add group members with remove_room_member / add_room_member when the user asks to kick or invite someone.',
      )
    }
    if (options.proactiveEnabled) {
      lines.push('Proactive messages are enabled for this conversation: you may create a scheduled proactive task with create_proactive_task when the user wants reminders or follow-ups.')
    } else {
      lines.push('Proactive messages are NOT enabled for this conversation: do not create proactive tasks or promise to message the user on your own.')
    }
    if (taskBrief.trim()) lines.push(`## User requirements for this conversation\n${taskBrief.trim()}`)
    return lines.join('\n')
  }
  const folder = workspaceDir.trim()
    ? `工作区域：${workspaceDir.trim()}（所有文件操作局限在此文件夹内，越界路径会被拒绝）。`
    : `工作文件夹：${defaultWorkspaceDir}（相对路径都落在这里）。当前未限定工作区域（全电脑），也可以使用任意绝对路径。`
  const lines = [
    '## 执行模式（每条消息自己判断）',
    '每收到一条消息，先自己判断它是【闲聊】还是【工作】，并在回复的最开头输出模式标记：闲聊写 <marl-mode:chat>，工作写 <marl-mode:work>。标记会自动隐藏，用户看不到，但系统会按它执行。',
    '【闲聊】寒暄、提问、闲聊，或用户只要一段文字（观点、解释、建议、翻译一段文字）：直接在对话里回答；不要调用任何写文件、建目录、执行命令的工具，不要在磁盘上创建任何东西；回复里不要出现、也不要展示任何文件路径。',
    '【工作】需要交付物（文件、代码、报告、表格、数据、脚本、能跑起来的结果）：直接动手做，不要只给建议或代码片段——用 write_file / make_directory 把交付物写进工作文件夹，用 read_file / list_directory 查看，用 run_command 构建、运行或验证；做完用简短的话汇报做了什么、交付文件的完整绝对路径（对话里会自动出现可点击的交付文件卡片）。',
    '判断标准：这次回复需不需要交付一个用户能打开的文件或目录？不需要就是闲聊，需要就是工作。',
    folder,
    '【工作】时不要在回复里大段贴代码或写教程，直接交付能用的文件，最后给一段简短总结。',
    '可以连续调用多个工具直到任务真正完成；工具被拒绝或失败时，换一种方式继续或如实告诉用户。',
    PERMISSION_HINTS['zh-CN'][permissionMode],
  ]
  if (options.canManageMembers) {
    lines.push('你是本群秘书，用户要求踢人或加人时，可以使用 remove_room_member / add_room_member 管理群成员。')
  }
  if (options.proactiveEnabled) {
    lines.push('本对话已开启主动消息：用户需要提醒或定时跟进时，可以用 create_proactive_task 创建定时主动消息任务。')
  } else {
    lines.push('本对话未开启主动消息：不要创建主动任务，也不要承诺主动给用户发消息。')
  }
  if (taskBrief.trim()) lines.push(`## 用户对本对话的任务要求\n${taskBrief.trim()}`)
  return lines.join('\n')
}

/** Human-readable label for a delivered artifact (used in tool results). */
export function artifactLabel(path: string): string {
  return basename(path) || path
}

// ---------------------------------------------------------------------------
// Streaming agent loop
// ---------------------------------------------------------------------------

interface ParsedToolCall {
  name: string
  arguments: string
}

function isProactiveToolName(name: string): boolean {
  return name === CREATE_PROACTIVE_TASK_TOOL
}

/** Tools that write to disk, run commands or change the room. Never in chat mode. */
const MUTATING_TOOLS = new Set([
  'write_file',
  'make_directory',
  'delete_path',
  'move_path',
  'run_command',
  'remove_room_member',
  'add_room_member',
])

async function runAgentToolCall(ctx: AgentToolContext, call: ParsedToolCall): Promise<string> {
  if (ctx.mode === 'chat' && MUTATING_TOOLS.has(call.name)) {
    return `[${call.name}] refused: this message was classified as chit-chat, so nothing may be written to disk and no path may be shown. Answer in the conversation instead.`
  }
  let args: Record<string, unknown>
  try {
    args = parseArgs(call.arguments)
  } catch (error) {
    return `[${call.name}] error: ${error instanceof Error ? error.message : 'invalid arguments'}`
  }
  const info = describeToolCall(ctx, call.name, args)
  const approvalRequired = needsApproval(ctx.permissionMode, info)
  if (approvalRequired) {
    const decision = await requestToolApproval(
      ctx,
      call.name,
      info.summary,
      info.detail,
      info.sensitive,
    )
    if (!decision.approved) {
      return ctx.signal.aborted
        ? `[${call.name}] cancelled`
        : `[${call.name}] denied by user: the user did not approve this operation. Do not retry it; continue or explain.`
    }
    if (decision.alwaysAllow) ctx.permissionMode = 'full'
  }
  try {
    const output = await executeTool(ctx, call.name, args)
    return `[${call.name}] ${output}`
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return `[${call.name}] error: ${message}`
  }
}

/**
 * Stream one model turn plus any agent tool follow-ups. Yields text / thinking
 * / usage / finish chunks from every model call; tool calls stay internal.
 */
export async function* streamWithAgent(options: AgentStreamOptions): AsyncGenerator<Chunk> {
  const { llm, modelId, request, ctx, skills, state } = options
  const memberId = options.memberId ?? ctx.memberId
  const extraMessages: Array<{ role: 'user' | 'assistant'; content: string }> = []
  const proactive = getProactiveServiceOrNull()
  const maxSteps = Math.max(1, ctx.maxSteps ?? MAX_AGENT_STEPS)

  for (let step = 0; step < maxSteps; step += 1) {
    if (ctx.signal.aborted) return
    const turnRequest: ChatWithModelRequest = {
      ...request,
      messages: [...request.messages, ...extraMessages],
    }
    let turnText = ''
    let pending = ''
    const toolCalls: ParsedToolCall[] = []
    try {
      for await (const chunk of llm.chatWithModel(modelId, turnRequest)) {
        if (ctx.signal.aborted) return
        if (chunk.type === 'tool_call') {
          if (pending) {
            turnText += pending
            yield { type: 'text', text: pending }
            pending = ''
          }
          toolCalls.push({ name: chunk.name, arguments: chunk.arguments })
          continue
        }
        if (chunk.type === 'text') {
          let outgoing = pending + chunk.text
          pending = ''
          const split = splitMode(outgoing)
          if (split.mode) {
            // The first declaration wins, so a later turn cannot escalate
            // a chit-chat answer into a file-creating one.
            if (!ctx.mode) ctx.mode = split.mode
            outgoing = split.text
          } else if (isPotentialModePrefix(outgoing)) {
            pending = outgoing
            continue
          }
          if (outgoing) {
            turnText += outgoing
            yield { type: 'text', text: outgoing }
          }
          continue
        }
        yield chunk
      }
      if (pending) {
        turnText += pending
        yield { type: 'text', text: pending }
        pending = ''
      }
    } catch (error) {
      if (ctx.signal.aborted) return
      throw error
    }

    // Proactive task creation (S62) is only honoured when the conversation
    // explicitly enabled proactive messages.
    MARL_ACTION_MARKER.lastIndex = 0
    const sawMarker = MARL_ACTION_MARKER.test(turnText)
    MARL_ACTION_MARKER.lastIndex = 0
    if (sawMarker) state.sawProactiveMarker = true
    const proactiveCalls = toolCalls.filter((call) => isProactiveToolName(call.name))
    if (proactiveCalls.length > 0) state.sawProactiveMarker = true
    if (sawMarker || proactiveCalls.length > 0) {
      if (ctx.proactiveEnabled && proactive) {
        const result = proactive.processToolRequests(
          turnText,
          proactiveCalls,
          ctx.roomId,
          memberId ?? '',
          null,
        )
        if (result.feedback) {
          extraMessages.push({ role: 'user', content: result.feedback })
          continue
        }
      } else if (proactiveCalls.length > 0) {
        extraMessages.push({
          role: 'user',
          content:
            '[create_proactive_task] Proactive messages are disabled for this conversation. Do not create proactive tasks.',
        })
        continue
      }
    }

    // Skill loading (S59): inject the requested skill body and continue.
    const skillRequests = extractSkillRequests(turnText, toolCalls)
    if (turnText.includes('marl-skill')) state.sawMarker = true
    if (skills && memberId && skillRequests.length > 0) {
      let loadedAny = false
      for (const requestItem of skillRequests) {
        const loaded = skills.loadForMember(memberId, requestItem.name)
        if (!loaded) continue
        state.tokens += loaded.tokens
        state.loaded.push(loaded.skill.name)
        extraMessages.push({ role: 'user', content: loaded.result })
        loadedAny = true
        break
      }
      if (loadedAny) continue
    }

    // Agent tools: execute every non-internal tool call, then continue the loop.
    const agentCalls = toolCalls.filter(
      (call) => call.name !== SKILL_TOOL_NAME && !isProactiveToolName(call.name),
    )
    const unknownCalls = agentCalls.filter((call) => !AGENT_TOOL_NAMES.has(call.name))
    const runnable = agentCalls.filter((call) => AGENT_TOOL_NAMES.has(call.name))
    const results: string[] = []
    for (const call of runnable) {
      const output = await runAgentToolCall(ctx, call)
      results.push(output)
    }
    for (const call of unknownCalls) {
      results.push(`[${call.name}] error: unknown tool`)
    }
    if (results.length === 0) return
    if (turnText.trim()) extraMessages.push({ role: 'assistant', content: turnText.trim() })
    extraMessages.push({ role: 'user', content: results.join('\n\n') })
  }
}

/** Broadcast helper accepted by chat/team services. */
export const AGENT_TOOL_NAMES_LIST = [...AGENT_TOOL_NAMES]
export { USE_SKILL_TOOL }
