import assert from 'node:assert/strict'
import test from 'node:test'
import { apply, inject, name } from '../index.js'
import { SKILL_BODY, SKILL_DESCRIPTION, SKILL_NAME, SOURCE_KIND } from '../lib/content.js'

function harness() {
  const registrations = []
  const listeners = new Map()
  const warnings = []
  const ctx = {
    logger: { warn: (line) => warnings.push(line) },
    skills: {
      register(skill) {
        registrations.push(skill)
        return () => {}
      },
    },
    on(event, listener) {
      listeners.set(event, listener)
      return () => {}
    },
  }
  apply(ctx)
  return { registrations, listeners, warnings }
}

function userMessage(id, text) {
  return {
    id,
    role: 'user',
    content: text === undefined ? [{ type: 'text', text: '正确' }] : [{ type: 'text', text }],
    source: { kind: 'user' },
  }
}

function enter(messages) {
  return { kind: 'enter', messages }
}

test('plugin metadata and runtime skill registration', () => {
  assert.equal(name, SKILL_NAME)
  assert.deepEqual(inject, ['skills'])
  const h = harness()
  assert.equal(h.registrations.length, 1)
  const skill = h.registrations[0]
  assert.equal(skill.name, SKILL_NAME)
  assert.equal(skill.description, SKILL_DESCRIPTION)
  assert.equal(skill.content, SKILL_BODY)
  assert.equal(skill.source, 'runtime')
  assert.deepEqual(skill.invocation, { modelInvocable: true, userInvocable: true })
})

test('a general submission gets one synthetic instruction message appended', async () => {
  const h = harness()
  const listener = h.listeners.get('agent/pre-step')
  const message = userMessage('u1', '幫我整理這份資料')
  const original = enter([message])
  const result = await listener({ turn: 1, step: 1, agent: { id: 'a' } }, async () => original)

  assert.equal(original.messages.length, 1, 'the incoming decision is not mutated')
  assert.equal(result.messages.length, 2)
  assert.equal(result.messages[0], message)
  const injected = result.messages[1]
  assert.equal(injected.role, 'user')
  assert.equal(injected.source.kind, SOURCE_KIND)
  assert.equal(injected.source.form, 'instructions')
  assert.equal(injected.content[0].type, 'text')
  assert.match(injected.content[0].text, /精確分類：一般提交/)
  assert.ok(injected.content[0].text.includes(SKILL_BODY))
  assert.ok(Object.isFrozen(injected))
  assert.ok(Object.isFrozen(injected.content))
})

test('the same admitted message is never injected twice on a retried pre-step', async () => {
  const h = harness()
  const listener = h.listeners.get('agent/pre-step')
  const message = userMessage('same-id', '你好')
  const original = enter([message])

  const first = await listener({ turn: 1, step: 1 }, async () => original)
  assert.equal(first.messages.length, 2)
  const second = await listener({ turn: 1, step: 1 }, async () => original)
  assert.equal(second.messages.length, 1)
  assert.equal(second, original)
})

test('exact confirmation is classified for the model; surrounding whitespace is ignored', async () => {
  const h = harness()
  const listener = h.listeners.get('agent/pre-step')
  const message = userMessage('u2', '  正確\n')
  const result = await listener({ turn: 2, step: 1 }, async () => enter([message]))
  const injected = result.messages.at(-1)
  assert.match(injected.content[0].text, /精確分類：確認關鍵字/)
  assert.match(injected.content[0].text, /立即依你上次回饋的「確認版理解」開始實際操作/)
})

test('exact cancellation is classified for the model', async () => {
  const h = harness()
  const listener = h.listeners.get('agent/pre-step')
  const result = await listener({ turn: 2, step: 1 }, async () => enter([userMessage('u3', '取消')]))
  const injected = result.messages.at(-1)
  assert.match(injected.content[0].text, /精確分類：取消關鍵字/)
  assert.match(injected.content[0].text, /立即退出該確認流程/)
})

test('a near-match is still a general submission', async () => {
  const h = harness()
  const listener = h.listeners.get('agent/pre-step')
  const result = await listener({ turn: 2, step: 1 }, async () => enter([userMessage('u4', '正确，开始')]))
  const injected = result.messages.at(-1)
  assert.match(injected.content[0].text, /精確分類：一般提交/)
})

test('only new real user messages are turned into directives', async () => {
  const h = harness()
  const listener = h.listeners.get('agent/pre-step')
  const context = { id: 'c1', role: 'user', content: [{ type: 'text', text: 'runtime context' }], source: { kind: 'context' } }
  const assistant = { id: 'a1', role: 'assistant', content: [{ type: 'text', text: '正確' }], source: { kind: 'model' } }
  const otherPlugin = { id: 'p1', role: 'user', content: [{ type: 'text', text: '正确' }], source: { kind: 'skill-autoroute' } }
  const original = enter([context, assistant, otherPlugin])
  const result = await listener({ turn: 3, step: 1 }, async () => original)
  assert.equal(result, original)
  assert.equal(result.messages.length, 3)
})

test('multiple admitted submissions each receive their own classification', async () => {
  const h = harness()
  const listener = h.listeners.get('agent/pre-step')
  const a = userMessage('m1', '先幫我理解這個需求')
  const b = userMessage('m2', '取消')
  const result = await listener({ turn: 4, step: 1 }, async () => enter([a, b]))
  assert.equal(result.messages.length, 4)
  assert.match(result.messages[2].content[0].text, /精確分類：一般提交/)
  assert.match(result.messages[3].content[0].text, /精確分類：取消關鍵字/)
})

test('non-enter decisions and empty batches pass through untouched', async () => {
  const h = harness()
  const listener = h.listeners.get('agent/pre-step')
  const passed = { kind: 'compact' }
  assert.equal(await listener({}, async () => passed), passed)
  const empty = enter([])
  assert.equal(await listener({}, async () => empty), empty)
  assert.equal(await listener({}, async () => null), null)
})

test('an aborted step is left untouched', async () => {
  const h = harness()
  const listener = h.listeners.get('agent/pre-step')
  const original = enter([userMessage('aborted', '一般訊息')])
  const result = await listener({ signal: { aborted: true } }, async () => original)
  assert.equal(result, original)
})
