import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  NOTICE_LINE,
  SKILL_BODY,
  SOURCE_KIND,
  classifySubmission,
  messageText,
  renderDirective,
} from '../lib/content.js'

test('confirm keywords are exactly 正确 and 正確 after trimming', () => {
  for (const value of ['正确', '正確', ' 正确 ', '\t正確\n', '\u3000正确\u3000', '正确\n\n']) {
    assert.equal(classifySubmission(value), 'confirm', JSON.stringify(value))
  }
})

test('cancel keyword is exactly 取消 after trimming', () => {
  for (const value of ['取消', ' 取消 ', '\t取消\n', '\u3000取消\u3000']) {
    assert.equal(classifySubmission(value), 'cancel', JSON.stringify(value))
  }
})

test('everything else is a general submission', () => {
  for (const value of [
    '',
    '   ',
    '正确，开始',
    '正确。',
    '正确!',
    '好的正确',
    '正 確',
    '正确\n取消',
    '取消吧',
    '取消！',
    '对',
    '好',
    '收到',
    '正确😀',
    '請正確處理',
    { text: '正确' },
    null,
    undefined,
  ]) {
    assert.equal(classifySubmission(value), 'general', JSON.stringify(value))
  }
})

test('messageText joins text blocks and ignores non-text blocks', () => {
  const message = {
    content: [
      { type: 'text', text: '第一段' },
      { type: 'image', source: { kind: 'file' } },
      { type: 'text', text: '第二段' },
    ],
  }
  assert.equal(messageText(message), '第一段\n第二段')
  assert.equal(messageText({ content: [{ type: 'image' }] }), '')
  assert.equal(messageText(null), '')
  assert.equal(messageText({}), '')
})

test('an image-only message produces an empty text and stays general', () => {
  const message = { content: [{ type: 'image', url: 'x' }] }
  assert.equal(classifySubmission(messageText(message)), 'general')
})

test('general directive contains the complete skill rules and exact notice line', () => {
  const rendered = renderDirective('general')
  assert.equal(rendered.kind, 'general')
  assert.equal(rendered.source.kind, SOURCE_KIND)
  assert.equal(rendered.source.form, 'instructions')
  assert.match(rendered.text, /^\[submit-confirm-loop\]/)
  assert.ok(rendered.text.includes(SKILL_BODY))
  assert.ok(SKILL_BODY.includes(NOTICE_LINE))
  assert.ok(rendered.text.includes(NOTICE_LINE))
})

test('confirm and cancel directives tell the model to distinguish an open flow from none', () => {
  const confirm = renderDirective('confirm')
  assert.equal(confirm.kind, 'confirm')
  assert.match(confirm.text, /確認關鍵字/)
  assert.match(confirm.text, /立即依你上次回饋的「確認版理解」開始實際操作/)
  assert.match(confirm.text, /沒有待確認的流程/)
  assert.equal(confirm.text.includes(SKILL_BODY), false)

  const cancel = renderDirective('cancel')
  assert.equal(cancel.kind, 'cancel')
  assert.match(cancel.text, /取消關鍵字/)
  assert.match(cancel.text, /立即退出該確認流程/)
  assert.match(cancel.text, /沒有待確認的流程/)
  assert.equal(cancel.text.includes(SKILL_BODY), false)
})

test('the shipped SKILL.md body stays identical to the registered SKILL_BODY', () => {
  const file = readFileSync(new URL('../skill/SKILL.md', import.meta.url), 'utf8')
  const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(file)
  assert.ok(match, 'SKILL.md has YAML frontmatter')
  assert.equal(file.slice(match[0].length).replace(/\r\n/g, '\n').trim(), SKILL_BODY.replace(/\r\n/g, '\n').trim())
})
