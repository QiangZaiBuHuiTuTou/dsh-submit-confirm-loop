import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CHANGE_BATCH_SIZE,
  CHANGE_PICK_PREFIX,
  CHANGE_REQUEST,
  CUSTOM_QUESTION_PREFIX,
  OPTION_CUSTOM,
  OPTION_NOT_USE,
  REQUIREMENT_QUESTION_PREFIX,
  createSessionState,
  describeSessionState,
  ingestSessionEvent,
} from '../lib/invocation.js'
import { classifySubmission } from '../lib/content.js'

function toolCall(callId, name, args) {
  return {
    type: 'tool/call',
    data: { turn: 1, step: 1, callId, name, arguments: JSON.stringify(args) },
  }
}

function toolResult(callId, payload, { isError = false } = {}) {
  return {
    type: 'tool/result',
    data: {
      turn: 1,
      step: 1,
      message: {
        id: `result-${callId}`,
        role: 'tool',
        toolCallId: callId,
        content: [{ type: 'text', text: typeof payload === 'string' ? payload : JSON.stringify(payload) }],
        ...(isError ? { isError: true } : {}),
      },
    },
  }
}

function askResult(callId, answers) {
  return toolResult(callId, { answers })
}

function answerOne(state, skill, result, idPrefix = REQUIREMENT_QUESTION_PREFIX) {
  const callId = `ask-${skill}-${Math.random().toString(36).slice(2)}`
  ingestSessionEvent(state, toolCall(callId, 'ask_user_question', { questions: [{ id: `${idPrefix}${skill}` }] }))
  ingestSessionEvent(
    state,
    askResult(callId, [{ id: `${idPrefix}${skill}`, selected: [], ...result }]),
  )
}

test('constants and session state start empty with a schema-version-compatible shape', () => {
  assert.equal(CHANGE_REQUEST, '更改技能要求')
  assert.equal(OPTION_CUSTOM, '自主输入')
  assert.equal(OPTION_NOT_USE, '不使用该技能')
  assert.equal(REQUIREMENT_QUESTION_PREFIX, 'scl-req::')
  assert.equal(CUSTOM_QUESTION_PREFIX, 'scl-custom::')
  assert.equal(CHANGE_PICK_PREFIX, 'scl-pick::')
  assert.equal(CHANGE_BATCH_SIZE, 4)
  const state = createSessionState()
  assert.deepEqual([...state.invoked], [])
  assert.equal(state.requirements.size, 0)
  assert.equal(state.hydrated, false)
  assert.match(describeSessionState(state), /已調用過的技能（依首次調用順序）：（無）/)
  assert.match(describeSessionState(state), /已記錄的技能調用要求：（尚無）/)
})

test('a skill is invoked by a skill-invocation user message or a successful skill tool result, not a failed one', () => {
  const state = createSessionState()
  ingestSessionEvent(state, {
    type: 'user/message',
    seq: 1,
    data: { id: 'm1', role: 'user', source: { kind: 'skill-invocation', name: 'manual-skill' }, content: [] },
  })
  ingestSessionEvent(state, toolCall('c1', 'skill', { name: 'dsh-doc' }))
  ingestSessionEvent(state, toolResult('c1', 'loaded'))
  ingestSessionEvent(state, toolCall('c2', 'skill', { name: 'never-loaded' }))
  ingestSessionEvent(state, toolResult('c2', 'failed', { isError: true }))
  assert.deepEqual([...state.invoked], ['manual-skill', 'dsh-doc'])
  // Calling the same skill again never duplicates the record.
  ingestSessionEvent(state, toolCall('c3', 'skill', { name: 'dsh-doc' }))
  ingestSessionEvent(state, toolResult('c3', 'loaded'))
  assert.deepEqual([...state.invoked], ['manual-skill', 'dsh-doc'])
})

test('a recommendation selected in the single-select card is saved verbatim as the invocation requirement', () => {
  const state = createSessionState()
  const phrase = '先檢查目前目錄，再用繁體中文逐步說明 API 用法'
  answerOne(state, 'dsh-doc', { selected: [phrase] })
  assert.deepEqual(state.requirements.get('dsh-doc'), {
    skill: 'dsh-doc',
    requirement: phrase,
    kind: 'phrase',
  })
  assert.match(describeSessionState(state), /dsh-doc：使用者選擇的推薦調用語句/)
  assert.match(describeSessionState(state), /先檢查目前目錄/)
})

test('custom free text wins even when a single-select option was also returned', () => {
  const state = createSessionState()
  answerOne(state, 'zh-tdd', { selected: [OPTION_NOT_USE], custom: '  只寫測試，不要改產品碼  ' })
  assert.deepEqual(state.requirements.get('zh-tdd'), {
    skill: 'zh-tdd',
    requirement: '只寫測試，不要改產品碼',
    kind: 'custom',
  })
})

test('selecting 自主输入 without custom text becomes pending, then the custom follow-up records the text', () => {
  const state = createSessionState()
  answerOne(state, 'zh-code-review', { selected: [OPTION_CUSTOM] })
  assert.deepEqual(state.requirements.get('zh-code-review'), {
    skill: 'zh-code-review',
    requirement: null,
    kind: 'auto-pending',
  })
  const callId = 'ask-followup'
  ingestSessionEvent(state, toolCall(callId, 'ask_user_question', { questions: [{ id: `${CUSTOM_QUESTION_PREFIX}zh-code-review` }] }))
  ingestSessionEvent(state, askResult(callId, [{ id: `${CUSTOM_QUESTION_PREFIX}zh-code-review`, selected: [], custom: ' 只看安全性  ' }]))
  assert.deepEqual(state.requirements.get('zh-code-review'), {
    skill: 'zh-code-review',
    requirement: '只看安全性',
    kind: 'custom',
  })
})

test('不使用该技能 and a skipped card are recorded distinctly; both suppress re-asking via has()', () => {
  const state = createSessionState()
  answerOne(state, 'not-used', { selected: [OPTION_NOT_USE] })
  answerOne(state, 'skipped', { selected: [] })
  assert.equal(state.requirements.get('not-used').kind, 'not-use')
  assert.equal(state.requirements.get('not-used').requirement, null)
  assert.equal(state.requirements.has('skipped'), true)
  assert.equal(state.requirements.get('skipped').kind, 'skip')
  assert.match(describeSessionState(state), /not-used：使用者選擇「不使用该技能」/)
  assert.match(describeSessionState(state), /skipped：使用者略過，尚無有效調用要求/)
})

test('a later skip in the change flow does not erase an existing requirement', () => {
  const state = createSessionState()
  answerOne(state, 'dsh-doc', { selected: ['原本的要求'] })
  answerOne(state, 'dsh-doc', { selected: [] })
  assert.equal(state.requirements.get('dsh-doc').kind, 'phrase')
  assert.equal(state.requirements.get('dsh-doc').requirement, '原本的要求')
})

test('change multi-select batches are ignored by the reducer and do not create requirements', () => {
  const state = createSessionState()
  const callId = 'pick-1'
  ingestSessionEvent(state, toolCall(callId, 'ask_user_question', { questions: [{ id: `${CHANGE_PICK_PREFIX}1`, multiSelect: true }] }))
  ingestSessionEvent(
    state,
    askResult(callId, [{
      id: `${CHANGE_PICK_PREFIX}1`,
      selected: ['dsh-doc', 'zh-tdd', 'zh-code-review', 'zh-writing-for-agents'],
      custom: '',
    }]),
  )
  assert.equal(state.requirements.size, 0)
})

test('multiple answers in one ask_user_question result are all applied; unrelated ids and broken JSON are ignored', () => {
  const state = createSessionState()
  ingestSessionEvent(state, toolCall('batch', 'ask_user_question', { questions: [] }))
  ingestSessionEvent(state, askResult('batch', [
    { id: `${REQUIREMENT_QUESTION_PREFIX}a`, selected: ['要求 A'], custom: '' },
    { id: 'other::b', selected: ['要求 B'], custom: '' },
    { id: `${REQUIREMENT_QUESTION_PREFIX}b`, selected: [], custom: '要求 B' },
    { id: `${REQUIREMENT_QUESTION_PREFIX}c`, selected: ['不使用该技能'], custom: '' },
  ]))
  assert.deepEqual([...state.requirements.keys()], ['a', 'b', 'c'])
  assert.equal(state.requirements.get('a').requirement, '要求 A')
  assert.equal(state.requirements.get('b').requirement, '要求 B')
  assert.equal(state.requirements.get('c').kind, 'not-use')

  ingestSessionEvent(state, toolCall('broken', 'ask_user_question', { questions: [] }))
  ingestSessionEvent(state, toolResult('broken', 'not json'))
  assert.equal(state.requirements.size, 3)
})

test('an errored ask_user_question result or a missing tool/call is ignored', () => {
  const state = createSessionState()
  ingestSessionEvent(state, toolCall('q1', 'ask_user_question', { questions: [] }))
  ingestSessionEvent(state, toolResult('q1', 'boom', { isError: true }))
  ingestSessionEvent(state, askResult('unknown-call', [{ id: `${REQUIREMENT_QUESTION_PREFIX}x`, selected: ['x'] }]))
  assert.equal(state.requirements.size, 0)
})

test('describeSessionState is harmless for plain objects from other plugins and never claims persistence', () => {
  const state = createSessionState()
  answerOne(state, 'dsh-doc', { selected: ['要求'] })
  const text = describeSessionState(state)
  assert.match(text, /\[外掛記錄的本次工作階段狀態\]/)
  assert.match(text, /以上只是外掛在本工作階段保存的事實/)
  assert.match(text, /不會跨會話保存/)
})

test('the exact change phrase is routed to its own classification, not general or confirm', () => {
  assert.equal(classifySubmission(CHANGE_REQUEST), 'change')
  assert.equal(classifySubmission(`${CHANGE_REQUEST} `), 'change')
  assert.equal(classifySubmission(`${CHANGE_REQUEST}！`), 'general')
  assert.equal(classifySubmission(`${CHANGE_REQUEST}正确`), 'general')
})
