/**
 * Secretary orchestration protocol (S42–S44).
 *
 * Pure helpers live here so the JSON contract can be unit-tested without a
 * database or a live LLM. `team.ts` owns persistence, streaming and run state.
 *
 * The secretary is asked for one JSON object:
 *   { "understanding": "...",
 *     "tasks": [{ "assignee": "<member id>", "title": "...", "brief": "..." }],
 *     "answer_now": false }
 *
 * A bad plan is retried once by the caller; two failures degrade the run to a
 * free discussion with a visible notice.
 */
import { truncateChars } from '@shared/chat'

export const ORCHESTRATION_MAX_TASKS = 6
export const ORCHESTRATION_TASK_TIMEOUT_MS = 120_000
export const ORCHESTRATION_CONCURRENCY = 3
export const TASK_TITLE_MAX = 120
export const TASK_BRIEF_MAX = 2000

export interface DecomposedTask {
  assignee: string
  title: string
  brief: string
}

export interface TaskPlan {
  understanding: string
  tasks: DecomposedTask[]
  answerNow: boolean
}

export type ParseTaskPlanResult = { ok: true; plan: TaskPlan } | { ok: false; reason: string }

/** Remove a single leading/trailing markdown code fence around JSON. */
export function stripCodeFence(raw: string): string {
  const text = raw.trim()
  const fenced = /^```(?:json)?\s*\n?([\s\S]*?)\n?```\s*$/i.exec(text)
  return (fenced ? (fenced[1] ?? '') : text).trim()
}

function asNonEmptyString(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (!text || Array.from(text).length > max) return null
  return text
}

/**
 * Parse and validate a secretary plan. Unknown members are rejected (not
 * silently dropped) so a hallucinated assignee can be retried. Task count is
 * capped at ORCHESTRATION_MAX_TASKS. `answer_now=true` with no tasks is valid
 * (the secretary answers directly).
 */
export function parseTaskPlan(raw: string, allowedMemberIds: string[]): ParseTaskPlanResult {
  const cleaned = stripCodeFence(raw)
  if (!cleaned) return { ok: false, reason: 'empty_plan' }
  let parsed: unknown
  try {
    parsed = JSON.parse(cleaned)
  } catch {
    return { ok: false, reason: 'invalid_json' }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, reason: 'not_an_object' }
  }
  const record = parsed as Record<string, unknown>
  const understanding = typeof record.understanding === 'string' ? record.understanding.trim() : ''
  const answerNow = record.answer_now === true
  const tasksRaw = record.tasks === undefined ? [] : record.tasks
  if (!Array.isArray(tasksRaw)) return { ok: false, reason: 'tasks_not_array' }
  if (tasksRaw.length > ORCHESTRATION_MAX_TASKS) return { ok: false, reason: 'too_many_tasks' }

  const allowed = new Set(allowedMemberIds)
  const tasks: DecomposedTask[] = []
  for (const item of tasksRaw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, reason: 'task_not_object' }
    }
    const row = item as Record<string, unknown>
    if (typeof row.assignee !== 'string' || !allowed.has(row.assignee)) {
      return { ok: false, reason: 'unknown_assignee' }
    }
    const title = asNonEmptyString(row.title, TASK_TITLE_MAX)
    if (!title) return { ok: false, reason: 'invalid_task_title' }
    const brief = typeof row.brief === 'string' ? row.brief.trim() : ''
    if (Array.from(brief).length > TASK_BRIEF_MAX) return { ok: false, reason: 'brief_too_long' }
    tasks.push({ assignee: row.assignee, title, brief })
  }
  if (tasks.length === 0 && !answerNow) return { ok: false, reason: 'no_tasks' }
  return { ok: true, plan: { understanding, tasks, answerNow } }
}

function rosterLines(roster: Array<{ memberId: string; name: string; position: string }>): string {
  return roster.map((item) => `- ${item.memberId} | ${item.name} | ${item.position}`).join('\n')
}

/** L4 instruction that asks the secretary to decompose one user request. */
export function buildDecompositionInstruction(
  locale: 'zh-CN' | 'en',
  roster: Array<{ memberId: string; name: string; position: string }>,
  summary: string,
  budget: string,
  retryHint?: string,
): string {
  const members = rosterLines(roster)
  const trimmedSummary = truncateChars(summary, 2000)
  if (locale === 'en') {
    return [
      'As the secretary, turn the user request into a task plan.',
      'Return ONLY one JSON object, no prose and no code fences:',
      '{"understanding":"...","tasks":[{"assignee":"<member id>","title":"...","brief":"..."}],"answer_now":false}',
      `Available members (id | name | position):\n${members || '(none)'}`,
      `Recent group summary:\n${trimmedSummary || '(none)'}`,
      `Budget / limits: ${budget || 'none'}`,
      `Rules: every assignee must be one of the member ids above; at most ${ORCHESTRATION_MAX_TASKS} tasks; set answer_now=true with an empty tasks array when no dispatch is needed.`,
      retryHint ? `The previous attempt was invalid (${retryHint}). Correct it now.` : '',
    ]
      .filter(Boolean)
      .join('\n')
  }
  return [
    '你是秘书。请把用户需求拆成任务计划。',
    '只输出一个 JSON 对象，不要输出任何解释或代码块标记：',
    '{"understanding":"...","tasks":[{"assignee":"<成员 id>","title":"...","brief":"..."}],"answer_now":false}',
    `可派成员（id | 姓名 | 岗位）：\n${members || '（无）'}`,
    `群聊最近摘要：\n${trimmedSummary || '（无）'}`,
    `预算 / 上限：${budget || '无'}`,
    `规则：assignee 必须是上面的成员 id；任务数不超过 ${ORCHESTRATION_MAX_TASKS}；无需派活时 answer_now=true 且 tasks 为空数组。`,
    retryHint ? `上一次输出无效（${retryHint}），请修正后重出。` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

/**
 * L4 instruction for the secretary when its own plan says `answer_now`:
 * no dispatch is needed, so the secretary answers the user directly instead
 * of emitting a four-section aggregation of an empty task list.
 */
export function buildDirectAnswerInstruction(
  locale: 'zh-CN' | 'en',
  understanding: string,
): string {
  if (locale === 'en') {
    return [
      'You are the secretary. The user asked the room a question that needs no task dispatch.',
      'Answer the original request directly and concisely as yourself.',
      'Do not write an "Unified answer" heading, a four-section report, or a summary of member results.',
      `Your reading of the request: ${understanding || '(none)'}`,
    ].join('\n')
  }
  return [
    '你是秘书。用户的问题不需要派活。',
    '直接以你自己的身份简短回答用户原始需求，不要写「统一答案」标题，也不要套四段式汇报或成员结论汇总。',
    `对需求的理解：${understanding || '（无）'}`,
  ].join('\n')
}

/** L4 instruction appended to a member's own task turn. */
export function buildMemberTaskInstruction(
  locale: 'zh-CN' | 'en',
  requirement: string,
  task: DecomposedTask,
  summary: string,
): string {
  const trimmed = truncateChars(summary, 1200)
  if (locale === 'en') {
    return [
      'Original user request:',
      truncateChars(requirement, 2000),
      'Your assigned task:',
      `Title: ${task.title}`,
      `Brief: ${task.brief || '(none)'}`,
      `Recent group summary:\n${trimmed || '(none)'}`,
      'Answer only your assigned task. Do not speak for other members.',
    ].join('\n')
  }
  return [
    '用户原始需求：',
    truncateChars(requirement, 2000),
    '分配给你的任务：',
    `标题：${task.title}`,
    `说明：${task.brief || '（无）'}`,
    `群聊最近摘要：\n${trimmed || '（无）'}`,
    '只回答你负责的这项任务，不要代替其他成员发言。',
  ].join('\n')
}

export interface MemberResultLine {
  name: string
  title: string
  done: boolean
  content: string
}

/** L4 instruction for the secretary's aggregation call (S44). */
export function buildSummaryInstruction(
  locale: 'zh-CN' | 'en',
  understanding: string,
  results: MemberResultLine[],
): string {
  const lines = results
    .map((item) =>
      item.done
        ? `- ${item.name} / ${item.title}: ${truncateChars(item.content, 1500)}`
        : `- ${item.name} / ${item.title}: [未完成]`,
    )
    .join('\n')
  const unfinished = results.filter((item) => !item.done).map((item) => item.name)
  if (locale === 'en') {
    return [
      'You are the designated reporter for this discussion.',
      'Merge the member conclusions into one unified answer.',
      'Use four sections: Conclusion / Evidence / Disagreements / Next steps.',
      `Understanding of the request: ${understanding || '(none)'}`,
      `Member conclusions:\n${lines || '(none)'}`,
      unfinished.length
        ? `Explicitly list unfinished members: ${unfinished.join(', ')}.`
        : 'All members completed.',
    ].join('\n')
  }
  return [
    '你是本次讨论的汇报人。请把各成员结论汇总成一份统一答案。',
    '按四部分输出：结论 / 依据 / 分歧 / 下一步建议。',
    `对需求的理解：${understanding || '（无）'}`,
    `各成员结论：\n${lines || '（无）'}`,
    unfinished.length ? `明确列出未完成的成员：${unfinished.join('、')}。` : '所有成员均已完成。',
  ].join('\n')
}

/** Free-discussion notice emitted when decomposition fails twice (S42). */
export function degradeNotice(locale: 'zh-CN' | 'en'): string {
  return locale === 'en'
    ? 'The secretary could not produce a valid task plan after two attempts. Falling back to a free discussion.'
    : '秘书两次未能生成有效的任务计划，已降级为自由讨论。'
}

/** One-answer heading emitted with the aggregation message (S44). */
export function oneAnswerHeading(locale: 'zh-CN' | 'en'): string {
  return locale === 'en' ? 'Unified answer' : '统一答案'
}
