/**
 * AI task-creation runtime (S62). Wraps a model turn so that
 * `create_proactive_task` tool calls and `marl-action` JSON fallback markers
 * are extracted, validated, persisted, and their result (or validation error)
 * is reinjected as a tool result into a follow-up turn. Neither the raw tool
 * call nor the marker is shown to the user.
 */
import type { Chunk } from '../adapters/types'
import type { ChatWithModelRequest, LlmService } from './llm'
import { getProactiveServiceOrNull, type ProactiveService } from './proactive'

export interface ProactiveRuntimeState {
  /** Tool calls collected from the first turn. */
  toolCalls: Array<{ name: string; arguments: string }>
  /** Accumulated assistant text (used only to detect inline markers). */
  text: string
  /** Number of tasks created. */
  created: number
}

export interface ProactiveStreamOptions {
  llm: LlmService
  modelId: string
  request: ChatWithModelRequest
  roomId: string
  memberId: string
  state: ProactiveRuntimeState
  service?: ProactiveService | null
}

/**
 * Stream the first turn and, if a task-creation request was detected, create
 * the task and stream a follow-up carrying the tool result. Mirrors the skill
 * runtime so both progressive-loading mechanisms share one shape.
 */
export async function* streamWithProactiveTasks(
  options: ProactiveStreamOptions,
): AsyncGenerator<Chunk> {
  const { llm, modelId, request, roomId, memberId, state } = options
  const service = options.service ?? getProactiveServiceOrNull()
  const first = llm.chatWithModel(modelId, request)
  for await (const chunk of first) {
    if (chunk.type === 'tool_call') {
      state.toolCalls.push({ name: chunk.name, arguments: chunk.arguments })
    } else if (chunk.type === 'text') {
      state.text += chunk.text
    }
    // Tool calls are consumed internally; never surface them to the renderer.
    if (chunk.type !== 'tool_call') yield chunk
  }
  if (!service) return

  const result = service.processToolRequests(state.text, state.toolCalls, roomId, memberId, null)
  if (result.created.length > 0) state.created += result.created.length
  if (!result.feedback) return

  const followUp: ChatWithModelRequest = {
    ...request,
    messages: [...request.messages, { role: 'user', content: result.feedback }],
  }
  yield* llm.chatWithModel(modelId, followUp)
}

/** Strip inline `marl-action` fences from user-visible text when needed. */
export function cleanProactiveText(
  text: string,
  service: ProactiveService | null = getProactiveServiceOrNull(),
): string {
  if (!service) return text
  return service.processToolRequests(text, [], '', '', null).cleanText
}
