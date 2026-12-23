/**
 * Shared entity types for the data layer (S10).
 *
 * These mirror the SQLite DDL in `electron/services/db/migrations.ts` (PLAN 5.7).
 * Fields are `snake_case` to match column names 1:1 so repositories stay a thin
 * typed mapping over SQL. `created_at`/`ts` columns are stored as ISO-8601 UTC
 * strings (TEXT) to avoid SQLite date-fragmentation across the app.
 */

// ---------------------------------------------------------------------------
// Providers & models
// ---------------------------------------------------------------------------

export type ProviderKind =
  'openai' | 'anthropic' | 'gemini' | 'openai_compat' | 'openrouter' | 'ollama'

export interface Provider {
  id: string
  kind: ProviderKind
  name: string
  base_url: string | null
  api_key_enc: string | null
  enabled: 0 | 1
  created_at: string
}

export interface Model {
  id: string
  provider_id: string
  model_key: string
  display_name: string
  ctx_window: number
  price_in: number
  price_out: number
  currency: string
  capabilities_json: string
  enabled: 0 | 1
}

// ---------------------------------------------------------------------------
// Positions
// ---------------------------------------------------------------------------

export interface Position {
  id: string
  key: string
  name_i18n_key: string | null
  name_raw: string | null
  system_prompt: string
  icon: string
  color: string
  sort: number
  is_builtin: 0 | 1
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------

export interface Member {
  id: string
  name: string
  avatar: string
  color: string
  position_id: string
  model_id: string
  system_prompt_addon: string
  reports_to: string | null
  can_be_secretary: 0 | 1
  created_at: string
}

// ---------------------------------------------------------------------------
// Rooms & membership
// ---------------------------------------------------------------------------

export type RoomType = 'direct' | 'team'
export type RoomMode = 'roundtable' | 'orchestrated'
/** Per-conversation tool permission: full = no prompts, auto = sensitive only, manual = every step. */
export type PermissionMode = 'full' | 'auto' | 'manual'

export interface Room {
  id: string
  type: RoomType
  name: string
  mode: RoomMode | null
  secretary_member_id: string | null
  max_rounds: number
  token_budget: number
  /** Direct rooms bind one model; team rooms leave this null (S22). */
  model_id: string | null
  /** Member that owns a direct room (private chat with an AI employee). */
  member_id: string | null
  permission_mode: PermissionMode
  /** Working directory for agent tools; empty string = whole computer. */
  workspace_dir: string
  /** Persistent task requirements for this conversation. */
  task_brief: string
  /** 1 when the user allowed proactive messages in this conversation. */
  proactive_enabled: number
  created_at: string
}

export interface RoomMember {
  room_id: string
  member_id: string
  joined_at: string
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

export type MessageRole = 'user' | 'assistant' | 'system' | 'task_card'
export type MessageStatus =
  'streaming' | 'done' | 'paused' | 'paused_limit' | 'cancelled' | 'timeout' | 'error'

export interface Message {
  id: string
  room_id: string
  member_id: string | null
  role: MessageRole
  content: string
  thinking: string
  status: MessageStatus
  model_id: string | null
  tokens_in: number
  tokens_out: number
  ttft_ms: number
  latency_ms: number
  cost_usd: number
  run_id: string | null
  created_at: string
  reply_to: string | null
  /** JSON snapshot of the quoted message (S26); empty string when not a reply. */
  reply_snapshot: string
  /** Last classified streaming error code, when status is error/timeout. */
  error_code: string | null
  /** One answer produced by the secretary after aggregation (S44). */
  is_one_answer: number
  /** Message emitted by a proactive task (S63). */
  is_proactive: number
  /** JSON array of files/folders produced by agent tools during this turn. */
  artifacts_json: string
}

// ---------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------

export type RunKind = 'direct' | 'roundtable' | 'orchestrated' | 'proactive'
export type RunStatus = 'running' | 'paused' | 'paused_limit' | 'done' | 'cancelled' | 'failed'

export interface Run {
  id: string
  room_id: string
  kind: RunKind
  status: RunStatus
  cursor_json: string
  started_at: string
  updated_at: string
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

export type TaskStatus = 'pending' | 'running' | 'done' | 'paused' | 'cancelled' | 'failed'

export interface Task {
  id: string
  room_id: string
  assignee_id: string
  title: string
  brief: string
  status: TaskStatus
  result_message_id: string | null
  created_at: string
  done_at: string | null
}

// ---------------------------------------------------------------------------
// Attachments
// ---------------------------------------------------------------------------

export type AttachmentKind = 'image' | 'video' | 'file'

export interface Attachment {
  id: string
  room_id: string
  message_id: string | null
  kind: AttachmentKind
  file_name: string
  mime: string
  size_bytes: number
  sha256: string
  stored_path: string
  thumb_path: string | null
  width: number
  height: number
  duration_ms: number
  frames_json: string
  extracted_text: string
  /** Text-extraction outcome (S30): none | pending | done | truncated | empty | unsupported | failed. */
  extract_status: string
  /** Extra note for the UI, e.g. `scanned` when a PDF has no text layer. */
  extract_note: string
  created_at: string
}

// ---------------------------------------------------------------------------
// Usage logs
// ---------------------------------------------------------------------------

export type UsageKind = 'chat' | 'secretary' | 'memory' | 'proactive'

export interface UsageLog {
  id: string
  ts: string
  /** Null after the room was cleared (S64); the log itself is kept. */
  room_id: string | null
  member_id: string | null
  model_id: string | null
  provider_id: string | null
  message_id: string | null
  kind: UsageKind
  tokens_in: number
  tokens_out: number
  cost_usd: number
  ttft_ms: number
  latency_ms: number
  ok: 0 | 1
  error_code: string | null
  /** JSON context breakdown captured with the request (S25). */
  context_json: string
}

// ---------------------------------------------------------------------------
// Memories
// ---------------------------------------------------------------------------

export type MemoryKind = 'fact' | 'preference' | 'instruction'

export interface Memory {
  id: string
  member_id: string
  content: string
  kind: MemoryKind
  source_message_id: string | null
  pinned: 0 | 1
  /** Set when a newer conflicting memory replaced this one (S41). */
  superseded: 0 | 1
  created_at: string
  updated_at: string
  last_used_at: string | null
  use_count: number
}

// ---------------------------------------------------------------------------
// Proactive tasks
// ---------------------------------------------------------------------------

export type ScheduleKind = 'once' | 'daily' | 'weekly' | 'monthly' | 'interval'
export type ProactiveCreatedBy = 'user' | 'ai'

export interface ProactiveTask {
  id: string
  title: string
  owner_member_id: string
  room_id: string
  schedule_kind: ScheduleKind
  schedule_expr: string
  prompt: string
  enabled: 0 | 1
  next_run_at: string
  last_run_at: string | null
  last_status: string | null
  last_result_message_id: string | null
  created_by: ProactiveCreatedBy
  source_message_id: string | null
  created_at: string
  updated_at: string
}

// ---------------------------------------------------------------------------
// Skills
// ---------------------------------------------------------------------------

export type SkillSource = 'builtin' | 'imported'
export type SkillTrust = 'verified' | 'unverified'

export interface Skill {
  id: string
  name: string
  description: string
  version: string | null
  author: string | null
  source: SkillSource
  content_hash: string
  dir_path: string
  enabled: 0 | 1
  trust: SkillTrust
  risk_ack_at: string | null
  body_tokens: number
  file_count: number
  size_bytes: number
  imported_at: string | null
}

export interface MemberSkill {
  member_id: string
  skill_id: string
  attached_at: string
}

// ---------------------------------------------------------------------------
// Limit events
// ---------------------------------------------------------------------------

export type LimitEventKind = 'warn' | 'block' | 'confirm' | 'raise' | 'deny'

export interface LimitEvent {
  id: string
  ts: string
  kind: LimitEventKind
  room_id: string | null
  used_at_ts: number
  limit_value: number
  note: string | null
  granted_tokens: number
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export interface SettingRow {
  key: string
  value: string
}
