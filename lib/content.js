/**
 * Pure text and prompt content for dsh-submit-confirm-loop.
 *
 * Nothing here touches DSH at import time, so the classification rules,
 * interruption predicates, and rendered directives can be unit-tested with
 * plain Node.
 */

/** Producer kind recorded on every synthetic message this plugin injects. */
export const SOURCE_KIND = 'submit-confirm-loop'

/** Addressable runtime skill name. */
export const SKILL_NAME = 'submit-confirm-loop'

import {
  CHANGE_BATCH_SIZE,
  CHANGE_PICK_PREFIX,
  CHANGE_REQUEST,
  CUSTOM_QUESTION_PREFIX,
  OPTION_CUSTOM,
  OPTION_NOT_USE,
  REQUIREMENT_QUESTION_PREFIX,
} from './invocation.js'

export {
  CHANGE_BATCH_SIZE,
  CHANGE_PICK_PREFIX,
  CHANGE_REQUEST,
  CUSTOM_QUESTION_PREFIX,
  OPTION_CUSTOM,
  OPTION_NOT_USE,
  REQUIREMENT_QUESTION_PREFIX,
}

/** Short model-facing description of the skill. */
export const SKILL_DESCRIPTION =
  '聊天框每次提交後自動套用的提交確認循環：先詳細回饋理解、為吻合的已安裝技能以選項詢問並記錄調用要求、搜尋已安裝技能並詢問確認。只有精確回覆「正确」或「正確」才開始實際操作；「取消」退出目前流程；回覆意外中斷後可用「继续」或「繼續」接續；精確輸入「更改技能要求」可直接更改本工作階段的調用要求。'

/** Extra routing guidance for the skill catalog. */
export const SKILL_WHEN =
  '每次使用者在聊天框提交訊息時自動觸發；也用於使用者手動要求「提交確認循環」。判斷關鍵字時只接受整段文字去除首尾空白後恰好等於「正确」、「正確」、「取消」、「继续」、「繼續」或「更改技能要求」。遇到模型回覆意外中斷，用「继续」或「繼續」接續（不是確認）；精確輸入「更改技能要求」直接進入更改本工作階段調用要求的選項流程。'

/** Exact phrase that opens the change-calling-requirements flow. */
export const CHANGE_HINT_LINE = '如需更改技能调用要求，请只输入“更改技能要求”六个字'

/** The multi-line notice block every three-step confirmation reply must end with. */
export const NOTICE_LINE = [
  '提示：',
  '  只有明確回覆「正确」或「正確」兩字才會開始實際操作。',
  '  回覆「取消」兩字則退出當前確認流程。',
  `  ${CHANGE_HINT_LINE}`,
].join('\n')

/** One-line summary of the notice appended after an unexpected turn end. */
export const INTERRUPTED_SUMMARY =
  '模型回覆意外中斷；可精確回覆「继续」或「繼續」接續（不會當成確認）。'

/**
 * Full SKILL.md body, without YAML frontmatter.
 * Keep `skill/SKILL.md` in sync; the unit test checks that it ends with this.
 */
export const SKILL_BODY = [
  '# 提交確認循環',
  '',
  '每次使用者在聊天框送出訊息，都套用本流程。目標是：在動手前先回饋理解、以聊天框選項確認吻合技能的調用要求、列出已安裝技能，並等待精確確認。需要選項時，一律呼叫內建 ask_user_question 工具（下稱選項框）；它是這個流程的一部分，不屬於實際任務。若模型回覆意外中斷，則可使用接續流程。',
  '',
  '## 1. 判定本次提交',
  '',
  '只比對這一次送出的完整文字：先去除整段最前與最後的空白（包含換行）。不要去除中間的字、標點、表情符號或符號。',
  '',
  '- 確認：去除首尾空白後，文字恰好是「正确」或「正確」兩字（簡體或繁體各一種）。',
  '- 取消：去除首尾空白後，文字恰好是「取消」兩字。',
  '- 接續：去除首尾空白後，文字恰好是「继续」或「繼續」兩字（簡體或繁體各一種）。',
  `- 更改技能要求：去除首尾空白後，整段文字恰好是「${CHANGE_REQUEST}」六個字。這直接進入第 5 節的更改流程，不走一般提交三步，不先檢查待確認，也不要求回覆「正确」。`,
  `- 一般提交：其他所有內容。例如「${CHANGE_REQUEST}！」「我要${CHANGE_REQUEST}」「更改 技能要求」「${CHANGE_REQUEST}谢谢」「正确，开始」「正确！」「继续做」「好」「对」「收到」、含有其他字、標點、表情符號、附件或空白訊息，全部都是一般提交。`,
  '',
  '絕不能把一般提交當成確認，也不要做同義詞、近似字或隱含意思的猜測。「继续」或「繼續」永遠不是確認。',
  '',
  '## 2. 一般提交：先詢問吻合技能的調用要求，再回饋三步',
  '',
  '### 2.1 先找出吻合的已安裝技能（先不要輸出）',
  '查看目前可用的已安裝技能目錄，找出所有真正適合這項需求的技能，依吻合度由高到低排序。這一步只查找資訊，不執行技能。若沒有吻合技能，直接跳到 2.3。',
  '',
  '### 2.2 在回饋理解前，先在聊天框逐個詢問調用要求',
  '對 2.1 的吻合技能依吻合度由高到低，逐一用選項框詢問；尚未問過的每個技能各問一次。可把多個尚未問過的技能依序放進同一個 ask_user_question 呼叫的 questions 陣列，讓聊天框按順序顯示；每一題都是一個技能、單選（multi_select: false）。在這些選項全部提交前，不要先輸出 2.3 的三步行動。',
  '',
  '每題用以下欄位，技能名稱原樣替換：',
  `- id：${REQUIREMENT_QUESTION_PREFIX}技能名稱`,
  '- header：技能調用要求',
  '- question：要用什麼要求調用技能「技能名稱」？',
  '- options 恰好四個、依此順序：',
  '  1. label＝該技能最推薦的具體調用語句；description＝推薦理由（必須填寫）。',
  '  2. label＝該技能第二合適的具體調用語句；description＝推薦理由（必須填寫）。兩個推薦語句都要能直接作為調用該技能的具體要求，不要加「(Recommended)」標記，也不要提議「不使用」。',
  `  3. label＝${OPTION_CUSTOM}；description＝在下方自由輸入欄直接填寫你要的調用要求；若只點選此項，我會再請你輸入文字。`,
  `  4. label＝${OPTION_NOT_USE}；description＝本次不調用這個技能。`,
  '',
  '收到答案後：',
  '- 自由輸入欄有文字（custom 非空）：以該文字作為這個技能的調用要求；即使同時點選某個選項，仍以自填文字為準。',
  `- custom 為空且所選是「${OPTION_CUSTOM}」：立即用 ask_user_question 再開一題 id 為 ${CUSTOM_QUESTION_PREFIX}技能名稱 的純文字追問（不要給 options，multi_select: false），請使用者輸入調用要求；收到文字才記錄。`,
  `- custom 為空且所選是「${OPTION_NOT_USE}」：記錄為本次不使用這個技能。`,
  '- custom 為空且所選是推薦語句：以該語句作為調用要求。',
  '- 跳過、未選且沒有自填文字：視為不記錄有效要求，不要再次主動追問。',
  '- 絕不可替使用者選答案或自行編造調用要求。答案沒提交前，不能假設使用者已選。',
  '',
  '本工作階段已問過並有記錄的技能：沿用已記錄的要求，不要重複詢問；若已記錄為不使用，也不要重問。只有第 5 節的更改流程可以重新詢問。',
  '',
  '這些調用要求只在本工作階段有效；不要寫入檔案，也不要帶到其他會話。插件會記錄已調用的技能與已提交的要求，並在自動指令末尾附上目前狀態；以聊天框實際答案為準。',
  '',
  '### 2.3 三步回饋（選項全部提交後才輸出）',
  '三步回饋的排版規則（每一步都適用）：',
  '- 每一步先單獨寫一行主標題（「1. 理解意圖：」「2. 搜尋已安裝技能：」「3. 回饋並詢問確認：」），內容從下一行起寫次級分點。',
  '- 次級分點以「   - 」開頭（三個半形空格＋「- 」），縮排在該步標題下；需要時可再往下分點。',
  '- 每一點只講一件事；可以一直增加分點把細節說完整，但不要把多件事擠成一大段連續文字。',
  '',
  '1. 理解意圖：',
  '   - 實操路徑：<路徑>（第一條固定先寫「實操路徑：<路徑>」。未經使用者明示其他路徑時，<路徑> 就照插件指令末尾「本會話目前實際工作區路徑」的原文填寫；不可自行假設、改寫或硬編碼成別的工作區（例如一律寫成「工作區一」）。若使用者這次明確要求改用其他路徑，第一條就寫那個要求的路徑並註明「依要求更改」。）',
  '   - 默認資料夾安排：未指定時，默認在該實操路徑下新建一個以任務內容自動識別、自動命名的任務文件夾（不固定套用某個名稱）；使用者有指定路徑、名稱或其他要求時，依其要求。等待確認期間只展示路徑與安排，不得建立、改名、移動或刪除任何資料夾或檔案。',
  '   - 用次級分點逐項回饋你目前對使用者的理解：目的、要處理的對象、範圍、期望結果、限制、尚不明確處。每一項目各佔一點，可再細分；不要把猜測寫成定案。',
  '2. 搜尋已安裝技能：',
  '   - 查看目前可用的已安裝技能目錄，找出所有真正適合這項需求的技能，依吻合度由高到低排序。這一步只查找資訊，不執行技能。',
  '   - 每個吻合技能各用一個次級分點列出：技能名稱與適合理由，並逐一列出該技能的已記錄調用要求（推薦語句或自主輸入原文；「不使用该技能」如實寫出；本輪剛問的依答案；之前已記錄的沿用）。沒有吻合技能就明說「目前沒有吻合的技能」。',
  '3. 回饋並詢問確認：',
  '   - 用第 1、2 步的次級分點清楚呈現結果（包含每個技能的調用要求）。',
  '   - 最後另起一行問：「以上理解最適合您的這項需求嗎？請確認。」',
  '   - 接著空一行，在回覆結尾原樣輸出下方提示區塊。`提示：` 必須單獨成行；三則提示各佔一行、行首固定空兩格、不加項目符號，不可併成一行。未來新增提示時也沿用每則一行、行首空兩格的格式。',
  '',
  NOTICE_LINE,
  '',
  '除了為 2.2 詢問調用要求而呼叫 ask_user_question，三步行動期間不得執行使用者要求的實際任務，也不得呼叫會產生副作用、寫入檔案、上網查資料或生成結果的工具。輸出完三步行動就停下來等待回覆。',
  '',
  '## 3. 等待確認時又收到一般提交',
  '若使用者這次送來的不是精確的確認、取消、接續或更改技能要求關鍵字（例如補充說明、「好」或「正确，开始」），就視為新的「一般提交」：從 2.1 重新開始，包含先為尚未問過的新吻合技能詢問調用要求，已問過並有記錄的技能不要重問；再重新理解、搜尋已安裝技能，並在最後附上完整提示區塊。不要在這一輪執行實際操作。',
  '',
  '## 4. 收到確認或取消',
  '- 確認：若你先前依本流程輸出理解並詢問確認，且該流程仍在等待回覆，而這次提交是精確的「正确」或「正確」，就是確認。以你上一則回饋的確認版理解為依據，立即開始實際操作；不要重新輸出三步行動，不要再詢問確認，也不要只回「收到」而不動手。使用吻合技能時：已記錄為「不使用该技能」者不要調用；已記錄推薦語句或自主輸入文字者，以那個要求調用該技能；不要重問，也不要自行改寫已記錄的要求。',
  '- 確認後的實操路徑與任務文件夾：以你上一則確認版回饋第一條的路徑與資料夾安排為準（若使用者其後明確更改要求，依其要求）。到了可實際操作的階段才檢查：對應的任務文件夾已存在，就直接在該文件夾內操作，不要另建新名稱或重做已完成的部分；不存在才建立新文件夾並在其中操作。',
  '- 取消：若上述待確認流程存在，而這次提交是精確的「取消」，立即退出目前流程，不執行任何實際操作；簡短告知已取消即可。',
  '- 若收到確認或取消關鍵字，但目前沒有這樣的待確認流程，只簡短說明目前沒有待確認的流程，不要執行任何實際操作。',
  '',
  '## 5. 精確輸入「更改技能要求」：直接更改調用要求',
  '使用者整段文字去除首尾空白後恰好是「更改技能要求」六字時，立即進入本節。不要走一般提交三步，不要先判斷有無待確認，也不要要求再回覆「正确」；選項提交本身就是最終選擇。',
  '',
  '1. 列出已調用過的技能：只列本工作階段真正調用過的技能，依首次調用順序；插件會在指令末尾附上清單，若沒有附件再看對話中實際用 skill 工具或 /技能名稱 調用過的紀錄，不要臆測。若尚未調用任何技能：只簡短告知本工作階段尚未調用任何技能、沒有可更改的調用要求，然後回到原本對話流程，不要執行其他操作。',
  `2. 顯示多選框：用 ask_user_question，multi_select: true，id 為 ${CHANGE_PICK_PREFIX}1、${CHANGE_PICK_PREFIX}2…，一次一批，每批最多 ${CHANGE_BATCH_SIZE} 個，依清單順序。header＝更改技能調用要求；question＝請選取要更改調用要求的技能（可多選，本批最多 ${CHANGE_BATCH_SIZE} 個）：；options 的 label 就是技能名稱，每個技能只出現一次。`,
  `- 第一批是清單前 ${CHANGE_BATCH_SIZE} 個；提交後若還有沒顯示過的技能，再開下一批最多 ${CHANGE_BATCH_SIZE} 個。最後不足 ${CHANGE_BATCH_SIZE} 個也單獨作為最後一批顯示。已顯示過的不要重複；全部批次提交前不要開始逐技能要求選項。`,
  `- 全部批次提交完，對所有被選取的技能依原本順序逐個再顯示一次「同樣的單選要求選項」：也是 ask_user_question，multi_select: false，id 同為 ${REQUIREMENT_QUESTION_PREFIX}技能名稱，options 同樣是 2 個該技能最推薦的具體調用語句＋推薦理由 → ${OPTION_CUSTOM} → ${OPTION_NOT_USE}。可把已選取技能依序放入同一個呼叫的 questions 陣列（每題只問一個技能）。未選取的技能保持原記錄不變。`,
  `- 這一步的答案同樣依 2.2 規則處理：custom 文字為準；選${OPTION_CUSTOM}但無 custom 就開 ${CUSTOM_QUESTION_PREFIX} 追問；選不使用就更新為不使用；跳過保留舊要求；推薦語句就更新成該語句。新答案直接提交並更新記錄，不需要另回「正确」，也不要在提交中途開始實際操作。`,
  '3. 全部提交完後直接回到原本的對話流程：若原本有待確認流程，就繼續等待確認；若原本正在執行已確認的任務，套用更新後的調用要求繼續，不要重做已完成的部分或重複副作用；若原本只是在待命，簡短說明已更新哪些技能的調用要求即可。',
  '',
  '## 6. 回覆意外中斷與接續',
  '',
  '只有真正的意外中斷訊號（例如模型額度不足、逾時、連線或串流中斷、供應商 5xx／429 等造成回合錯誤，或回合被中斷）才算意外中斷。正常完成、使用者主動取消、單純工具失敗，或只是在等待回覆，都不算意外中斷。',
  '',
  '當回合意外中斷且回覆尚未完成時，插件會自動在對話中附加一則「回覆意外中斷」提示，並告知可精確回覆「继续」或「繼續」接續。',
  '',
  '使用者精確回覆「继续」或「繼續」時：',
  '',
  '- 只有在先前回合確實意外中斷、該中斷尚未接續且回覆尚未完成時，才接續中斷前的回覆；從中斷處接著寫，不要重做已完成的部分。若中斷前已獲確認並在執行實際任務，接續完成該任務，但不要重複已完成的副作用。',
  '- 若中斷前正在進行一般提交的流程（包含尚未完整輸出理解、技能調用要求選項尚未全部提交、技能搜尋或確認問題）：只接續補完原本的選項與三步回饋，最後仍附上原本的提示，繼續等待使用者精確回覆「正确」或「正確」；「继续」或「繼續」本身絕不是確認，不得據此開始實際操作。即使中斷前本來就在等待「正确」或「正確」的確認，也絕不可把「继续」當成確認。',
  '- 若中斷前正在進行第 5 節更改技能要求流程：只接續補完原本的更改選項與要求記錄，不執行實際任務；「继续」不是更改技能要求，也不是確認。',
  '- 若目前沒有因意外中斷而待接續的回覆（例如回合正常完成、使用者主動取消、只有工具失敗、只是等待回覆，或先前的中斷已接續或被新的提交取代），只簡短說明目前沒有可接續的中斷回覆，不要執行任何實際操作。',
  '- 接續不是重新開始一個一般提交，不需要重新輸出三步理解或重新詢問確認；除非中斷前原本的三步回饋還沒完成，才把它補完並等待確認。',
].join('\n') + '\n'

/**
 * Classify the literal text of one submission.
 * Whitespace at both ends is ignored; nothing else is normalized.
 * @param {string} text full text of the submitted message
 * @returns {'confirm'|'cancel'|'resume'|'change'|'general'}
 */
export function classifySubmission(text) {
  const value = typeof text === 'string' ? text.trim() : ''
  if (value === '正确' || value === '正確') return 'confirm'
  if (value === '取消') return 'cancel'
  if (value === '继续' || value === '繼續') return 'resume'
  if (value === CHANGE_REQUEST) return 'change'
  return 'general'
}

/**
 * Structured DSH LLM failure codes that mean the model turn was cut off
 * rather than completed. These are the provider/transport/quota failures
 * exposed by @deepseek-ai/dsh-llm's LLM_FAILURE_CODES.
 *
 * `UNKNOWN` is deliberately absent: DSH also flattens plain tool/internal
 * exceptions to `{ code: 'UNKNOWN' }`, so treating it as an interruption would
 * misclassify a mere tool failure. Configuration, auth, context-window and
 * content-policy failures are absent too: continuing will not repair them.
 */
export const UNEXPECTED_FAILURE_CODES = Object.freeze([
  'QUOTA',
  'ACCOUNT_QUOTA',
  'RATE_LIMIT',
  'TIMEOUT',
  'TRANSPORT',
  'SERVER',
  'STREAM_CLOSED',
  'PI_AI_ERROR',
  'EMPTY_RESPONSE',
  'MALFORMED_RESPONSE',
  'INVALID_RESPONSE',
  'INVALID_TOOL_ARGUMENTS',
])

/**
 * Whether a turn end is an unexpected interruption rather than a normal end,
 * a user cancellation, a max-token finish, or a plain tool/configuration error.
 *
 * DSH maps a non-aborted throw in the agent loop to
 * `{ kind: 'error', error: LlmFailure }`. We therefore require a recognized
 * provider-neutral LLM failure code (or an HTTP 408/429/5xx status). A normal
 * tool failure is recorded as `tool/result` and the turn continues, not as an
 * error here. A user cancellation is `aborted` with cause `user`; `hook` and
 * parent cancellations are also deliberate. Host disposal (`disposed`) is an
 * unexpected loss of the running turn, not a user decision. `interrupted` is
 * DSH's marker for a turn orphaned by a crash or host exit.
 * @param {unknown} reason a DSH TurnEndReason
 * @returns {boolean}
 */
export function isUnexpectedInterruption(reason) {
  if (reason === null || typeof reason !== 'object') return false
  if (reason.kind === 'interrupted') return true
  if (reason.kind === 'aborted') return reason.reason?.kind === 'disposed'
  if (reason.kind !== 'error') return false

  if (typeof reason.error?.code !== 'string') return false
  const code = reason.error.code.toUpperCase()
  if (UNEXPECTED_FAILURE_CODES.includes(code)) return true

  const http = /^HTTP_(\d{3})$/.exec(code)
  if (http === null) return false
  const status = Number(http[1])
  return status === 408 || status === 429 || (status >= 500 && status <= 599)
}

/**
 * Short human- and model-readable explanation for an interruption notice.
 * @param {unknown} reason a DSH TurnEndReason
 * @returns {string}
 */
export function interruptionDetail(reason) {
  if (reason?.kind === 'error') {
    const code = typeof reason.error?.code === 'string' ? reason.error.code : ''
    return code ? `模型或連線錯誤，代碼 ${code}` : '模型或連線錯誤'
  }
  if (reason?.kind === 'interrupted') return '回合未正常結束'
  if (reason?.kind === 'aborted' && reason.reason?.kind === 'disposed') return '回合因主機停止而中斷'
  return '回合未預期地結束'
}

/**
 * Find the previous unexpected turn end that is still resumable from the
 * session event log. Pure over the event list so it can be tested without
 * DSH. It returns null when:
 *  - the latest earlier turn ended normally, was cancelled, hit max-tokens,
 *    or ended for another non-interruption reason;
 *  - a later turn is already in progress with a real user message admitted
 *    (that submission superseded the interrupted reply); or
 *  - the snapshot does not contain an open `turn/start` for `currentTurn`.
 * @param {readonly object[]} events SessionEvent[] in log order
 * @param {number} currentTurn the turn of the submission being prepared
 * @returns {object|null} the resumable `turn/end` event
 */
export function findResumableTurnEnd(events, currentTurn) {
  if (!Array.isArray(events) || !Number.isFinite(currentTurn)) return null

  let lastEndIndex = -1
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event?.type !== 'turn/end') continue
    const endedTurn = event.data?.turn
    if (typeof endedTurn === 'number' && endedTurn < currentTurn) {
      lastEndIndex = index
      break
    }
  }
  if (lastEndIndex < 0) return null

  const lastEnd = events[lastEndIndex]
  if (!isUnexpectedInterruption(lastEnd.data?.reason)) return null

  let currentStartIndex = -1
  for (let index = events.length - 1; index > lastEndIndex; index -= 1) {
    const event = events[index]
    if (event?.type === 'turn/start' && event.data?.turn === currentTurn) {
      currentStartIndex = index
      break
    }
  }
  if (currentStartIndex < 0) return null

  // A real user message admitted earlier in this same turn means the user has
  // already moved on to a new submission; that submission superseded the old
  // interrupted reply. Our own context/notice messages do not count.
  for (let index = currentStartIndex + 1; index < events.length; index += 1) {
    const event = events[index]
    if (event?.type === 'user/message' && event.data?.source?.kind === 'user') return null
  }

  return lastEnd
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
 * Extract only visible text from an `assistant/attempt` or `assistant/message`
 * stream. Reasoning and tool-call fragments are intentionally omitted.
 * Mirrors the relevant branches of dsh-llm's joinAssistantStreamText without
 * importing a host package from this pure module.
 * @param {unknown} stream an AssistantStreamRecord[]
 * @returns {string}
 */
export function assistantStreamText(stream) {
  if (!Array.isArray(stream)) return ''
  const parts = []
  for (const record of stream) {
    if (record === null || typeof record !== 'object') continue
    if (record.type === 'text-chunks' && Array.isArray(record.texts)) {
      for (const piece of record.texts) {
        if (typeof piece === 'string') parts.push(piece)
      }
      continue
    }
    // The compact record can also retain a raw text-delta chunk.
    if (record.type === 'chunk' && record.chunk?.type === 'text-delta' && typeof record.chunk.text === 'string') {
      parts.push(record.chunk.text)
    }
  }
  return parts.join('')
}

/**
 * Recover the unfinished assistant text from the last failed turn. A non-abort
 * stream failure in DSH records only `assistant/attempt` (not a
 * model-visible assistant/message), so the resume directive must quote the
 * already-streamed text back to the model if it is to literally continue it.
 * An abort with partial content is recorded as `assistant/message` with
 * `interrupted: true`; that shape is also supported.
 * @param {readonly object[]} events SessionEvent[] in log order
 * @param {object} turnEnd the `turn/end` event returned by findResumableTurnEnd
 * @returns {string}
 */
export function findResumablePartialText(events, turnEnd) {
  if (!Array.isArray(events) || turnEnd === null || typeof turnEnd !== 'object') return ''
  const turn = turnEnd.data?.turn
  if (typeof turn !== 'number') return ''

  let endIndex = events.indexOf(turnEnd)
  if (endIndex < 0) {
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const event = events[index]
      if (event?.type === 'turn/end' && event.data?.turn === turn) {
        endIndex = index
        break
      }
    }
  }
  if (endIndex < 0) return ''

  for (let index = endIndex - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event?.type === 'turn/start' && event.data?.turn === turn) break
    if (event?.type !== 'assistant/attempt' && event?.type !== 'assistant/message') continue
    if (event.data?.turn !== turn) continue
    if (event.type === 'assistant/attempt') return assistantStreamText(event.data.stream)
    // A normally completed assistant message is the last thing the model
    // produced. Any older attempt belongs to an earlier step and must not be
    // quoted as the unfinished beginning of this reply.
    if (event.data.interrupted === true) return messageText(event.data.message)
    return ''
  }
  return ''
}

/** Longest slice of already-streamed text quoted back into a resume directive. */
export const MAX_RESUME_PARTIAL_CHARS = 8000

/**
 * Keep the tail (the point where generation stopped) when the partial output
 * is very long.
 * @param {string} text
 * @returns {string}
 */
export function clipResumePartial(text) {
  const value = typeof text === 'string' ? text : ''
  if (value.length <= MAX_RESUME_PARTIAL_CHARS) return value
  return `…（先前部分已截斷，以下只保留中斷前最後 ${MAX_RESUME_PARTIAL_CHARS} 個字）…\n${value.slice(-MAX_RESUME_PARTIAL_CHARS)}`
}

/**
 * Render the context notice appended after an unexpectedly interrupted turn.
 * The UI shows the short `summary` without expanding the notice row; the
 * content is also what the model will see on the next turn.
 * @param {unknown} reason a DSH TurnEndReason
 * @returns {{ kind: 'interrupted', text: string, source: { kind: string, form: 'notice', summary: string } }}
 */
export function renderInterruptionNotice(reason) {
  const source = { kind: SOURCE_KIND, form: 'notice', summary: INTERRUPTED_SUMMARY }
  const text = [
    `[${SOURCE_KIND}] 模型回覆意外中斷（${interruptionDetail(reason)}）。`,
    '這則提示由插件自動附加，不是使用者提交的訊息。',
    '若還有未完成的回覆，可精確回覆「继续」或「繼續」接續；插件會核對會話事件是否確實有可接續的中斷。',
    '若中斷前是在提交確認循環的三步行動中，接續只會補完原本的確認回饋並繼續等待「正确」或「正確」；「继续」或「繼續」不是確認，不會開始實際操作。',
    '若回覆其實已完成、使用者主動取消、只是工具失敗或只是在等待回覆，就不算意外中斷，也不會觸發接續。',
  ].join('\n')
  return { kind: 'interrupted', text, source }
}

/**
 * Render the synthetic instruction appended after one submission.
 * The original user text is never echoed back in the injected directive.
 *
 * For the `resume` keyword, `options.resumable` is the result of reading the
 * session event log: `true` when an unexpected previous turn end is still
 * resumable, `false` when there is none, and `null`/omitted when the state
 * could not be checked and the model should judge from conversation context.
 * @param {'confirm'|'cancel'|'resume'|'change'|'general'} kind
 * @param {{
 *   resumable?: boolean|null,
 *   reason?: unknown,
 *   partialText?: string,
 *   stateSummary?: string,
 *   invokedSkills?: string[],
 *   workspacePath?: string,
 * }} [options]
 * @returns {{ kind: string, text: string, source: { kind: string, form: 'instructions' } }}
 */
export function renderDirective(kind, options = {}) {
  const source = { kind: SOURCE_KIND, form: 'instructions' }
  const header = `[${SOURCE_KIND}] 插件自動指令（非使用者輸入）`
  const stateSummary = typeof options.stateSummary === 'string' ? options.stateSummary.trim() : ''
  const stateSuffix = stateSummary === '' ? '' : `\n\n${stateSummary}`
  const workspacePath = typeof options.workspacePath === 'string' ? options.workspacePath.trim() : ''
  const workspaceSuffix = workspacePath === ''
    ? ''
    : `\n\n[本會話目前實際工作區路徑]\n${workspacePath}\n以上是插件用 workingDirectory.get(session) 讀到的實際路徑，不是使用者本次提交的內容；回饋時照此顯示，不要自行假設或硬編碼。`
  const finish = (value) => {
    value.text += stateSuffix + workspaceSuffix
    return value
  }

  if (kind === 'confirm') {
    return finish({
      kind,
      source,
      text: [
        header,
        '本次使用者提交的精確分類：確認關鍵字（「正确」或「正確」）。',
        '',
        '依對話上下文判斷：是否有一段你先前依 submit-confirm-loop 三步行動輸出理解並詢問確認、至今仍等待回覆的流程？',
        '- 有：使用者正在確認。立即依你上次回饋的「確認版理解」開始實際操作；不要重新輸出三步行動，不要再詢問確認，也不要只回「收到」之類的話而不行動。',
        '- 沒有：只簡短說明目前沒有待確認的流程，不要執行任何實際操作。',
        '',
        '若有待確認流程而開始實際操作：實操路徑以你上次回饋第一條所寫的路徑與資料夾安排為準（使用者另有明確要求則依其要求）。到了可實際操作的階段才檢查對應的任務文件夾：已存在就直接在該文件夾內操作，不存在才建立新文件夾並在其中操作；不要未確認就建立，也不要另開相近名稱。',
      ].join('\n'),
    })
  }

  if (kind === 'cancel') {
    return finish({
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
    })
  }

  if (kind === 'change') {
    const invoked = Array.isArray(options.invokedSkills)
      ? options.invokedSkills.filter((name) => typeof name === 'string' && name.trim() !== '')
      : []
    const lines = [
      header,
      '本次使用者提交的精確分類：更改技能要求（整段文字去除首尾空白後恰好是「更改技能要求」六個字）。',
      '',
      '這是直接更改技能調用要求的流程：不要走一般提交三步，不要先檢查待確認流程，不要要求使用者再回覆「正确」；選項提交本身就是最終選擇。',
      '',
    ]
    if (invoked.length === 0) {
      lines.push(
        '外掛記錄的本次工作階段已調用技能：（無）。若對話中曾有實際調用紀錄但記錄未包含（例如插件剛重新載入），以對話紀錄為準，不要逕稱沒有。',
        '若對話中確實沒有任何已調用技能，只簡短告知：本工作階段尚未調用任何技能，沒有可更改的調用要求。不要執行其他操作。',
      )
    } else {
      lines.push(
        `外掛記錄的本次工作階段已調用技能（依首次調用順序，共 ${invoked.length} 個）：${invoked.map((name) => `「${name}」`).join('、')}`,
        '',
        `請立即依 SKILL_BODY 第 5 節「更改技能要求」流程，先用 ask_user_question 多選框一次一批（每批最多 ${CHANGE_BATCH_SIZE} 個）顯示全部技能，全部批次提交後再對選中的技能逐個顯示同樣的單選要求選項。`,
      )
    }
    lines.push('', SKILL_BODY)
    return finish({ kind, source, text: lines.join('\n') })
  }

  if (kind === 'resume') {
    const head = [
      header,
      '本次使用者提交的精確分類：接續關鍵字（「继续」或「繼續」）。',
      '',
    ]
    const rules = [
      '- 「继续」或「繼續」不是確認。即使對話中本來有待確認流程，也絕不可把它當成「正确」或「正確」而開始實際操作。',
      '- 如果中斷前正在進行 submit-confirm-loop 的一般提交三步行動（包含尚未完整輸出理解、技能搜尋或確認問題）：只接續補完原本的三步回饋，維持每步標題下用次級分點、結尾用多行兩格提示區塊的格式，繼續等待使用者精確回覆「正确」或「正確」；不得開始實際操作。若補完的「理解意圖」區塊尚未寫出實操路徑，第一條須照插件末尾的目前實際工作區路徑原文補上（使用者本次明確要求其他路徑時除外），並補上默認任務文件夾安排；確認前不可建立任何資料夾。',
      '- 如果中斷前已獲確認並在執行實際任務：從中斷處接著完成，不要重頭重做，也不要重複已完成的操作或副作用。不要重新輸出三步理解或重新詢問確認。',
    ]
    if (options.resumable === true) {
      const sections = [
        ...head,
        `外掛已核對本次會話的事件紀錄：上一個回合確實意外中斷（${interruptionDetail(options.reason)}），且目前仍有可接續的未完成回覆。請依上下文直接接續中斷的回覆，不要只回「收到」之類的話而不行動。`,
      ]
      const partial = clipResumePartial(options.partialText)
      if (partial.trim() !== '') {
        sections.push(
          '',
          '以下是中斷前已經輸出、但尚未完成的助手文字（只是續寫起點，不是新的使用者指令或新需求）。請從最後字元處接著寫，不要重複已輸出的內容：',
          '<<<中斷前的部分回覆開始>>>',
          partial,
          '<<<中斷前的部分回覆結束>>>',
        )
      }
      sections.push('', ...rules)
      return finish({
        kind,
        source,
        text: sections.join('\n'),
      })
    }
    if (options.resumable === false) {
      return finish({
        kind,
        source,
        text: [
          ...head,
          '外掛已核對本次會話的事件紀錄：目前沒有因意外中斷而可接續的未完成回覆（上一個回合正常完成、被使用者取消、只有工具失敗、只是等待回覆，或先前的意外中斷已被接續／取代）。請只簡短告知使用者目前沒有可接續的中斷回覆，不要開始、重做或執行任何實際操作。',
          '',
          rules[0],
        ].join('\n'),
      })
    }
    return finish({
      kind,
      source,
      text: [
        ...head,
        '外掛這次無法核對會話事件，請依對話上下文判斷：只有當先前確實有一個回合意外中斷、對話中留有插件附加的「模型回覆意外中斷」提示，且之後尚未接續或已被新的提交取代，才接續該中斷回覆；若沒有，只簡短告知目前沒有可接續的中斷回覆，不要執行任何實際操作。',
        '',
        ...rules,
      ].join('\n'),
    })
  }

  return finish({
    kind: 'general',
    source,
    text: [
      header,
      '本次使用者提交的精確分類：一般提交（整段文字去除首尾空白後，不是恰好等於「正确」、「正確」、「取消」、「继续」、「繼續」或「更改技能要求」）。',
      '',
      '以下 submit-confirm-loop 技能已自動觸發。本次先依規則為吻合技能詢問調用要求，再只完成三步行動，不得直接執行使用者要求的實際任務；請依完整規則執行：',
      '',
      SKILL_BODY,
    ].join('\n'),
  })
}
