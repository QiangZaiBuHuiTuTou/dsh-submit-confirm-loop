# 提交確認循環（dsh-submit-confirm-loop）

每次你在聊天框送出訊息，這個 DeepSeek Harness 外掛都會自動觸發內建的 `submit-confirm-loop` 技能。你不需要手動呼叫技能，也不需要輸入斜線指令。模型回覆若意外中斷，外掛還會附加中斷提示，並可用「继续」或「繼續」接續。

## 它做什麼

外掛在 `agent/pre-step` 接住每個新送出的真實使用者訊息，只做「整段文字去除首尾空白後的精確比對」：

| 這次提交 | 分類 | 後續 |
| --- | --- | --- |
| `正确` 或 `正確` | 確認 | 若上一個三步行動的確認問題仍待回覆，立即依「確認版理解」開始實際操作 |
| `取消` | 取消 | 退出目前的待確認流程，不執行實際操作 |
| `继续` 或 `繼續` | 接續 | 只在先前確實意外中斷且可接續時，接著完成中斷的回覆；永遠不是確認 |
| 其他**所有**內容 | 一般提交 | 只做下面三步行動，不執行實際任務 |

「正確，開始」「正確！」「继续做」「好」「对」「收到」「取消吧」、空白訊息、只有圖片的訊息、任何多一個字或標點的文字，全部都是一般提交，不是確認、取消或接續。判斷不靠語意猜測。

### 一般提交的三步行動

1. **理解意圖**：條列詳細回饋目前的了解（目的、對象、範圍、期望結果、限制、不明確處）。
2. **搜尋已安裝技能**：在目前已安裝技能中找出所有真正吻合者，依吻合程度排序，列出名稱與理由；沒有就明說。這一步只查找，不執行技能。
3. **回饋並詢問確認**：清楚分區列出第 1、2 步，問「以上理解最適合您的這項需求嗎？請確認。」最後一行固定是：

   > 提示：只有明確回覆「正确」或「正確」兩字才會開始實際操作，回覆「取消」兩字則退出當前確認流程。

等待確認期間，模型不能執行你要求的實際任務或產生副作用；收到任何非精確關鍵字的內容，會從第 1 步重新理解。收到確認後才開始操作，且不再重問確認；收到取消就退出，不繼續操作。若目前本來就沒有待確認流程，收到「正确」或「取消」只會得到「目前沒有待確認的流程」，不會觸發任何操作。

## 意外中斷與接續

外掛監聽已提交的 `session/event` 事件，只看真正的回合中斷訊號，不靠猜測回覆內容：

- `turn/end` 的 `reason.kind === 'error'` 時，只接受 DSH 結構化的 LLM 失敗代碼：`QUOTA`、`ACCOUNT_QUOTA`、`RATE_LIMIT`、`TIMEOUT`、`TRANSPORT`、`SERVER`、`STREAM_CLOSED`、`PI_AI_ERROR`、`EMPTY_RESPONSE`、`MALFORMED_RESPONSE`、`INVALID_RESPONSE`、`INVALID_TOOL_ARGUMENTS`，以及 `HTTP_408`、`HTTP_429`、`HTTP_5xx`。
- `reason.kind === 'interrupted'`（回合被中斷／未正常收尾）也算。
- `aborted` 只有主機停止造成的 `reason.kind === 'disposed'` 才算；使用者、父代理或 hook 的主動取消不算。
- 正常完成、`max-tokens`、使用者主動取消、單純的工具失敗（會留在 `tool/result`，回合通常會繼續）或只是等待回覆，都不算。`UNKNOWN` 也不採用，因為 DSH 會把工具或內部例外同樣壓成 `UNKNOWN`，無法確認是模型或連線中斷。

辨識到意外中斷時，外掛會在下一個 microtask 附加一則 context notice（`user/message`，`source.kind: 'submit-confirm-loop'`、`source.form: 'notice'`）。它不改動原本的錯誤畫面或原本的三步提示，只是在對話與模型上下文裡多顯示一行中斷摘要和可接續的說明。子代理（`session.header.origin === 'subagent'`）的回合不會收到這個提示。

你之後精確回覆「继续」或「繼續」時，外掛會讀取 `session.readEvents()` 核對：

- 上一個回合的 `turn/end` 是否確實是意外中斷，且尚未被新的使用者提交取代；
- 中斷前已經串流輸出的可見文字（來自失敗的 `assistant/attempt`，或 `interrupted: true` 的 `assistant/message`；只取文字片段，最多保留中斷前最後 8000 字），附在合成指令裡當作續寫起點，讓模型從斷點接下去。

接續規則：若中斷前正在做一般提交的三步行動，只補完原本的三步回饋，仍然等待「正确」或「正確」的確認，**「继续」或「繼續」永遠不是確認**；若中斷前已獲確認並在執行實際任務，就從中斷處接著完成，不重做已完成的部分或重複副作用。若核對不到可接續的中斷，只簡短告知目前沒有可接續的回覆，不執行操作。若事件讀取失敗，外掛會退回到對話上下文判斷，不會假報有或沒有。

## 安裝與卸載

已透過 plugin manager 的 `install_bundle` 安裝，不用執行指令。若要在其他 DSH profile 安裝，在該 profile 的 plugin manager 指向本目錄（含 `package.json` 的絕對路徑）安裝並啟用即可。修改後可在 plugin manager 重新啟用 bundle 讓 Host 重新載入（本機 `npm` 不在 PATH，改用 DSH 執行檔附帶的 Node）。

外掛只增加一個 Host 列（`id: submit-confirm-loop`）並註冊一個 runtime 技能；不會修改模型設定、工具權限或 provider。欲停用或移除，用 plugin manager 停用或卸載 `dsh-submit-confirm-loop`。

## 實作與界線

- 入口 `index.js`：`inject = ['skills']`；以 `ctx.skills.register()` 註冊 `submit-confirm-loop`（model 與 user 都可呼叫），並以 `ctx.on('session/event', …)` 觀察 `/turn/end`。
- `agent/pre-step` 只處理 `role: 'user'` 且 `source.kind: 'user'` 的新訊息；外掛自己的合成訊息為 `source.kind: 'submit-confirm-loop'`，不會再被外掛自己當成新提交。每次新提交會附加一則合成指令訊息（`content` 是純文字）。一般提交附加完整技能規則；確認、取消與接續附加對應的短指令。原始提交文字不會被重複貼進合成訊息。
- 分類與訊息渲染都在 `lib/content.js`（純函式）：`classifySubmission`、`isUnexpectedInterruption`、`findResumableTurnEnd`、`findResumablePartialText`、`renderInterruptionNotice`、`renderDirective`。
- 外掛不執行你的任務，不主動上網或寫檔案，也不需要憑證或額外權限；只在記憶體中以最近 512 個訊息 id 去重，並以最近 512 個 `turn/end` 去重，避免重試或重播事件時重複注入。中斷提示附加一次之後，即使沒有再送出訊息也留在會話紀錄裡。
- 待確認狀態**不在外掛中跨回合保存**：外掛只給精確文字分類與（只有「继续」才查的）中斷事件事實，模型依對話上下文判斷待確認流程。因此重載、重裝後不會留下卡死的流程狀態。
- 流程靠模型遵循注入的規則，並不能代替沙箱或權限控制，也不是防止提示注入的硬安全邊界。模型的實際工具權限由 DSH 設定決定。
- 本外掛針對 DeepSeek Harness `0.3.0-rc.3` 的 Host API 實作（`ctx.skills.register`、`agent/pre-step`、`session/event`、`Session.readEvents`）。

## 檔案

| 路徑 | 用途 |
| --- | --- |
| `index.js` | Host 外掛入口、skill 註冊、pre-step 攔截、中斷事件監聽與去重 |
| `lib/content.js` | 純文字規則、精確分類、中斷判定、部分回覆擷取與訊息渲染 |
| `skill/SKILL.md` | 同名技能的完整說明（與 `lib/content.js` 的規則同步，測試會檢查） |
| `cordis.patch.yml` | Bundle 的 Host row |
| `locale/en.json`, `locale/zh.json` | 外掛市場顯示用名稱與描述 |
| `icon.svg` | 原創「對話氣泡＋確認勾勾」圖示 |
| `test/*.test.js` | 不需 DSH 的 Node 單元測試 |

## 測試

在此目錄以 DSH 附帶的 Node 執行 `node test/content.test.js && node test/interruption.test.js && node test/plugin.test.js`（PowerShell 用分號）。測試涵蓋：確認／取消／接續的精確關鍵字（含簡繁體、首尾空白）、相近但非精確的句子、圖片或空白提交、合成訊息形狀、一般／確認／取消／接續指令、去重、只處理真實使用者訊息、多則新提交各自分類、中斷原因判定、回合紀錄判定、部分回覆擷取、中斷提示附加與 `session/event` 重入安全。

## 授權

MIT
