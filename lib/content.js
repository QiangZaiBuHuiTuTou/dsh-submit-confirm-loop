/**
 * Pure text and prompt content for dsh-submit-confirm-loop.
 *
 * Nothing here touches DSH at import time, so the classification rules and
 * rendered directives can be unit-tested with plain Node.
 */

/** Producer kind recorded on every synthetic message this plugin injects. */
export const SOURCE_KIND = 'submit-confirm-loop'

/** Addressable runtime skill name. */
export const SKILL_NAME = 'submit-confirm-loop'

/** Short model-facing description of the skill. */
export const SKILL_DESCRIPTION =
  '聊天框每次提交後自動套用的提交確認循環：先詳細回饋理解、搜尋已安裝技能並詢問確認。只有精確回覆「正确」或「正確」才開始實際操作；「取消」退出目前流程。'

/** Extra routing guidance for the skill catalog. */
export const SKILL_WHEN =
  '每次使用者在聊天框提交訊息時自動觸發；也用於使用者手動要求「提交確認循環」。判斷關鍵字時只接受整段文字去除首尾空白後恰好等於「正确」、「正確」或「取消」。'

/** The line every three-step confirmation reply must end with. */
export const NOTICE_LINE =
  '提示：只有明確回覆「正确」或「正確」兩字才會開始實際操作，回覆「取消」兩字則退出當前確認流程。'

/**
 * Full SKILL.md body, without YAML frontmatter.
 * Keep `skill/SKILL.md` in sync; the unit test checks that it ends with this.
 */
export const SKILL_BODY = `# 提交確認循環

每次使用者在聊天框送出訊息，都套用本流程。目標是：在動手前先把理解回饋給使用者、列出吻合的已安裝技能，並等待精確確認。

## 1. 判定本次提交

只比對這一次送出的完整文字：先去除整段最前與最後的空白（包含換行）。不要去除中間的字、標點、表情符號或符號。

- 確認：去除首尾空白後，文字恰好是「正确」或「正確」兩字（簡體或繁體各一種）。
- 取消：去除首尾空白後，文字恰好是「取消」兩字。
- 一般提交：其他所有內容。例如「正确，开始」「正确！」「好」「对」「收到」、含有其他字、標點、表情符號、附件或空白訊息，全部都是一般提交。

絕不能把一般提交當成確認，也不要做同義詞、近似字或隱含意思的猜測。

## 2. 一般提交：只做三步行動

1. 理解意圖：用條列詳細回饋你目前對使用者的理解，涵蓋目的、要處理的對象、範圍、期望結果、限制與不明確處。不要把猜測寫成定案。
2. 搜尋已安裝技能：查看目前可用的已安裝技能目錄，找出所有真正適合這項需求的技能，依吻合度由高到低排序，逐一寫出技能名稱與適合理由。若沒有，明說「目前沒有吻合的技能」。這一步只查找資訊，不執行技能。
3. 回饋並詢問確認：用清晰分區的格式呈現第 1、2 步的結果，最後請問使用者「以上理解最適合您的這項需求嗎？請確認。」並在回覆最後一行原樣寫：
${NOTICE_LINE}

三步行動期間不得執行使用者要求的實際任務，也不得呼叫會產生副作用、寫入檔案、上網查資料或生成結果的工具。輸出完三步行動就停下來等待回覆。

## 3. 等待確認時又收到一般提交

若使用者這次送來的不是精確的確認或取消關鍵字（例如補充說明、「好」或「正确，开始」），就視為新的「一般提交」：從第 1 步重新開始理解、搜尋已安裝技能，再次於最後一行附上提示，不要在這一輪執行實際操作。

## 4. 收到確認或取消

- 確認：若你先前依本流程的三步行動輸出理解並詢問確認，且該流程仍在等待回覆，而這次提交是精確的「正确」或「正確」，就是確認。以你上一則回饋的確認版理解為依據，立即開始實際操作；不要重新輸出三步行動，不要再詢問確認，也不要只回「收到」而不動手。
- 取消：若上述待確認流程存在，而這次提交是精確的「取消」，立即退出目前流程，不執行任何實際操作；簡短告知已取消即可。
- 若收到確認或取消關鍵字，但目前沒有這樣的待確認流程，只簡短說明目前沒有待確認的流程，不要執行任何實際操作。
`

/**
 * Classify the literal text of one submission.
 * Whitespace at both ends is ignored; nothing else is normalized.
 * @param {string} text full text of the submitted message
 * @returns {'confirm'|'cancel'|'general'}
 */
export function classifySubmission(text) {
  const value = typeof text === 'string' ? text.trim() : ''
  if (value === '正确' || value === '正確') return 'confirm'
  if (value === '取消') return 'cancel'
  return 'general'
}

/**
 * Collect the model-facing text blocks of a user message.
 * Non-text blocks (images, files, etc.) are ignored, so an image-only
 * submission yields an empty string and is classified as general.
 * @param {object} message a DSH UserMessage
 * @returns {string}
 */
export function messageText(message) {
  if (message === null || typeof message !== 'object' || !Array.isArray(message.content)) return ''
  const parts = []
  for (const block of message.content) {
    if (block === null || typeof block !== 'object') continue
    if (block.type === 'text' && typeof block.text === 'string') parts.push(block.text)
  }
  return parts.join('\n')
}

/**
 * Render the synthetic instruction appended after one submission.
 * The original user text is never echoed back in the injected directive.
 * @param {'confirm'|'cancel'|'general'} kind
 * @returns {{ kind: string, text: string, source: { kind: string, form: 'instructions' } }}
 */
export function renderDirective(kind) {
  const source = { kind: SOURCE_KIND, form: 'instructions' }
  const header = `[${SOURCE_KIND}] 插件自動指令（非使用者輸入）`

  if (kind === 'confirm') {
    return {
      kind,
      source,
      text: [
        header,
        '本次使用者提交的精確分類：確認關鍵字（「正确」或「正確」）。',
        '',
        '依對話上下文判斷：是否有一段你先前依 submit-confirm-loop 三步行動輸出理解並詢問確認、至今仍等待回覆的流程？',
        '- 有：使用者正在確認。立即依你上次回饋的「確認版理解」開始實際操作；不要重新輸出三步行動，不要再詢問確認，也不要只回「收到」之類的話而不行動。',
        '- 沒有：只簡短說明目前沒有待確認的流程，不要執行任何實際操作。',
      ].join('\n'),
    }
  }

  if (kind === 'cancel') {
    return {
      kind,
      source,
      text: [
        header,
        '本次使用者提交的精確分類：取消關鍵字「取消」。',
        '',
        '依對話上下文判斷：是否有一段你先前依 submit-confirm-loop 三步行動輸出理解並詢問確認、至今仍等待回覆的流程？',
        '- 有：立即退出該確認流程，不執行其中的實際操作，簡短告知已取消即可，不要繼續三步行動。',
        '- 沒有：只簡短說明目前沒有待確認的流程，不要執行任何實際操作。',
      ].join('\n'),
    }
  }

  return {
    kind: 'general',
    source,
    text: [
      header,
      '本次使用者提交的精確分類：一般提交（整段文字去除首尾空白後，不是恰好等於「正确」、「正確」或「取消」）。',
      '',
      '以下 submit-confirm-loop 技能已自動觸發。本次回覆只完成三步行動，不得直接執行使用者要求的實際任務；請依完整規則執行：',
      '',
      SKILL_BODY,
    ].join('\n'),
  }
}
