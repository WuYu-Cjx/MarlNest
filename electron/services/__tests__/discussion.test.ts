/**
 * Discussion helpers: @-free addressing, reporter selection and round
 * instructions used by the team multi-round discussion.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildDiscussionRoundInstruction,
  buildFinalReportInstruction,
  buildInterjectionInstruction,
  detectAddressedMemberIds,
  detectReporterDirective,
  hasDiscussionIntent,
  hasGroupAddressIntent,
  hasReportingIntent,
  parseDisputeMarker,
  positionAliases,
  resolveReporterId,
  resolveRunMode,
  stripDisputeMarker,
  type RoomParticipant,
} from '../discussion'

const secretary: RoomParticipant = {
  memberId: 'm-sec',
  name: '秘书艾拉',
  positionKey: 'secretary',
  positionRaw: null,
  positionI18nKey: 'roles.presets.secretary.name',
}
const dev: RoomParticipant = {
  memberId: 'm-dev',
  name: '前端小陈',
  positionKey: 'frontend',
  positionRaw: null,
  positionI18nKey: 'roles.presets.frontend.name',
}
const qa: RoomParticipant = {
  memberId: 'm-qa',
  name: '测试小周',
  positionKey: 'qa',
  positionRaw: null,
  positionI18nKey: 'roles.presets.qa.name',
}
const custom: RoomParticipant = {
  memberId: 'm-custom',
  name: 'Carol',
  positionKey: null,
  positionRaw: '色彩顾问',
  positionI18nKey: null,
}
const all = [secretary, dev, qa, custom]

test('positionAliases exposes built-in labels and custom position name, longest first', () => {
  const aliases = positionAliases(secretary)
  assert.ok(aliases.includes('秘书'))
  assert.ok(aliases.includes('secretary'))
  assert.ok(positionAliases(custom).includes('色彩顾问'))
  for (let index = 1; index < aliases.length; index += 1) {
    assert.ok((aliases[index - 1] ?? '').length >= (aliases[index] ?? '').length)
  }
})

test('detectAddressedMemberIds recognises a leading position vocative without @', () => {
  assert.deepEqual(detectAddressedMemberIds(all, '秘书，你在吗'), ['m-sec'])
  assert.deepEqual(detectAddressedMemberIds(all, '秘书你在吗？'), ['m-sec'])
  assert.deepEqual(detectAddressedMemberIds(all, '在吗，秘书'), ['m-sec'])
  assert.deepEqual(detectAddressedMemberIds(all, '请测试看一下边界用例'), ['m-qa'])
  assert.deepEqual(detectAddressedMemberIds(all, '让前端先评估一下'), ['m-dev'])
  // Member names count anywhere in the text (used by resolveTargets fallback).
  assert.deepEqual(detectAddressedMemberIds(all, '这个方案 Carol 来把关'), ['m-custom'])
})

test('detectAddressedMemberIds ignores ordinary prose and casual position words', () => {
  assert.deepEqual(detectAddressedMemberIds(all, '这个产品怎么样'), [])
  assert.deepEqual(detectAddressedMemberIds(all, '帮我测试一下这个接口'), [])
  assert.deepEqual(detectAddressedMemberIds(all, '大家好，介绍一下自己'), [])
  assert.deepEqual(detectAddressedMemberIds(all, '今天天气不错'), [])
  assert.deepEqual(detectAddressedMemberIds(all, ''), [])
})

test('hasReportingIntent and detectReporterDirective pick the designated reporter', () => {
  assert.equal(hasReportingIntent('最后请测试来汇报一下'), true)
  assert.equal(hasReportingIntent('大家好，介绍一下'), false)

  assert.equal(detectReporterDirective(all, '最后由测试来汇报结果'), 'm-qa')
  assert.equal(detectReporterDirective(all, '让前端负责总结'), 'm-dev')
  assert.equal(detectReporterDirective(all, '汇报由秘书负责'), 'm-sec')
  assert.equal(detectReporterDirective(all, 'Carol，最后你来总结'), 'm-custom')
  // Reporting words without a member token are not a directive.
  assert.equal(detectReporterDirective(all, '帮我总结一下这份材料'), null)
  assert.equal(detectReporterDirective(all, '大家讨论一下'), null)
})

test('resolveReporterId: current message > earlier instructions > secretary fallback', () => {
  const participants = all
  assert.equal(resolveReporterId(participants, '由测试来汇报', [], 'm-sec'), 'm-qa')
  assert.equal(resolveReporterId(participants, '继续', ['让前端来总结'], 'm-sec'), 'm-dev')
  assert.equal(
    resolveReporterId(participants, '最后由前端汇报', ['让测试来汇报'], 'm-sec'),
    'm-dev',
  )
  assert.equal(resolveReporterId(participants, '继续', ['随便聊聊'], 'm-sec'), 'm-sec')
  // Fallback member missing from the room falls back to the first participant.
  assert.equal(resolveReporterId(participants, '继续', [], 'm-gone'), 'm-sec')
})

test('discussion round and final report instructions mention round numbers and reporter', () => {
  const first = buildDiscussionRoundInstruction('zh-CN', 1, 2)
  assert.ok(first.includes('第 1/2 轮'))
  assert.ok(first.includes('每位成员都必须发言'))
  assert.ok(first.includes('[争议:有]'))
  const second = buildDiscussionRoundInstruction('zh-CN', 2, 2, '测试小周')
  assert.ok(second.includes('第 2/2 轮'))
  assert.ok(second.includes('测试小周'))
  // Debate behaviour: argue, prove your position, named members reply automatically.
  assert.ok(second.includes('证明你才是对的'))
  assert.ok(second.includes('无需用户介入'))
  const report = buildFinalReportInstruction('zh-CN', '测试小周', 2)
  assert.ok(report.includes('汇报人'))
  assert.ok(report.includes('测试小周'))
  assert.ok(report.includes('成员已消除分歧'))
  const disputed = buildFinalReportInstruction('zh-CN', '测试小周', 4, true)
  assert.ok(disputed.includes('仍有成员保留异议'))
  const interject = buildInterjectionInstruction('zh-CN', '测试小周', '前端小陈')
  assert.ok(interject.includes('前端小陈'))
  assert.ok(interject.includes('测试小周'))
  assert.ok(interject.includes('[争议:有]'))
  const english = buildDiscussionRoundInstruction('en', 2, 2, 'QA')
  assert.ok(english.includes('round 2 of 2'))
  assert.ok(english.includes('QA'))
  assert.ok(english.includes('[dispute:yes]'))
})

test('hasDiscussionIntent recognises full-room debate requests only', () => {
  assert.equal(hasDiscussionIntent('大家讨论一下这个方案'), true)
  assert.equal(hasDiscussionIntent('各位各自发表看法，最后辩论一下'), true)
  assert.equal(hasDiscussionIntent('让全员争辩一下架构选型'), true)
  assert.equal(hasDiscussionIntent('everyone, let us debate this'), true)
  assert.equal(hasDiscussionIntent('秘书，你在吗'), false)
  assert.equal(hasDiscussionIntent('帮我写一个登录页'), false)
})

test('hasGroupAddressIntent recognises messages addressed to the whole room', () => {
  assert.equal(hasGroupAddressIntent('你们在吗'), true)
  assert.equal(hasGroupAddressIntent('大家都在吗？'), true)
  assert.equal(hasGroupAddressIntent('各位早，出来聊聊'), true)
  assert.equal(hasGroupAddressIntent('everyone there?'), true)
  assert.equal(hasGroupAddressIntent('秘书，你在吗'), false)
  assert.equal(hasGroupAddressIntent('帮我写一个登录页'), false)
})

test('dispute markers parse the last verdict and strip from displayed text', () => {
  assert.equal(parseDisputeMarker('我不同意这个方案。[争议:有]'), true)
  assert.equal(parseDisputeMarker('观点已一致。\n[争议:无]'), false)
  assert.equal(parseDisputeMarker('first [dispute:yes] but now [dispute:no]'), false)
  assert.equal(parseDisputeMarker('I still object. [dispute:yes]'), true)
  assert.equal(parseDisputeMarker('没有任何标注'), null)
  assert.equal(stripDisputeMarker('结论如下。\n\n[争议:无]'), '结论如下。')
  assert.equal(stripDisputeMarker('plain text stays'), 'plain text stays')
})

test('resolveRunMode classifies messages without a user-selected switch', () => {
  const base = { explicitMentions: false, addressed: false, discussion: false, hasSecretary: true }
  assert.equal(resolveRunMode(base), 'orchestrated')
  assert.equal(resolveRunMode({ ...base, discussion: true }), 'roundtable')
  assert.equal(resolveRunMode({ ...base, addressed: true }), 'roundtable')
  assert.equal(resolveRunMode({ ...base, explicitMentions: true }), 'roundtable')
  assert.equal(resolveRunMode({ ...base, hasSecretary: false }), 'roundtable')
})
