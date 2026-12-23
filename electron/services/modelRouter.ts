/**
 * Automatic model routing / escalation.
 *
 * Cheap-first policy:
 * - simple questions start on the cheapest enabled model without deep thinking;
 * - complex questions start on the bound model with thinking enabled when the
 *   model supports it;
 * - when an attempt fails or its answer is clearly unusable (empty, refusal),
 *   the next attempt escalates to deep thinking and/or a stronger model.
 *
 * Everything here is pure: callers pass the enabled models they read from the
 * repositories, and tests can exercise the ladder with plain objects.
 */
import type { Model } from '@shared/types'
import type { ModelCapability } from '@shared/providers'
import type { Repositories } from './db/repositories'

export type QuestionComplexity = 'simple' | 'complex'

export interface ModelAttempt {
  model: Model
  thinking: boolean
  stage: 'primary' | 'deep' | 'advanced'
}

export interface AttemptPlanInput {
  boundModel: Model
  enabledModels: Model[]
  content: string
  hasAttachments: boolean
  /** User forced deep thinking in the composer. */
  deepThink: boolean
  /** Requested thinking strength; >0 implies deep thinking in callers. */
  thinkingEffort?: number
}

const COMPLEX_PATTERN =
  /(分析|推理|证明|推导|设计|架构|方案|对比|比较|评估|优化|排查|调试|重构|规划|策略|算法|数学|计算|实现|代码|原理|为什么|深入|详细|全面|研究|论文|计划书|合同|法律|财务|预算|翻译|写一份|写一篇|帮我写|整理成|analy[sz]e|prove|derive|design|architect|compare|evaluat|optimi[sz]e|debug|refactor|implement|algorithm|strategy|why|in\s+detail|detailed|research|essay|contract|budget)/i

const REFUSAL_PATTERN =
  /(我无法(?:回答|提供|协助|完成|帮助)|抱歉[，,]?\s*(?:我)?(?:不能|无法)|作为(?:一个)?\s*(?:AI|人工智能)|超出(?:了)?我的(?:能力|知识)|I(?:'m| am)\s+(?:sorry|unable)|I\s+cannot\s+(?:help|answer|assist)|as an AI)/i

export function modelCapabilities(model: Model): ModelCapability[] {
  try {
    const parsed = JSON.parse(model.capabilities_json) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is ModelCapability =>
        item === 'text' || item === 'image' || item === 'thinking' || item === 'tools',
    )
  } catch {
    return []
  }
}

export function modelSupportsThinking(model: Model): boolean {
  return modelCapabilities(model).includes('thinking')
}

/** Enabled models on enabled providers; the bound model is included even if missing from the list. */
export function listEnabledModels(repos: Repositories): Model[] {
  const models: Model[] = []
  for (const provider of repos.providers.list()) {
    if (provider.enabled !== 1) continue
    for (const model of repos.models.listByProvider(provider.id)) {
      if (model.enabled === 1) models.push(model)
    }
  }
  return models
}

export function classifyComplexity(content: string, hasAttachments: boolean): QuestionComplexity {
  if (hasAttachments) return 'complex'
  const text = content.trim()
  if (!text) return 'simple'
  if (Array.from(text).length >= 160) return 'complex'
  if (COMPLEX_PATTERN.test(text)) return 'complex'
  return 'simple'
}

function scoreOf(model: Model): number {
  const input = Number.isFinite(model.price_in) ? Math.max(0, model.price_in) : 0
  const output = Number.isFinite(model.price_out) ? Math.max(0, model.price_out) : 0
  return input + output
}

/** Ordered escalation ladder for one request (at least one attempt). */
export function planModelAttempts(input: AttemptPlanInput): ModelAttempt[] {
  const bound = input.boundModel
  const pool: Model[] = [bound]
  for (const model of input.enabledModels) {
    if (!pool.some((item) => item.id === model.id)) pool.push(model)
  }
  // Stable sorts keep `bound` first on ties.
  const cheapest = [...pool].sort((left, right) => {
    const diff = scoreOf(left) - scoreOf(right)
    if (diff !== 0) return diff
    return Number(modelSupportsThinking(left)) - Number(modelSupportsThinking(right))
  })[0] as Model
  const strongest = [...pool].sort((left, right) => {
    const thinkingDiff = Number(modelSupportsThinking(right)) - Number(modelSupportsThinking(left))
    if (thinkingDiff !== 0) return thinkingDiff
    const scoreDiff = scoreOf(right) - scoreOf(left)
    if (scoreDiff !== 0) return scoreDiff
    return 0
  })[0] as Model

  const attempts: ModelAttempt[] = []
  const seen = new Set<string>()
  const add = (model: Model, thinking: boolean, stage: ModelAttempt['stage']): void => {
    const key = `${model.id}:${thinking ? 1 : 0}`
    if (seen.has(key)) return
    seen.add(key)
    attempts.push({ model, thinking, stage })
  }

  if (input.deepThink) {
    // Composer deep-think is a hard constraint: only thinking-capable models.
    const thinkingModels = pool.filter(modelSupportsThinking)
    if (thinkingModels.length === 0) {
      add(bound, true, 'primary')
      return attempts
    }
    if (modelSupportsThinking(bound)) {
      add(bound, true, 'primary')
      if (strongest.id !== bound.id) add(strongest, true, 'advanced')
    } else {
      add(strongest, true, 'primary')
    }
    for (const model of thinkingModels) add(model, true, 'advanced')
    return attempts
  }

  const complexity = classifyComplexity(input.content, input.hasAttachments)
  if (complexity === 'complex') {
    add(bound, modelSupportsThinking(bound), 'primary')
    if (strongest.id !== bound.id) {
      add(strongest, modelSupportsThinking(strongest), 'advanced')
    }
    for (const model of pool) {
      if (modelSupportsThinking(model)) add(model, true, 'advanced')
    }
    return attempts
  }

  // Simple: start on the cheapest option (the bound model wins ties).
  const cheap = scoreOf(bound) <= scoreOf(cheapest) ? bound : cheapest
  add(cheap, false, 'primary')
  add(bound, modelSupportsThinking(bound), 'deep')
  if (strongest.id !== bound.id) {
    add(strongest, modelSupportsThinking(strongest), 'advanced')
  } else if (modelSupportsThinking(strongest)) {
    add(strongest, true, 'advanced')
  }
  for (const model of pool) {
    if (modelSupportsThinking(model)) add(model, true, 'advanced')
  }
  return attempts
}

/** Whether a completed answer is clearly unusable and should trigger escalation. */
export function shouldEscalateAnswer(content: string, finishReason?: string | null): boolean {
  if (finishReason === 'error') return true
  const text = content.trim()
  if (!text) return true
  if (Array.from(text).length < 400 && REFUSAL_PATTERN.test(text)) return true
  return false
}
