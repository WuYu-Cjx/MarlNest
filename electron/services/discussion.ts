/**
 * Group-discussion helpers: @-free addressing, final-reporter selection,
 * discussion-intent detection, per-turn dispute markers and the L4
 * instructions used for multi-round debate-style discussion rounds.
 *
 * Pure functions only (no DB / Electron imports) so `team.ts` can compose them
 * with roster and message queries and unit tests can exercise the heuristics
 * directly.
 */
import type { PromptLocale } from './prompt'

export interface RoomParticipant {
  memberId: string
  name: string
  /** Built-in key such as `secretary`, `qa`; null for custom positions. */
  positionKey: string | null
  positionRaw: string | null
  positionI18nKey: string | null
}

/**
 * Aliases users naturally type for built-in positions, in Chinese and English.
 * `nameRaw` of custom positions is added on top at runtime.
 */
const PRESET_ALIASES: Record<string, string[]> = {
  secretary: ['秘书', '助理', 'secretary', 'assistant'],
  tech_director: ['技术总监', '技术负责人', '总监', 'tech director', 'cto'],
  product_manager: ['产品经理', 'product manager', 'pm'],
  architect: ['架构师', 'architect'],
  frontend: ['前端工程师', '前端', 'frontend engineer', 'frontend'],
  backend: ['后端工程师', '后端', 'backend engineer', 'backend'],
  qa: ['测试工程师', '测试', 'qa engineer', 'qa tester', 'qa'],
  ui_designer: ['ui设计师', 'ui 设计师', '设计师', 'ui designer', 'designer'],
  data_analyst: ['数据分析师', '数据分析', 'data analyst'],
  devops: ['运维工程师', '运维', 'devops engineer', 'devops'],
  marketing: ['市场运营', '市场', '运营', 'marketing'],
  legal: ['法务顾问', '法务', 'legal counsel', 'legal'],
  finance: ['财务顾问', '财务', 'finance advisor', 'finance'],
}

/**
 * Words that mark "the whole room should discuss this" even when a member
 * name appears in the message, e.g. "大家讨论一下，前端小陈你先说".
 */
const DISCUSSION_INTENT =
  /(讨论|辩论|商议|争论|争辩|群策群力|各自(?:发表|说说|聊聊|出)?|每个人|每人|全员|大家|各位|都(?:来|参与|说说|发表)|聊聊|discuss(?:ion)?|debate|everyone|all of you|each of you|brainstorm)/i

/**
 * Messages addressed to the whole room without naming anyone: greetings and
 * roll calls such as "你们在吗", "大家都在吗", "各位早", "everyone there?".
 * These must make every member answer instead of being handled by the
 * secretary alone.
 */
const GROUP_ADDRESS =
  /(你们|大家|各位|全员|全体|所有人|都在吗|都在么|都在吗|在不在|都来|都出来|都吱一声|集合|报到|hello\s+(?:all|everyone|everybody|team)|hi\s+(?:all|everyone|everybody|team)|hey\s+(?:all|everyone|everybody|team)|you\s+(?:all|guys|folks)|everybody|everyone\s+(?:there|here|around)|are\s+you\s+(?:all\s+)?(?:there|here|around))/i

/** The message speaks to the whole room rather than one member. */
export function hasGroupAddressIntent(content: string): boolean {
  return GROUP_ADDRESS.test(content)
}

/** Trailing dispute verdict a member must append to every debate turn. */
const DISPUTE_MARKER = /[\[【]\s*(?:争议|dispute)\s*[:：]\s*(有|无|yes|no|open|resolved)\s*[\]】]/gi

const REPORT_INTENT =
  /(汇报|总结|汇总|统一回答|统一回复|收尾|给(?:出)?(?:最终)?(?:的)?(?:结论|结果|答案)|说(?:一下)?(?:最终)?(?:的)?结果|报告|report|summari[sz]e|summary|wrap\s*up|final\s+answer|conclude)/i

const REPORT_VERB =
  '(?:汇报|总结|汇总|统一回答|统一回复|收尾|给(?:出)?(?:最终)?(?:的)?(?:结论|结果|答案)|说(?:一下)?(?:最终)?(?:的)?结果|报告|回答|report|summari[sz]e|wrap\\s*up|present|conclude)'

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function isAscii(value: string): boolean {
  return /^[\u0020-\u007e]+$/.test(value)
}

function tokenPattern(token: string): string {
  const escaped = escapeRegex(token)
  if (isAscii(token)) return `(?<![a-z0-9])${escaped}(?![a-z0-9])`
  return escaped
}

function presetKeyOf(participant: RoomParticipant): string | null {
  if (participant.positionKey && PRESET_ALIASES[participant.positionKey]) {
    return participant.positionKey
  }
  if (participant.positionI18nKey) {
    const match = /^roles\.presets\.([^.]+)\.name$/.exec(participant.positionI18nKey)
    if (match?.[1] && PRESET_ALIASES[match[1]]) return match[1]
  }
  return null
}

/** Every label a user might use to refer to this member's position. */
export function positionAliases(participant: RoomParticipant): string[] {
  const seen = new Set<string>()
  const aliases: string[] = []
  const add = (value: string | null | undefined): void => {
    const trimmed = value?.trim()
    if (!trimmed) return
    const key = trimmed.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    aliases.push(trimmed)
  }
  const preset = presetKeyOf(participant)
  if (preset) for (const alias of PRESET_ALIASES[preset] ?? []) add(alias)
  add(participant.positionRaw)
  return aliases.sort((left, right) => right.length - left.length)
}

function memberTokens(participant: RoomParticipant): string[] {
  const tokens: string[] = []
  const seen = new Set<string>()
  const add = (value: string): void => {
    const trimmed = value.trim()
    if (!trimmed) return
    const key = trimmed.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    tokens.push(trimmed)
  }
  // Full member name first, then position aliases, longest first.
  add(participant.name)
  for (const alias of positionAliases(participant)) add(alias)
  return tokens.sort((left, right) => right.length - left.length)
}

function clauses(content: string): string[] {
  return content.split(/[\n。；;!！?？]+/)
}

/**
 * Members addressed by name or position without an `@` mention, e.g.
 * "秘书，你在吗" or "请测试看一下边界用例". Position words only count in
 * vocative / delegation positions so ordinary prose ("这个产品怎么样",
 * "帮我测试一下") does not summon anyone.
 */
export function detectAddressedMemberIds(
  participants: RoomParticipant[],
  content: string,
): string[] {
  const text = content.trim()
  if (!text) return []
  const addressed = new Set<string>()
  const parts = clauses(text)
  for (const participant of participants) {
    const name = participant.name.trim()
    if (name.length >= 2) {
      const namePattern = isAscii(name)
        ? new RegExp(`(?<![a-z0-9])${escapeRegex(name)}(?![a-z0-9])`, 'i')
        : new RegExp(escapeRegex(name))
      if (namePattern.test(text)) {
        addressed.add(participant.memberId)
        continue
      }
    }
    for (const alias of positionAliases(participant)) {
      const token = tokenPattern(alias)
      const patterns = [
        // "秘书，你在吗" / "秘书你在吗" / "测试呢"
        new RegExp(
          `^\\s*${token}(?=$|[\\s，,、:：!！?？~～。.]|你|请|在|来|帮|看|说|呢|啊|呀|能|可以|先|再|去|直接)`,
          'i',
        ),
        // "在吗，秘书"
        new RegExp(`(?:[，,、]\\s*)${token}\\s*(?:呢|啊|呀)?\\s*[?？!！。.]*$`, 'i'),
        // "请问秘书…" / "让测试看看" / "麻烦前端处理"
        new RegExp(
          `(?:^|[\\s，,。.；;!！?？、])(?:请问|问一下|问下|问问|找|叫|让|请|麻烦)\\s*${token}(?=$|[\\s，,、:：!！?？~～。.]|你|帮|来|看|说|回答|负责|在|处理|确认|查|做|改|给|汇报|总结|统一|呢|啊|呀|先|再|去|直接|也|一起|马上|尽快)`,
          'i',
        ),
      ]
      if (parts.some((part) => patterns.some((pattern) => pattern.test(part)))) {
        addressed.add(participant.memberId)
        break
      }
    }
  }
  return [...addressed]
}

export function hasReportingIntent(content: string): boolean {
  return REPORT_INTENT.test(content)
}

/** The message asks the whole room to discuss / debate the topic. */
export function hasDiscussionIntent(content: string): boolean {
  return DISCUSSION_INTENT.test(content)
}

/**
 * Signals used to pick a team run mode without asking the user to choose one.
 * `explicitMentions` = the composer attached member ids; `addressed` = the
 * message names a member/position in text; `discussion` = the whole room was
 * asked to debate; `hasSecretary` = a secretary exists and sits in the room.
 */
export interface RunModeSignals {
  explicitMentions: boolean
  addressed: boolean
  discussion: boolean
  hasSecretary: boolean
}

/**
 * Decide how a team message should run. Directed questions (@mention or a
 * name/position in text) and whole-room debates stay in the cheap roundtable
 * queue; everything else goes to the secretary, whose decomposition call
 * already decides between answering directly (`answer_now`) and dispatching
 * tasks. Rooms without a secretary always fall back to roundtable.
 */
export function resolveRunMode(signals: RunModeSignals): 'roundtable' | 'orchestrated' {
  if (!signals.hasSecretary) return 'roundtable'
  if (signals.explicitMentions || signals.addressed || signals.discussion) return 'roundtable'
  return 'orchestrated'
}

/**
 * Dispute verdict declared at the end of a debate turn: `true` = the member
 * still holds an objection, `false` = converged, `null` = no marker present
 * (treated as converged so a run never loops on a forgotten marker).
 */
export function parseDisputeMarker(content: string): boolean | null {
  const matches = [...content.matchAll(DISPUTE_MARKER)]
  const value = matches[matches.length - 1]?.[1]?.toLowerCase()
  if (value === '有' || value === 'yes' || value === 'open') return true
  if (value === '无' || value === 'no' || value === 'resolved') return false
  return null
}

/** Remove all dispute markers so the verdict line is not shown to the user. */
export function stripDisputeMarker(content: string): string {
  return content
    .replace(DISPUTE_MARKER, '')
    .replace(/(?:\r?\n\s*)+$/, '')
    .trimEnd()
}

/**
 * Member designated to report the final result in `content`, or null when the
 * text contains no reporting directive. Requires a reporting verb plus a
 * member token in a delegation/vocative position.
 */
export function detectReporterDirective(
  participants: RoomParticipant[],
  content: string,
): string | null {
  const text = content.trim()
  if (!text || !REPORT_INTENT.test(text)) return null

  let best: { memberId: string; index: number } | null = null
  for (const participant of participants) {
    const tokens = memberTokens(participant)
    for (const token of tokens) {
      const pattern = tokenPattern(token)
      const candidates = [
        // "最后由测试汇报" / "让前端来总结" / "请秘书给结论"
        new RegExp(
          `(?:^|[\\s，,。.；;!！?？、])(?:(?:最后|最终|还是|就|先)?(?:由|让|请|叫|交给|给)\\s*)?${pattern}\\s*(?:来|负责|做|进行)?\\s*(?:最后|最终)?\\s*(?:来|负责|做)?\\s*${REPORT_VERB}`,
          'i',
        ),
        // "汇报由测试负责" / "总结人：秘书"
        new RegExp(
          `(?:汇报|总结|汇总|统一回答|统一回复|收尾|报告|report|summary)(?:人|者|结果)?\\s*(?:就)?(?:由|让|请|交给|找|是|为)\\s*${pattern}`,
          'i',
        ),
        // Leading vocative: "秘书，最后你汇报一下"
        new RegExp(`^\\s*${pattern}\\s*(?:[，,、:：]|你|请|来|最后|最终)`, 'i'),
      ]
      for (const regex of candidates) {
        const match = regex.exec(text)
        if (!match) continue
        const index = match.index
        if (!best || index < best.index) best = { memberId: participant.memberId, index }
      }
    }
  }
  return best?.memberId ?? null
}

/**
 * Reporter for the final answer: an explicit instruction in the current
 * message wins, then earlier user instructions (newest first), then the room
 * secretary as the default.
 */
export function resolveReporterId(
  participants: RoomParticipant[],
  currentContent: string,
  recentUserContents: string[],
  fallbackMemberId: string | null,
): string | null {
  const current = detectReporterDirective(participants, currentContent)
  if (current) return current
  for (const earlier of recentUserContents) {
    const found = detectReporterDirective(participants, earlier)
    if (found) return found
  }
  if (fallbackMemberId && participants.some((item) => item.memberId === fallbackMemberId)) {
    return fallbackMemberId
  }
  return participants[0]?.memberId ?? null
}

/**
 * L4 instruction injected into every member turn of a discussion round.
 * Members must argue and prove their own position; each turn ends with a
 * dispute marker so the queue can keep debating until consensus, and any
 * member named in a turn gets an automatic right to reply.
 */
export function buildDiscussionRoundInstruction(
  locale: PromptLocale,
  round: number,
  totalRounds: number,
  reporterName?: string | null,
): string {
  if (locale === 'en') {
    if (round <= 1) {
      return [
        `This is round 1 of ${totalRounds} in the team discussion. Every member must speak.`,
        'Give your own professional take on the user request with concrete, actionable points and back it with facts and reasoning — state a clear position, do not hedge. Be direct, do not greet or restate the question.',
        'End your turn with one final line marking the dispute status: [dispute:yes] while you still disagree with someone, [dispute:no] once you see the room converging.',
        reporterName
          ? `Once the debate converges, ${reporterName} will report the final result.`
          : '',
      ]
        .filter(Boolean)
        .join('\n')
    }
    const closing =
      round >= totalRounds
        ? 'This is the round cap: converge explicitly and end with your final position.'
        : 'The debate continues while anyone still objects, so argue hard and narrow the disagreement.'
    return [
      `This is round ${round} of ${totalRounds} in the team discussion.`,
      'Read what the other members already said and respond to them by name: who you agree with, who you challenge. When you disagree, argue head-on and prove your position with facts and reasoning — do not casually concede or echo others.',
      'If your reply concerns another member, name them (e.g. "I disagree with QA Zhou because…"); named members automatically get a chance to answer back without any user prompt.',
      'Do not repeat what has already been said. Keep it focused.',
      closing,
      'End your turn with one final line marking the dispute status: [dispute:yes] if you still hold an objection, [dispute:no] if you accept the emerging conclusion.',
      reporterName
        ? `After the disputes are settled, ${reporterName} will report the final result.`
        : '',
    ]
      .filter(Boolean)
      .join('\n')
  }
  if (round <= 1) {
    return [
      `这是团队讨论的第 1/${totalRounds} 轮，每位成员都必须发言。`,
      '请围绕用户的需求给出你的专业判断和可执行要点，并用事实和理由支撑立场，观点要鲜明，不要含糊其辞；直接说重点，不要客套，也不要复述用户原话。',
      '发言的最后单独一行标注争议状态：仍与他人存在分歧写 [争议:有]，认为可以达成一致写 [争议:无]。',
      reporterName ? `分歧消除后由 ${reporterName} 负责向用户汇报最终结果。` : '',
    ]
      .filter(Boolean)
      .join('\n')
  }
  const closing =
    round >= totalRounds
      ? '本轮是讨论的轮次上限：请明确收敛，用一两句给出你最终的结论。'
      : '只要还有成员坚持异议，争辩就会继续，请正面交锋、缩小分歧。'
  return [
    `这是团队讨论的第 ${round}/${totalRounds} 轮。`,
    '请先读懂其他成员已经发表的发言，点名回应他们：同意谁、反对谁。有分歧时必须正面争辩，摆出事实和推理证明你才是对的，不要轻易附和或无理由让步。',
    '回应中涉及到哪位成员就直接点名（如"我不同意测试小周的看法"），被点名的成员会自动获得回应机会，无需用户介入。',
    '不要重复已经说过的内容，保持聚焦。',
    closing,
    '发言的最后单独一行标注争议状态：你仍坚持异议写 [争议:有]，你已认可结论或不再坚持写 [争议:无]。',
    reporterName ? `分歧消除后由 ${reporterName} 负责向用户汇报最终结果。` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

/**
 * L4 instruction for an interjection: member `memberName` was named in
 * `opponentName`'s turn and replies immediately within the same round.
 */
export function buildInterjectionInstruction(
  locale: PromptLocale,
  memberName: string,
  opponentName: string,
): string {
  if (locale === 'en') {
    return [
      `${opponentName} just addressed you (${memberName}) in their debate turn. Reply to that point right now.`,
      'Answer or rebut head-on with facts and reasoning that prove your position; do not stay silent and do not concede without argument.',
      'End your turn with one final line marking the dispute status: [dispute:yes] if you still hold an objection, [dispute:no] if you accept the conclusion.',
    ].join('\n')
  }
  return [
    `刚才 ${opponentName} 在争辩中点名涉及了你（${memberName}），请立即回应这一条发言。`,
    '请正面回应或反驳，用事实和推理证明你的观点成立；不要回避，也不要无理由让步。',
    '发言的最后单独一行标注争议状态：仍坚持异议写 [争议:有]，认可结论不再坚持写 [争议:无]。',
  ].join('\n')
}

/**
 * L4 instruction for the designated reporter's final summary message.
 * `roundsCompleted` is the number of rounds actually run and `hasDisputes`
 * reports whether members were still split when the debate stopped.
 */
export function buildFinalReportInstruction(
  locale: PromptLocale,
  reporterName: string,
  roundsCompleted: number,
  hasDisputes = false,
): string {
  if (locale === 'en') {
    return [
      `The ${roundsCompleted}-round discussion is finished${hasDisputes ? ' with some members still holding objections' : ' after the members converged'}. You (${reporterName}) are the designated reporter.`,
      'Synthesize the whole discussion into the final result for the user: conclusion first, then key evidence, then action items and any remaining disagreements.',
      'Do not narrate who said what turn by turn, and do not greet.',
    ].join('\n')
  }
  return [
    `${roundsCompleted} 轮讨论已经结束${hasDisputes ? '，仍有成员保留异议' : '，成员已消除分歧'}。你是本次讨论的汇报人（${reporterName}）。`,
    '请综合全体成员的多轮发言，直接向用户提交最终结果：先给结论，再列关键依据，最后给出行动建议或尚未解决的分歧。',
    '不要逐条复述讨论过程，不要客套。',
  ].join('\n')
}
