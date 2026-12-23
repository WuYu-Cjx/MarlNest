/**
 * SQLite migrations (S08/S09).
 *
 * Each entry is a single `user_version` step. The migrator in `index.ts` runs
 * every SQL string inside a transaction, one version at a time, and bumps
 * `PRAGMA user_version` only after a full step succeeds. A failing step rolls
 * back atomically and aborts startup.
 *
 * Version 1 builds all 17 tables + indexes from PLAN 5.7 in one shot. Keep the
 * DDL in column-list order so it stays diffable against `docs/PLAN.md` §5.7.
 */

export interface Migration {
  version: number
  name: string
  sql: string
  /** Rebuilds an FK-referenced table; runner disables foreign keys around it. */
  fkOff?: boolean
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial schema (17 tables)',
    sql: `
-- providers
CREATE TABLE providers (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL,
  name        TEXT NOT NULL,
  base_url    TEXT,
  api_key_enc TEXT,
  enabled     INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL
);

-- models
CREATE TABLE models (
  id               TEXT PRIMARY KEY,
  provider_id      TEXT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  model_key        TEXT NOT NULL,
  display_name     TEXT NOT NULL,
  ctx_window       INTEGER NOT NULL DEFAULT 0,
  price_in         REAL NOT NULL DEFAULT 0,
  price_out        REAL NOT NULL DEFAULT 0,
  currency         TEXT NOT NULL DEFAULT 'USD',
  capabilities_json TEXT NOT NULL DEFAULT '{}',
  enabled          INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX idx_models_provider_id ON models(provider_id);

-- positions
CREATE TABLE positions (
  id             TEXT PRIMARY KEY,
  key            TEXT NOT NULL UNIQUE,
  name_i18n_key  TEXT,
  name_raw       TEXT,
  system_prompt  TEXT NOT NULL DEFAULT '',
  icon           TEXT NOT NULL DEFAULT '',
  color          TEXT NOT NULL DEFAULT '',
  sort           INTEGER NOT NULL DEFAULT 0,
  is_builtin     INTEGER NOT NULL DEFAULT 0
);

-- members
CREATE TABLE members (
  id                 TEXT PRIMARY KEY,
  name               TEXT NOT NULL,
  avatar             TEXT NOT NULL DEFAULT '',
  color              TEXT NOT NULL DEFAULT '',
  position_id        TEXT NOT NULL REFERENCES positions(id),
  model_id           TEXT NOT NULL REFERENCES models(id),
  system_prompt_addon TEXT NOT NULL DEFAULT '',
  reports_to         TEXT REFERENCES members(id),
  can_be_secretary   INTEGER NOT NULL DEFAULT 1,
  created_at         TEXT NOT NULL
);
CREATE INDEX idx_members_position_id ON members(position_id);
CREATE INDEX idx_members_model_id ON members(model_id);
CREATE INDEX idx_members_reports_to ON members(reports_to);

-- rooms
CREATE TABLE rooms (
  id                  TEXT PRIMARY KEY,
  type                TEXT NOT NULL CHECK (type IN ('direct','team')),
  name                TEXT NOT NULL,
  mode                TEXT CHECK (mode IN ('roundtable','orchestrated')),
  secretary_member_id TEXT REFERENCES members(id),
  max_rounds          INTEGER NOT NULL DEFAULT 0,
  token_budget        INTEGER NOT NULL DEFAULT 0,
  created_at          TEXT NOT NULL
);
CREATE INDEX idx_rooms_secretary ON rooms(secretary_member_id);

-- room_members
CREATE TABLE room_members (
  room_id   TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  joined_at TEXT NOT NULL,
  PRIMARY KEY (room_id, member_id)
);

-- messages
CREATE TABLE messages (
  id         TEXT PRIMARY KEY,
  room_id    TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  member_id  TEXT REFERENCES members(id),
  role       TEXT NOT NULL CHECK (role IN ('user','assistant','system','task_card')),
  content    TEXT NOT NULL DEFAULT '',
  thinking   TEXT NOT NULL DEFAULT '',
  status     TEXT NOT NULL DEFAULT 'done' CHECK (status IN ('streaming','done','paused','paused_limit','cancelled','timeout','error')),
  model_id   TEXT REFERENCES models(id),
  tokens_in  INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  ttft_ms    INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  cost_usd   REAL NOT NULL DEFAULT 0,
  run_id     TEXT REFERENCES runs(id),
  created_at TEXT NOT NULL,
  reply_to   TEXT REFERENCES messages(id)
);
CREATE INDEX idx_messages_room_created ON messages(room_id, created_at);
CREATE INDEX idx_messages_run_id ON messages(run_id);

-- runs
CREATE TABLE runs (
  id          TEXT PRIMARY KEY,
  room_id     TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('direct','roundtable','orchestrated')),
  status      TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running','paused','paused_limit','done','cancelled','failed')),
  cursor_json TEXT NOT NULL DEFAULT '{}',
  started_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX idx_runs_room_id ON runs(room_id);

-- tasks
CREATE TABLE tasks (
  id                 TEXT PRIMARY KEY,
  room_id            TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  assignee_id        TEXT NOT NULL REFERENCES members(id),
  title              TEXT NOT NULL,
  brief              TEXT NOT NULL DEFAULT '',
  status             TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','running','done','paused','cancelled','failed')),
  result_message_id  TEXT REFERENCES messages(id),
  created_at         TEXT NOT NULL,
  done_at            TEXT
);
CREATE INDEX idx_tasks_room_id ON tasks(room_id);
CREATE INDEX idx_tasks_assignee ON tasks(assignee_id);

-- attachments
CREATE TABLE attachments (
  id             TEXT PRIMARY KEY,
  room_id        TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  message_id     TEXT REFERENCES messages(id),
  kind           TEXT NOT NULL CHECK (kind IN ('image','video','file')),
  file_name      TEXT NOT NULL,
  mime           TEXT NOT NULL DEFAULT '',
  size_bytes     INTEGER NOT NULL DEFAULT 0,
  sha256         TEXT NOT NULL,
  stored_path    TEXT NOT NULL,
  thumb_path     TEXT,
  width          INTEGER NOT NULL DEFAULT 0,
  height         INTEGER NOT NULL DEFAULT 0,
  duration_ms    INTEGER NOT NULL DEFAULT 0,
  frames_json    TEXT NOT NULL DEFAULT '[]',
  extracted_text TEXT NOT NULL DEFAULT '',
  created_at     TEXT NOT NULL
);
CREATE INDEX idx_attachments_message_id ON attachments(message_id);
CREATE INDEX idx_attachments_sha256 ON attachments(sha256);

-- usage_logs
CREATE TABLE usage_logs (
  id          TEXT PRIMARY KEY,
  ts          TEXT NOT NULL,
  room_id     TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  member_id   TEXT REFERENCES members(id),
  model_id    TEXT REFERENCES models(id),
  provider_id TEXT REFERENCES providers(id),
  message_id  TEXT REFERENCES messages(id),
  kind        TEXT NOT NULL CHECK (kind IN ('chat','secretary','memory','proactive')),
  tokens_in   INTEGER NOT NULL DEFAULT 0,
  tokens_out  INTEGER NOT NULL DEFAULT 0,
  cost_usd    REAL NOT NULL DEFAULT 0,
  ttft_ms     INTEGER NOT NULL DEFAULT 0,
  latency_ms  INTEGER NOT NULL DEFAULT 0,
  ok          INTEGER NOT NULL DEFAULT 1,
  error_code  TEXT
);
CREATE INDEX idx_usage_logs_ts ON usage_logs(ts);
CREATE INDEX idx_usage_logs_room_ts ON usage_logs(room_id, ts);
CREATE INDEX idx_usage_logs_member_ts ON usage_logs(member_id, ts);

-- memories
CREATE TABLE memories (
  id                TEXT PRIMARY KEY,
  member_id         TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  content           TEXT NOT NULL,
  kind              TEXT NOT NULL CHECK (kind IN ('fact','preference','instruction')),
  source_message_id TEXT REFERENCES messages(id),
  pinned            INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  last_used_at      TEXT,
  use_count         INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_memories_member ON memories(member_id);

-- proactive_tasks
CREATE TABLE proactive_tasks (
  id                    TEXT PRIMARY KEY,
  title                 TEXT NOT NULL,
  owner_member_id       TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  room_id               TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  schedule_kind         TEXT NOT NULL CHECK (schedule_kind IN ('once','daily','weekly','monthly','interval')),
  schedule_expr         TEXT NOT NULL DEFAULT '',
  prompt                TEXT NOT NULL DEFAULT '',
  enabled               INTEGER NOT NULL DEFAULT 1,
  next_run_at           TEXT NOT NULL,
  last_run_at           TEXT,
  last_status           TEXT,
  last_result_message_id TEXT REFERENCES messages(id),
  created_by            TEXT NOT NULL DEFAULT 'user' CHECK (created_by IN ('user','ai')),
  source_message_id     TEXT,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);
CREATE INDEX idx_proactive_tasks_next_run ON proactive_tasks(next_run_at);
CREATE INDEX idx_proactive_tasks_owner ON proactive_tasks(owner_member_id);

-- skills
CREATE TABLE skills (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  version      TEXT,
  author       TEXT,
  source       TEXT NOT NULL CHECK (source IN ('builtin','imported')),
  content_hash TEXT NOT NULL DEFAULT '',
  dir_path     TEXT NOT NULL DEFAULT '',
  enabled      INTEGER NOT NULL DEFAULT 1,
  trust        TEXT NOT NULL DEFAULT 'verified' CHECK (trust IN ('verified','unverified')),
  risk_ack_at  TEXT,
  body_tokens  INTEGER NOT NULL DEFAULT 0,
  file_count   INTEGER NOT NULL DEFAULT 0,
  size_bytes   INTEGER NOT NULL DEFAULT 0,
  imported_at  TEXT
);

-- member_skills
CREATE TABLE member_skills (
  member_id   TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  skill_id    TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
  attached_at TEXT NOT NULL,
  PRIMARY KEY (member_id, skill_id)
);

-- limit_events
CREATE TABLE limit_events (
  id            TEXT PRIMARY KEY,
  ts            TEXT NOT NULL,
  kind          TEXT NOT NULL CHECK (kind IN ('warn','block','confirm','raise','deny')),
  room_id       TEXT,
  used_at_ts    INTEGER NOT NULL DEFAULT 0,
  limit_value   INTEGER NOT NULL DEFAULT 0,
  note          TEXT,
  granted_tokens INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_limit_events_ts ON limit_events(ts);

-- settings
CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`,
  },
  {
    version: 2,
    name: 'direct chat bindings, quote snapshots and context breakdown',
    sql: `
ALTER TABLE rooms ADD COLUMN model_id TEXT REFERENCES models(id);
ALTER TABLE messages ADD COLUMN reply_snapshot TEXT NOT NULL DEFAULT '';
ALTER TABLE messages ADD COLUMN error_code TEXT;
ALTER TABLE usage_logs ADD COLUMN context_json TEXT NOT NULL DEFAULT '{}';
CREATE INDEX idx_usage_logs_message ON usage_logs(message_id);
`,
  },
  {
    version: 3,
    name: 'attachment extraction status and notes (S30)',
    sql: `
ALTER TABLE attachments ADD COLUMN extract_status TEXT NOT NULL DEFAULT 'none';
ALTER TABLE attachments ADD COLUMN extract_note TEXT NOT NULL DEFAULT '';
`,
  },
  {
    version: 4,
    name: 'memory superseded flag (S41)',
    sql: `
ALTER TABLE memories ADD COLUMN superseded INTEGER NOT NULL DEFAULT 0;
CREATE INDEX idx_memories_member_active ON memories(member_id, superseded);
`,
  },
  {
    version: 5,
    name: 'one-answer flag on messages (S44)',
    sql: `
ALTER TABLE messages ADD COLUMN is_one_answer INTEGER NOT NULL DEFAULT 0;
CREATE INDEX idx_messages_one_answer ON messages(room_id, is_one_answer);
`,
  },
  {
    version: 6,
    name: 'proactive message flag (S63)',
    sql: `
ALTER TABLE messages ADD COLUMN is_proactive INTEGER NOT NULL DEFAULT 0;
CREATE INDEX idx_messages_proactive ON messages(room_id, is_proactive);
`,
  },
  {
    version: 7,
    name: 'proactive run kind (S61)',
    fkOff: true,
    sql: `
CREATE TABLE runs_v7 (
  id          TEXT PRIMARY KEY,
  room_id     TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('direct','roundtable','orchestrated','proactive')),
  status      TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running','paused','paused_limit','done','cancelled','failed')),
  cursor_json TEXT NOT NULL DEFAULT '{}',
  started_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
INSERT INTO runs_v7 (id, room_id, kind, status, cursor_json, started_at, updated_at)
  SELECT id, room_id, kind, status, cursor_json, started_at, updated_at FROM runs;
DROP TABLE runs;
ALTER TABLE runs_v7 RENAME TO runs;
CREATE INDEX idx_runs_room_id ON runs(room_id);
`,
  },
  {
    version: 8,
    name: 'keep usage logs when rooms are cleared (S64)',
    fkOff: true,
    sql: `
CREATE TABLE usage_logs_v8 (
  id          TEXT PRIMARY KEY,
  ts          TEXT NOT NULL,
  room_id     TEXT REFERENCES rooms(id) ON DELETE SET NULL,
  member_id   TEXT REFERENCES members(id),
  model_id    TEXT REFERENCES models(id),
  provider_id TEXT REFERENCES providers(id),
  message_id  TEXT REFERENCES messages(id),
  kind        TEXT NOT NULL CHECK (kind IN ('chat','secretary','memory','proactive')),
  tokens_in   INTEGER NOT NULL DEFAULT 0,
  tokens_out  INTEGER NOT NULL DEFAULT 0,
  cost_usd    REAL NOT NULL DEFAULT 0,
  ttft_ms     INTEGER NOT NULL DEFAULT 0,
  latency_ms  INTEGER NOT NULL DEFAULT 0,
  ok          INTEGER NOT NULL DEFAULT 1,
  error_code  TEXT,
  context_json TEXT NOT NULL DEFAULT '{}'
);
INSERT INTO usage_logs_v8
  (id, ts, room_id, member_id, model_id, provider_id, message_id, kind, tokens_in, tokens_out,
   cost_usd, ttft_ms, latency_ms, ok, error_code, context_json)
  SELECT id, ts, room_id, member_id, model_id, provider_id, message_id, kind, tokens_in, tokens_out,
   cost_usd, ttft_ms, latency_ms, ok, error_code, context_json FROM usage_logs;
DROP TABLE usage_logs;
ALTER TABLE usage_logs_v8 RENAME TO usage_logs;
CREATE INDEX idx_usage_logs_ts ON usage_logs(ts);
CREATE INDEX idx_usage_logs_room_ts ON usage_logs(room_id, ts);
CREATE INDEX idx_usage_logs_member_ts ON usage_logs(member_id, ts);
CREATE INDEX idx_usage_logs_message_id ON usage_logs(message_id);
`,
  },
  {
    version: 9,
    name: 'team rooms default to multi-round discussion',
    sql: `
UPDATE rooms SET max_rounds = 2 WHERE type = 'team' AND max_rounds <= 1;
`,
  },
  {
    version: 10,
    name: 'conversation settings, member DMs, agent approvals and artifacts',
    sql: `
ALTER TABLE rooms ADD COLUMN member_id TEXT REFERENCES members(id);
ALTER TABLE rooms ADD COLUMN permission_mode TEXT NOT NULL DEFAULT 'auto';
ALTER TABLE rooms ADD COLUMN workspace_dir TEXT NOT NULL DEFAULT '';
ALTER TABLE rooms ADD COLUMN task_brief TEXT NOT NULL DEFAULT '';
ALTER TABLE rooms ADD COLUMN proactive_enabled INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX idx_rooms_direct_member ON rooms(member_id) WHERE type = 'direct' AND member_id IS NOT NULL;
CREATE INDEX idx_rooms_member ON rooms(member_id);
ALTER TABLE messages ADD COLUMN artifacts_json TEXT NOT NULL DEFAULT '[]';
`,
  },
]
