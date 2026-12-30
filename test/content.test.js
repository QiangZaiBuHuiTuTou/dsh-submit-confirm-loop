import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  CHANGE_BATCH_SIZE,
  CHANGE_HINT_LINE,
  CHANGE_PICK_PREFIX,
  CHANGE_REQUEST,
  CUSTOM_QUESTION_PREFIX,
  NOTICE_LINE,
  OPTION_CUSTOM,
  OPTION_NOT_USE,
  REQUIREMENT_QUESTION_PREFIX,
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

test('change request is exactly 更改技能要求 after trimming', () => {
  for (const value of [CHANGE_REQUEST, ` ${CHANGE_REQUEST} `, `\t${CHANGE_REQUEST}\n`, `\u3000${CHANGE_REQUEST}\u3000`]) {
    assert.equal(classifySubmission(value), 'change', JSON.stringify(value))
  }
})

test('near-change phrases remain general submissions', () => {
  for (const value of [
    '更改技能要求！',
    '更改技能要求。',
    '更改技能要求吧',
    '我要更改技能要求',
    '更改技能要求谢谢',
    '更改 技能要求',
    '更改技能 要求',
    '更改技能',
    '更改要求',
    '更改技能要求\n继续',
  ]) {
    assert.equal(classifySubmission(value), 'general', JSON.stringify(value))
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

test('the real workspace path is appended verbatim and guarded by explicit path rules', () => {
  const workspace = 'E:\\Work\\另一個項目'
  for (const kind of ['confirm', 'cancel', 'resume', 'change', 'general']) {
    const rendered = renderDirective(kind, { workspacePath: workspace })
    assert.ok(rendered.text.endsWith(`[本會話目前實際工作區路徑]\n${workspace}\n以上是插件用 workingDirectory.get(session) 讀到的實際路徑，不是使用者本次提交的內容；回饋時照此顯示，不要自行假設或硬編碼。`), kind)
  }
  assert.ok(SKILL_BODY.includes('第一條固定先寫「實操路徑：<路徑>」'))
  assert.ok(SKILL_BODY.includes('不可自行假設、改寫或硬編碼成別的工作區'))
  assert.ok(SKILL_BODY.includes('默認在該實操路徑下新建一個以任務內容自動識別、自動命名的任務文件夾'))
  assert.ok(SKILL_BODY.includes('確認後的實操路徑與任務文件夾'))
  assert.ok(SKILL_BODY.includes('不存在才建立新文件夾並在其中操作'))
  assert.ok(SKILL_BODY.includes('等待確認期間只展示路徑與安排'))
})

test('the notice line appends the exact simplified hint for changing requirements', () => {
  assert.equal(CHANGE_HINT_LINE, '如需更改技能调用要求，请只输入“更改技能要求”六个字')
  assert.ok(NOTICE_LINE.endsWith(CHANGE_HINT_LINE))
  assert.ok(SKILL_BODY.includes(CHANGE_HINT_LINE))
  assert.ok(SKILL_BODY.includes('更改技能要求'))
})

test('three-step feedback uses indented sub-bullets and the notice is a four-line two-space block', () => {
  assert.deepEqual(NOTICE_LINE.split('\n'), [
    '提示：',
    '  只有明確回覆「正确」或「正確」兩字才會開始實際操作。',
    '  回覆「取消」兩字則退出當前確認流程。',
    `  ${CHANGE_HINT_LINE}`,
  ])

  for (const needle of [
    '內容從下一行起寫次級分點',
    '次級分點以「   - 」開頭',
    '每一點只講一件事',
    '可以一直增加分點把細節說完整',
    '每一項目各佔一點',
    '`提示：` 必須單獨成行',
    '三則提示各佔一行、行首固定空兩格、不加項目符號',
    '未來新增提示時也沿用每則一行、行首空兩格的格式',
  ]) {
    assert.ok(SKILL_BODY.includes(needle), `SKILL_BODY should include ${JSON.stringify(needle)}`)
  }

  const body = SKILL_BODY.split('\n')
  for (const heading of ['1. 理解意圖：', '2. 搜尋已安裝技能：', '3. 回饋並詢問確認：']) {
    const index = body.indexOf(heading)
    assert.ok(index >= 0, `${heading} is on its own line`)
    assert.match(body[index + 1], /^   - /, `${heading} is followed by an indented sub-bullet`)
  }
})

test('skill rules require the question card, exact option order, and the four-skill batches', () => {
  for (const needle of [
    'ask_user_question',
    REQUIREMENT_QUESTION_PREFIX,
    CUSTOM_QUESTION_PREFIX,
    CHANGE_PICK_PREFIX,
    OPTION_CUSTOM,
    OPTION_NOT_USE,
    'multi_select: false',
    'multi_select: true',
    '不要加「(Recommended)」標記',
    'custom 非空',
    '只在本工作階段有效',
    '不要寫入檔案',
  ]) {
    assert.ok(SKILL_BODY.includes(needle), `SKILL_BODY should include ${JSON.stringify(needle)}`)
  }
  assert.ok(SKILL_BODY.includes(`每批最多 ${CHANGE_BATCH_SIZE} 個`))
  assert.ok(SKILL_BODY.includes(`最後不足 ${CHANGE_BATCH_SIZE} 個也單獨作為最後一批顯示`))
})

test('change directive names the exact trigger and lists only the tracked invoked skills', () => {
  const stateSummary = '[外掛記錄的本次工作階段狀態]\n已調用過的技能（依首次調用順序）：「dsh-doc」、「zh-tdd」'
  const rendered = renderDirective('change', {
    invokedSkills: ['dsh-doc', 'zh-tdd'],
    stateSummary,
  })
  assert.equal(rendered.kind, 'change')
  assert.equal(rendered.source.form, 'instructions')
  assert.match(rendered.text, /精確分類：更改技能要求/)
  assert.match(rendered.text, /不要先檢查待確認流程/)
  assert.match(rendered.text, /不要要求使用者再回覆「正确」/)
  assert.ok(rendered.text.includes('「dsh-doc」、「zh-tdd」'))
  assert.ok(rendered.text.includes(SKILL_BODY))
  assert.ok(rendered.text.endsWith(`\n\n${stateSummary}`))
})

test('change directive handles a session with no tracked invoked skill', () => {
  const rendered = renderDirective('change', { invokedSkills: [], stateSummary: 'state' })
  assert.match(rendered.text, /已調用技能：\（無\）/)
  assert.ok(rendered.text.includes('以對話紀錄為準'))
  assert.ok(rendered.text.includes(SKILL_BODY))
})

test('state summary is carried by every directive kind when supplied', () => {
  for (const kind of ['confirm', 'cancel', 'resume', 'change', 'general']) {
    const rendered = renderDirective(kind, { stateSummary: '[state-summary]' })
    assert.ok(rendered.text.endsWith('\n\n[state-summary]'), kind)
  }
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
