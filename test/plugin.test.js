import assert from 'node:assert/strict'
import test from 'node:test'
import { apply, inject, name } from '../index.js'
import { INTERRUPTED_SUMMARY, SKILL_BODY, SKILL_DESCRIPTION, SKILL_NAME, SOURCE_KIND } from '../lib/content.js'

function harness(options = {}) {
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
    workingDirectory: {
      get(session) {
        return options.workspacePath ?? session?.header?.cwd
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
  assert.deepEqual(inject, ['skills', 'workingDirectory'])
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

test('a directive carries the committed working directory, not a hard-coded workspace name', async () => {
  const workspace = 'D:\\Work\\另一個專案'
  const h = harness({ workspacePath: workspace })
  const listener = h.listeners.get('agent/pre-step')
  const session = {
    id: 's-workspace-path',
    header: { cwd: 'D:\\stale\\original-header' },
    readEvents: async () => [],
  }
  const result = await listener(
    { turn: 1, step: 1, agent: { id: 'a', session } },
    async () => enter([userMessage('u-workdir', '請幫我整理資料')]),
  )
  const text = result.messages.at(-1).content[0].text
  assert.ok(text.includes(`[本會話目前實際工作區路徑]\n${workspace}\n`))
  assert.match(text, /第一條固定先寫「實操路徑：<路徑>」/)
  assert.match(text, /默認在該實操路徑下新建一個以任務內容自動識別、自動命名的任務文件夾/)
  assert.match(text, /不存在才建立新文件夾並在其中操作/)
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

let eventSequence = 100
function sessionEvent(type, data) {
  eventSequence += 1
  return { type, seq: eventSequence, time: 2000 + eventSequence, data }
}

function settle() {
  return new Promise((resolve) => setTimeout(resolve, 25))
}

test('resume with a verified interrupted log quotes the partial reply', async () => {
  const events = [
    sessionEvent('turn/start', { turn: 1 }),
    sessionEvent('user/message', { id: 'old', role: 'user', content: [{ type: 'text', text: '幫我寫報告' }], source: { kind: 'user' } }),
    sessionEvent('assistant/attempt', {
      turn: 1,
      step: 1,
      stream: [{ type: 'text-chunks', texts: ['第一章', '已經寫到一半'] }],
    }),
    sessionEvent('turn/end', { turn: 1, reason: { kind: 'error', error: { code: 'QUOTA', message: 'quota' } } }),
    sessionEvent('turn/start', { turn: 2 }),
  ]
  let readCount = 0
  const session = {
    id: 's-resume',
    header: {},
    readEvents: async () => {
      readCount += 1
      return events
    },
  }
  const h = harness()
  const listener = h.listeners.get('agent/pre-step')
  const result = await listener(
    { turn: 2, step: 1, agent: { id: 'a', session } },
    async () => enter([userMessage('u-resume', '  繼續\n')]),
  )
  const injected = result.messages.at(-1)
  assert.equal(readCount, 1)
  assert.equal(injected.source.kind, SOURCE_KIND)
  assert.match(injected.content[0].text, /精確分類：接續關鍵字/)
  assert.match(injected.content[0].text, /上一個回合確實意外中斷（模型或連線錯誤，代碼 QUOTA）/)
  assert.match(injected.content[0].text, /「继续」或「繼續」不是確認/)
  assert.ok(injected.content[0].text.includes('<<<中斷前的部分回覆開始>>>\n第一章已經寫到一半\n<<<中斷前的部分回覆結束>>>'))
  assert.equal(injected.content[0].text.includes(SKILL_BODY), false)
})

test('resume after a normal completion says there is nothing to resume', async () => {
  const events = [
    sessionEvent('turn/start', { turn: 1 }),
    sessionEvent('turn/end', { turn: 1, reason: { kind: 'completed' } }),
    sessionEvent('turn/start', { turn: 2 }),
  ]
  const session = { id: 's-complete', header: {}, readEvents: async () => events }
  const h = harness()
  const listener = h.listeners.get('agent/pre-step')
  const result = await listener(
    { turn: 2, step: 1, agent: { id: 'a', session } },
    async () => enter([userMessage('u-resume-2', '继续')]),
  )
  const text = result.messages.at(-1).content[0].text
  assert.match(text, /目前沒有因意外中斷而可接續的未完成回覆/)
  assert.equal(text.includes('確實意外中斷'), false)
})

test('resume falls back to conversation context when reading the log fails', async () => {
  const session = { id: 's-broken', readEvents: async () => { throw new Error('read failed') } }
  const h = harness()
  const listener = h.listeners.get('agent/pre-step')
  const result = await listener(
    { turn: 2, step: 1, agent: { id: 'a', session } },
    async () => enter([userMessage('u-resume-3', '继续')]),
  )
  assert.match(result.messages.at(-1).content[0].text, /外掛這次無法核對會話事件/)
})

test('the session log is read once for initial hydration, then ordinary submissions do not read it', async () => {
  let readCount = 0
  const session = { id: 's-hydrate-once', header: {}, readEvents: async () => { readCount += 1; return [] } }
  const h = harness()
  const listener = h.listeners.get('agent/pre-step')
  await listener(
    { turn: 2, step: 1, agent: { id: 'a', session } },
    async () => enter([userMessage('u-general-1', '幫我整理資料')]),
  )
  assert.equal(readCount, 1)
  await listener(
    { turn: 3, step: 1, agent: { id: 'a', session } },
    async () => enter([userMessage('u-general-2', '再幫我整理另一份')]),
  )
  assert.equal(readCount, 1)
})

function askSessionEvents(callId, answers, idPrefix = 'scl-req::') {
  return [
    sessionEvent('tool/call', {
      turn: 8,
      step: 1,
      callId,
      name: 'ask_user_question',
      arguments: JSON.stringify({ questions: answers.map((answer) => ({ id: `${idPrefix}${answer.skill}` })) }),
    }),
    sessionEvent('tool/result', {
      turn: 8,
      step: 1,
      message: {
        id: `result-${callId}`,
        role: 'tool',
        toolCallId: callId,
        content: [{
          type: 'text',
          text: JSON.stringify({
            answers: answers.map(({ skill, ...answer }) => ({ id: `${idPrefix}${skill}`, ...answer })),
          }),
        }],
      },
    }),
  ]
}

test('the first directive replays earlier invocations and recorded requirements for this session', async () => {
  const events = [
    sessionEvent('user/message', {
      id: 'old-skill-1',
      role: 'user',
      content: [],
      source: { kind: 'skill-invocation', name: 'dsh-doc' },
    }),
    ...askSessionEvents('ask-old-1', [{ skill: 'dsh-doc', selected: [], custom: '先查 API 再回答' }]),
    sessionEvent('tool/call', {
      turn: 8,
      step: 1,
      callId: 'skill-old-2',
      name: 'skill',
      arguments: JSON.stringify({ name: 'zh-tdd' }),
    }),
    sessionEvent('tool/result', {
      turn: 8,
      step: 1,
      message: { id: 'result-old-2', role: 'tool', toolCallId: 'skill-old-2', content: [{ type: 'text', text: 'loaded' }] },
    }),
  ]
  let readCount = 0
  const session = { id: 's-replay-state', header: {}, readEvents: async () => { readCount += 1; return events } }
  const h = harness()
  const listener = h.listeners.get('agent/pre-step')
  const result = await listener(
    { turn: 9, step: 1, agent: { id: 'a', session } },
    async () => enter([userMessage('u-after-reload', '再幫我整理資料')]),
  )
  const text = result.messages.at(-1).content[0].text
  assert.equal(readCount, 1)
  assert.match(text, /已調用過的技能（依首次調用順序）：「dsh-doc」、「zh-tdd」/)
  assert.match(text, /dsh-doc：使用者自主輸入的調用要求 →「先查 API 再回答」/)
  assert.match(text, /以上只是外掛在本工作階段保存的事實/)
  assert.ok(text.indexOf('[外掛記錄的本次工作階段狀態]') > text.indexOf(SKILL_BODY))
})

test('the exact change request gets its own directive with the tracked invoked skills', async () => {
  const events = [
    sessionEvent('user/message', {
      id: 'old-skill-change',
      role: 'user',
      content: [],
      source: { kind: 'skill-invocation', name: 'dsh-doc' },
    }),
  ]
  const session = { id: 's-change-directive', header: {}, readEvents: async () => events }
  const h = harness()
  const listener = h.listeners.get('agent/pre-step')
  const result = await listener(
    { turn: 9, step: 1, agent: { id: 'a', session } },
    async () => enter([userMessage('u-change', '更改技能要求')]),
  )
  const text = result.messages.at(-1).content[0].text
  assert.match(text, /精確分類：更改技能要求/)
  assert.match(text, /不要先檢查待確認流程/)
  assert.match(text, /已調用技能（依首次調用順序，共 1 個）：「dsh-doc」/)
  assert.ok(text.includes(SKILL_BODY))
  assert.equal(text.includes('精確分類：一般提交'), false)
})

test('live committed skill and answer events update the next directive without another log read', async () => {
  let readCount = 0
  const appended = []
  const session = {
    id: 's-live-state',
    header: {},
    readEvents: async () => { readCount += 1; return [] },
    append: (...args) => appended.push(args),
  }
  const h = harness()
  const onSessionEvent = h.listeners.get('session/event')
  const listener = h.listeners.get('agent/pre-step')

  await listener(
    { turn: 2, step: 1, agent: { id: 'a', session } },
    async () => enter([userMessage('u-first-after-load', '第一次在這外掛版本中提交')]),
  )
  assert.equal(readCount, 1)

  const liveEvents = [
    sessionEvent('tool/call', {
      turn: 3,
      step: 1,
      callId: 'live-skill',
      name: 'skill',
      arguments: JSON.stringify({ name: 'zh-code-review' }),
    }),
    sessionEvent('tool/result', {
      turn: 3,
      step: 1,
      message: { id: 'result-live-skill', role: 'tool', toolCallId: 'live-skill', content: [{ type: 'text', text: 'ok' }] },
    }),
    ...askSessionEvents('ask-live', [{ skill: 'zh-code-review', selected: ['只看安全性'], custom: '' }]),
  ]
  for (const event of liveEvents) onSessionEvent(session, event)
  await settle()
  assert.equal(appended.length, 0)

  const result = await listener(
    { turn: 4, step: 1, agent: { id: 'a', session } },
    async () => enter([userMessage('u-second-after-load', '繼續一般提交')]),
  )
  const text = result.messages.at(-1).content[0].text
  assert.equal(readCount, 1, 'the live events update in-memory state; no extra readEvents call')
  assert.match(text, /已調用過的技能（依首次調用順序）：「zh-code-review」/)
  assert.match(text, /zh-code-review：使用者選擇的推薦調用語句 →「只看安全性」/)
})

test('an unexpected turn end appends one frozen notice message after publication ends', async () => {
  const h = harness()
  const onSessionEvent = h.listeners.get('session/event')
  assert.equal(typeof onSessionEvent, 'function')
  const appended = []
  let publishing = true
  const session = {
    id: 's-notice',
    header: {},
    append(type, data, options) {
      if (publishing) throw new Error('reentrant append')
      appended.push({ type, data, options })
      return { type, seq: 777 }
    },
  }
  const end = sessionEvent('turn/end', { turn: 3, reason: { kind: 'error', error: { code: 'QUOTA' } } })
  onSessionEvent(session, end)
  publishing = false
  await settle()

  assert.equal(appended.length, 1)
  assert.equal(appended[0].type, 'user/message')
  assert.equal(appended[0].options.surfaceOp, 'append')
  assert.equal(appended[0].data.source.kind, SOURCE_KIND)
  assert.equal(appended[0].data.source.form, 'notice')
  assert.equal(appended[0].data.source.summary, INTERRUPTED_SUMMARY)
  assert.match(appended[0].data.content[0].text, /模型回覆意外中斷.*QUOTA/)
  assert.equal(appended[0].data.source.kind === 'user', false)

  onSessionEvent(session, end)
  await settle()
  assert.equal(appended.length, 1, 'same turn/end is never notified twice')
})

test('non-interruption ends, subagent sessions and non-end events append nothing', async () => {
  const h = harness()
  const onSessionEvent = h.listeners.get('session/event')
  const appended = []
  const session = { id: 's-ignore', header: {}, append: (...args) => appended.push(args) }
  onSessionEvent(session, sessionEvent('turn/start', { turn: 1 }))
  onSessionEvent(session, sessionEvent('assistant/message', { turn: 1, step: 1, message: {} }))
  for (const reason of [
    { kind: 'completed' },
    { kind: 'max-tokens' },
    { kind: 'aborted', reason: { kind: 'user' } },
    { kind: 'error', error: { code: 'UNKNOWN' } },
  ]) {
    onSessionEvent(session, sessionEvent('turn/end', { turn: 2, reason }))
  }
  await settle()
  assert.equal(appended.length, 0)

  const subagent = { id: 's-subagent', header: { origin: 'subagent' }, append: (...args) => appended.push(args) }
  onSessionEvent(subagent, sessionEvent('turn/end', { turn: 2, reason: { kind: 'error', error: { code: 'QUOTA' } } }))
  await settle()
  assert.equal(appended.length, 0)
})

test('a failed notice append is logged and never breaks event dispatch', async () => {
  const h = harness()
  const onSessionEvent = h.listeners.get('session/event')
  const session = { id: 's-append-fails', header: {}, append() { throw new Error('append failed') } }
  onSessionEvent(session, sessionEvent('turn/end', { turn: 4, reason: { kind: 'error', error: { code: 'QUOTA' } } }))
  await settle()
  assert.ok(h.warnings.some((line) => line.includes('interruption notice not appended')))
})
