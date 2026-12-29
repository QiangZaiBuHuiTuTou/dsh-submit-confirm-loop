import assert from 'node:assert/strict'
import test from 'node:test'
import {
  INTERRUPTED_SUMMARY,
  MAX_RESUME_PARTIAL_CHARS,
  SKILL_BODY,
  SKILL_DESCRIPTION,
  SKILL_WHEN,
  SOURCE_KIND,
  UNEXPECTED_FAILURE_CODES,
  assistantStreamText,
  classifySubmission,
  clipResumePartial,
  findResumablePartialText,
  findResumableTurnEnd,
  interruptionDetail,
  isUnexpectedInterruption,
  renderDirective,
  renderInterruptionNotice,
} from '../lib/content.js'

let sequence = 0
function event(type, data) {
  sequence += 1
  return { type, seq: sequence, time: 1000 + sequence, data }
}

const quotaFailure = { kind: 'error', error: { code: 'QUOTA', message: 'quota exhausted' } }
const userData = { id: 'u', role: 'user', content: [{ type: 'text', text: '繼續' }], source: { kind: 'user' } }

function interruptedTurn(turn = 1) {
  return [
    event('turn/start', { turn }),
    event('user/message', userData),
    event('turn/end', { turn, reason: quotaFailure }),
  ]
}

test('resume keywords are exactly 继续 and 繼續 after trimming', () => {
  for (const value of ['继续', '繼續', ' 继续 ', '\t繼續\n', '\u3000继续\u3000', '繼續\n\n']) {
    assert.equal(classifySubmission(value), 'resume', JSON.stringify(value))
  }
})

test('near-resume phrases remain general submissions, never confirmation', () => {
  for (const value of ['继续做', '繼續！', '继续，开始', '继续吧', '繼續\n取消', '继续', '继 续']) {
    assert.notEqual(classifySubmission(value), 'confirm', JSON.stringify(value))
  }
  for (const value of ['继续做', '繼續！', '继续，开始', '继续吧', '繼續\n取消', '继 续']) {
    assert.equal(classifySubmission(value), 'general', JSON.stringify(value))
  }
})

test('provider, transport, quota and interrupted turns count as unexpected interruptions', () => {
  for (const code of UNEXPECTED_FAILURE_CODES) {
    assert.equal(isUnexpectedInterruption({ kind: 'error', error: { code } }), true, code)
  }
  for (const code of ['HTTP_408', 'HTTP_429', 'HTTP_500', 'HTTP_502', 'HTTP_503', 'HTTP_599']) {
    assert.equal(isUnexpectedInterruption({ kind: 'error', error: { code } }), true, code)
  }
  assert.equal(isUnexpectedInterruption({ kind: 'interrupted' }), true)
  assert.equal(isUnexpectedInterruption({ kind: 'aborted', reason: { kind: 'disposed' } }), true)
  assert.ok(UNEXPECTED_FAILURE_CODES.includes('QUOTA'))
  assert.ok(UNEXPECTED_FAILURE_CODES.includes('TIMEOUT'))
})

test('normal ends, user cancellations and non-LLM failures are not unexpected interruptions', () => {
  const reasons = [
    { kind: 'completed' },
    { kind: 'blocked' },
    { kind: 'max-tokens' },
    { kind: 'aborted', reason: { kind: 'user' } },
    { kind: 'aborted', reason: { kind: 'parent' } },
    { kind: 'aborted', reason: { kind: 'hook', reason: 'stop' } },
    { kind: 'error', error: { code: 'UNKNOWN' } },
    { kind: 'error', error: { code: 'AUTH' } },
    { kind: 'error', error: { code: 'INVALID_REQUEST' } },
    { kind: 'error', error: { code: 'CONTEXT_WINDOW_EXCEEDED' } },
    { kind: 'error', error: { code: 'CONTENT_REFUSED' } },
    { kind: 'error', error: { code: 'HTTP_400' } },
    { kind: 'error', error: { code: 'HTTP_404' } },
    { kind: 'error', error: {} },
    { kind: 'error' },
    {},
    null,
    undefined,
  ]
  for (const reason of reasons) assert.equal(isUnexpectedInterruption(reason), false, JSON.stringify(reason))
})

test('interruption details are human-readable for the supported reasons', () => {
  assert.match(interruptionDetail(quotaFailure), /模型或連線錯誤.*QUOTA/)
  assert.match(interruptionDetail({ kind: 'interrupted' }), /未正常結束/)
  assert.match(interruptionDetail({ kind: 'aborted', reason: { kind: 'disposed' } }), /主機停止/)
})

test('an interrupted latest turn is resumable once the next turn has started', () => {
  const events = [...interruptedTurn(1), event('turn/start', { turn: 2 })]
  assert.equal(findResumableTurnEnd(events, 2).type, 'turn/end')
  assert.equal(findResumableTurnEnd(events, 2).data.turn, 1)
})

test('the interruption is not resumable without an open current turn or after a normal end', () => {
  const events = interruptedTurn(1)
  assert.equal(findResumableTurnEnd(events, 2), null, 'current turn/start not present yet')
  const completed = event('turn/end', { turn: 2, reason: { kind: 'completed' } })
  assert.equal(findResumableTurnEnd([...events, event('turn/start', { turn: 2 }), completed, event('turn/start', { turn: 3 })], 3), null)
  const cancelled = event('turn/end', { turn: 1, reason: { kind: 'aborted', reason: { kind: 'user' } } })
  assert.equal(findResumableTurnEnd([event('turn/start', { turn: 1 }), cancelled, event('turn/start', { turn: 2 })], 2), null)
  const unknown = event('turn/end', { turn: 1, reason: { kind: 'error', error: { code: 'UNKNOWN' } } })
  assert.equal(findResumableTurnEnd([event('turn/start', { turn: 1 }), unknown, event('turn/start', { turn: 2 })], 2), null)
})

test('a newer user message in the current turn supersedes the old interruption; our notice does not', () => {
  const events = [...interruptedTurn(1)]
  const notice = event('user/message', {
    id: 'notice',
    role: 'user',
    content: [{ type: 'text', text: 'notice' }],
    source: { kind: SOURCE_KIND, form: 'notice', summary: INTERRUPTED_SUMMARY },
  })
  events.push(event('turn/start', { turn: 2 }), notice)
  assert.ok(findResumableTurnEnd(events, 2), 'plugin notice is not a new user submission')

  events.push(event('user/message', userData))
  assert.equal(findResumableTurnEnd(events, 2), null, 'real user message means the old reply was superseded')
})

test('an old interruption behind a newer completed turn is not resumable', () => {
  const events = [
    ...interruptedTurn(1),
    event('turn/start', { turn: 2 }),
    event('user/message', userData),
    event('assistant/message', { turn: 2, step: 1, message: { content: [{ type: 'text', text: '完成' }] } }),
    event('turn/end', { turn: 2, reason: { kind: 'completed' } }),
    event('turn/start', { turn: 3 }),
  ]
  assert.equal(findResumableTurnEnd(events, 3), null)
})

test('assistantStreamText reads text chunks and text-delta chunks but ignores other records', () => {
  const stream = [
    { type: 'text-chunks', texts: ['中斷前', '的片段'] },
    { type: 'reasoning', text: 'do not quote this' },
    { type: 'chunk', chunk: { type: 'text-delta', text: '！' } },
    { type: 'chunk', chunk: { type: 'tool-call-delta', text: 'not text' } },
  ]
  assert.equal(assistantStreamText(stream), '中斷前的片段！')
  assert.equal(assistantStreamText(null), '')
})

test('partial text is recovered from a failed attempt or an interrupted assistant message', () => {
  const attempt = event('assistant/attempt', {
    turn: 1,
    step: 1,
    stream: [{ type: 'text-chunks', texts: ['已經', '寫到一半'] }, { type: 'reasoning', text: 'x' }],
  })
  const end = event('turn/end', { turn: 1, reason: quotaFailure })
  const events = [event('turn/start', { turn: 1 }), attempt, end, event('turn/start', { turn: 2 })]
  assert.equal(findResumablePartialText(events, end), '已經寫到一半')

  const interrupted = event('assistant/message', {
    turn: 1,
    step: 1,
    message: { content: [{ type: 'text', text: '中斷時的可見文字' }, { type: 'reasoning', text: 'x' }] },
    interrupted: true,
  })
  const events2 = [event('turn/start', { turn: 1 }), interrupted, end, event('turn/start', { turn: 2 })]
  assert.equal(findResumablePartialText(events2, end), '中斷時的可見文字')
})

test('partial text is not taken from an earlier completed step or a previous turn', () => {
  const end = event('turn/end', { turn: 2, reason: quotaFailure })
  const events = [
    event('turn/start', { turn: 2 }),
    event('assistant/attempt', { turn: 2, step: 1, stream: [{ type: 'text-chunks', texts: ['舊的失敗'] }] }),
    event('assistant/message', { turn: 2, step: 1, message: { content: [{ type: 'text', text: '正常輸出' }] } }),
    end,
  ]
  assert.equal(findResumablePartialText(events, end), '')
})

test('long partial text keeps only the last 8000 characters', () => {
  const long = 'a'.repeat(MAX_RESUME_PARTIAL_CHARS + 200) + 'TAIL'
  const clipped = clipResumePartial(long)
  assert.ok(clipped.endsWith('TAIL'))
  assert.ok(clipped.includes('8000'))
  assert.ok(clipped.length < long.length)
  assert.equal(clipResumePartial('short'), 'short')
})

test('resume directive with a verified interruption quotes the partial text and never treats it as confirmation', () => {
  const rendered = renderDirective('resume', { resumable: true, reason: quotaFailure, partialText: '中斷前的輸出' })
  assert.equal(rendered.kind, 'resume')
  assert.match(rendered.text, /分類：接續關鍵字/)
  assert.match(rendered.text, /上一個回合確實意外中斷（模型或連線錯誤，代碼 QUOTA）/)
  assert.match(rendered.text, /「继续」或「繼續」不是確認/)
  assert.ok(rendered.text.includes('<<<中斷前的部分回覆開始>>>\n中斷前的輸出\n<<<中斷前的部分回覆結束>>>'))
  assert.equal(rendered.text.includes(SKILL_BODY), false)
})

test('resume directive without verified interruption says there is nothing to resume', () => {
  const rendered = renderDirective('resume', { resumable: false, partialText: '不該出現的片段' })
  assert.match(rendered.text, /目前沒有因意外中斷而可接續的未完成回覆/)
  assert.equal(rendered.text.includes('不該出現的片段'), false)
  assert.equal(rendered.text.includes('<<<中斷前的部分回覆開始>>>'), false)
  assert.equal(rendered.text.includes(SKILL_BODY), false)
})

test('resume directive falls back to conversation context when the log could not be checked', () => {
  const rendered = renderDirective('resume')
  assert.match(rendered.text, /外掛這次無法核對會話事件/)
  assert.match(rendered.text, /「继续」或「繼續」不是確認/)
  assert.equal(rendered.text.includes('部分回覆開始'), false)
})

test('interruption notice is a short-summary context message that explains 继续 without confirming', () => {
  const notice = renderInterruptionNotice(quotaFailure)
  assert.equal(notice.kind, 'interrupted')
  assert.equal(notice.source.kind, SOURCE_KIND)
  assert.equal(notice.source.form, 'notice')
  assert.equal(notice.source.summary, INTERRUPTED_SUMMARY)
  assert.ok(notice.source.summary.length <= 120)
  assert.match(notice.text, /模型回覆意外中斷.*QUOTA/)
  assert.match(notice.text, /继续」或「繼續/)
  assert.match(notice.text, /不是使用者提交的訊息/)
  assert.match(notice.text, /不是確認/)
})

test('skill metadata mentions the resume keyword and its non-confirmation boundary', () => {
  assert.ok(SKILL_DESCRIPTION.includes('继续'))
  assert.ok(SKILL_WHEN.includes('继续'))
  assert.ok(SKILL_BODY.includes('回覆意外中斷與接續'))
  assert.ok(SKILL_BODY.includes('繼續」永遠不是確認'))
})
