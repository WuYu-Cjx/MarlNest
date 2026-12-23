/**
 * Progressive skill loading (S59) and AI task creation (S62). One model turn
 * can request a skill via `use_skill` / `marl-skill:name`, or create a
 * proactive task via `create_proactive_task` / a `marl-action` JSON fence.
 * Bodies/results are injected as tool results into a follow-up model call;
 * neither the tool call nor its result is written into conversation history.
 */
import type { ChatTool, Chunk } from '../adapters/types'
import { extractSkillRequests, SKILL_TOOL_NAME } from '@shared/skills'
import type { ChatWithModelRequest, LlmService } from './llm'
import type { SkillService } from './skills'
import { getProactiveServiceOrNull } from './proactive'
import { MARL_ACTION_MARKER } from '@shared/proactive'

export const USE_SKILL_TOOL: ChatTool = {
  name: SKILL_TOOL_NAME,
  description:
    'Load the full text of an available skill before answering. Only use it when the skill is relevant.',
  parameters: {
    type: 'object',
    properties: { name: { type: 'string', description: 'Exact skill name' } },
    required: ['name'],
    additionalProperties: false,
  },
}

export interface SkillStreamState {
  tokens: number
  loaded: string[]
  sawMarker: boolean
  /** True when a `marl-action` fence was seen (S62). */
  sawProactiveMarker?: boolean
}

export interface SkillStreamOptions {
  llm: LlmService
  modelId: string
  request: ChatWithModelRequest
  memberId: string | null
  skills: SkillService | null
  state: SkillStreamState
  /** Fallback room for `marl-action` task creation when the tool omits one (S62). */
  proactiveRoomId?: string
}

/**
 * Stream the first turn, then, when a bound skill was requested or a
 * proactive task should be created, inject the tool result into a follow-up.
 * Only the first requested skill is loaded per turn to keep prompt growth bounded.
 */
export async function* streamWithSkills(options: SkillStreamOptions): AsyncGenerator<Chunk> {
  const { llm, modelId, request, memberId, skills, state } = options
  const toolCalls: Array<{ name: string; arguments: string }> = []
  let text = ''

  const first = llm.chatWithModel(modelId, request)
  for await (const chunk of first) {
    if (chunk.type === 'tool_call') {
      toolCalls.push({ name: chunk.name, arguments: chunk.arguments })
    } else if (chunk.type === 'text') {
      text += chunk.text
    }
    yield chunk
  }

  // S62: proactive task creation takes precedence over skill loading when both
  // appear in one turn, because it needs validation feedback regenerated.
  const proactive = getProactiveServiceOrNull()
  if (proactive) {
    state.sawProactiveMarker = MARL_ACTION_MARKER.test(text)
    MARL_ACTION_MARKER.lastIndex = 0
    const result = proactive.processToolRequests(
      text,
      toolCalls,
      options.proactiveRoomId ?? '',
      memberId ?? '',
      null,
    )
    if (result.feedback) {
      const followUp: ChatWithModelRequest = {
        ...request,
        messages: [...request.messages, { role: 'user', content: result.feedback }],
      }
      yield* llm.chatWithModel(modelId, followUp)
      return
    }
  }

  const requests = extractSkillRequests(text, toolCalls)
  state.sawMarker = text.includes('marl-skill')
  if (!skills || !memberId || requests.length === 0) return

  for (const requestItem of requests) {
    const loaded = skills.loadForMember(memberId, requestItem.name)
    if (!loaded) continue
    state.tokens += loaded.tokens
    state.loaded.push(loaded.skill.name)
    const followUp: ChatWithModelRequest = {
      ...request,
      messages: [...request.messages, { role: 'user', content: loaded.result }],
    }
    yield* llm.chatWithModel(modelId, followUp)
    return
  }
}
