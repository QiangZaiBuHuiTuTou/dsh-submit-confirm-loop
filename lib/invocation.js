/**
 * Pure in-memory bookkeeping for the submit-confirm-loop interaction flow.
 *
 * The model drives the built-in `ask_user_question` cards; this module only
 * watches the committed session events and remembers, for one work session:
 *   - which skills were actually invoked, and
 *   - which invocation requirement the user selected for a skill.
 *
 * Nothing here is persisted. The maps live only for this Host plugin instance
 * and are keyed by session id, so a requirement never leaks to another session.
 * The model still receives the normal tool result and is the primary reader of
 * the answers; the state summary injected into the next directive is a
 * convenience and a guard against asking the same question again.
 */

export const CHANGE_REQUEST = '更改技能要求'
export const REQUIREMENT_QUESTION_PREFIX = 'scl-req::'
export const CUSTOM_QUESTION_PREFIX = 'scl-custom::'
export const CHANGE_PICK_PREFIX = 'scl-pick::'
export const OPTION_CUSTOM = '自主输入'
export const OPTION_NOT_USE = '不使用该技能'
export const OPTION_NOT_USE_TRADITIONAL = '不使用該技能'
export const CHANGE_BATCH_SIZE = 4

/** @returns {{requirements: Map<string, object>, invoked: string[], pendingAskCalls: Set<string>, pendingSkillCalls: Map<string, string>, hydrated: boolean}} */
export function createSessionState() {
  return {
    requirements: new Map(),
    invoked: [],
    pendingAskCalls: new Set(),
    pendingSkillCalls: new Map(),
    hydrated: false,
  }
}

function parseJson(value) {
  if (typeof value !== 'string' || value.trim() === '') return null
  try {
    const parsed = JSON.parse(value)
    return parsed !== null && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

function messageContentText(message) {
  if (message === null || typeof message !== 'object' || !Array.isArray(message.content)) return ''
  const parts = []
  for (const block of message.content) {
    if (block?.type === 'text' && typeof block.text === 'string') parts.push(block.text)
  }
  return parts.join('\n')
}

function addInvoked(state, name) {
  const nickname = name.trim()
  if (nickname !== '' && !state.invoked.includes(nickname)) state.invoked.push(nickname)
}

function setRequirement(state, skill, record) {
  if (record === null) {
    state.requirements.delete(skill)
    return
  }
  state.requirements.set(skill, { skill, ...record })
}

function isNotUseChoice(value) {
  return value === OPTION_NOT_USE || value === OPTION_NOT_USE_TRADITIONAL
}

function applyRequirementAnswer(state, skill, answer, prefix) {
  const custom = typeof answer.custom === 'string' ? answer.custom.trim() : ''
  const selected = Array.isArray(answer.selected)
    ? answer.selected.filter((item) => typeof item === 'string')
    : []

  if (custom !== '') {
    setRequirement(state, skill, { requirement: custom, kind: 'custom' })
    return
  }

  // The custom-input follow-up is a text-only question. A blank answer is a
  // skip; there is no meaningful "writing it" value to save.
  if (prefix === CUSTOM_QUESTION_PREFIX) return

  if (selected.length === 0) {
    // Leaving the card untouched / Skip does not silently overwrite an earlier
    // choice in the change flow, but the first ask still records that no use was
    // selected so it is not asked again by a later general submission.
    if (!state.requirements.has(skill)) {
      setRequirement(state, skill, { requirement: null, kind: 'skip' })
    }
    return
  }

  const choice = selected[0]
  if (isNotUseChoice(choice)) {
    setRequirement(state, skill, { requirement: null, kind: 'not-use' })
    return
  }
  if (choice === OPTION_CUSTOM) {
    setRequirement(state, skill, { requirement: null, kind: 'auto-pending' })
    return
  }
  setRequirement(state, skill, { requirement: choice, kind: 'phrase' })
}

/**
 * Feed one committed session event into the in-memory state.
 * Safe for every session event; irrelevant events are ignored.
 * @param {ReturnType<typeof createSessionState>} state
 * @param {object} event a committed SessionEvent
 * @returns {ReturnType<typeof createSessionState>}
 */
export function ingestSessionEvent(state, event) {
  if (state === null || typeof state !== 'object' || event === null || typeof event !== 'object') return state
  const data = event.data
  if (data === null || typeof data !== 'object') return state

  if (event.type === 'user/message') {
    const source = data.source
    if (source?.kind === 'skill-invocation' && typeof source.name === 'string') {
      addInvoked(state, source.name)
    }
    return state
  }

  if (event.type === 'tool/call') {
    const callId = typeof data.callId === 'string' ? data.callId : ''
    if (callId === '') return state
    if (data.name === 'skill') {
      const args = parseJson(data.arguments)
      if (typeof args?.name === 'string' && args.name.trim() !== '') {
        state.pendingSkillCalls.set(callId, args.name.trim())
      }
      return state
    }
    if (data.name === 'ask_user_question') state.pendingAskCalls.add(callId)
    return state
  }

  if (event.type === 'tool/result') {
    const message = data.message
    const callId = typeof message?.toolCallId === 'string' ? message.toolCallId : ''
    if (callId === '') return state

    if (state.pendingSkillCalls.has(callId)) {
      const name = state.pendingSkillCalls.get(callId)
      state.pendingSkillCalls.delete(callId)
      if (message.isError !== true && typeof name === 'string') addInvoked(state, name)
      return state
    }

    if (state.pendingAskCalls.delete(callId)) {
      if (message.isError === true) return state
      const parsed = parseJson(messageContentText(message))
      if (parsed === null || !Array.isArray(parsed.answers)) return state
      for (const answer of parsed.answers) {
        const id = typeof answer?.id === 'string' ? answer.id : ''
        let prefix = ''
        if (id.startsWith(REQUIREMENT_QUESTION_PREFIX)) prefix = REQUIREMENT_QUESTION_PREFIX
        else if (id.startsWith(CUSTOM_QUESTION_PREFIX)) prefix = CUSTOM_QUESTION_PREFIX
        else continue
        const skill = id.slice(prefix.length).trim()
        if (skill === '') continue
        applyRequirementAnswer(state, skill, answer, prefix)
      }
    }
  }
  return state
}

function oneLine(text, limit = 1000) {
  const value = String(text).replace(/\s+/g, ' ').trim()
  return value.length > limit ? `${value.slice(0, limit)}…` : value
}

/**
 * Render the exact state block appended to directives. The block is factual
 * and names the user's own selected requirements; it never adds a requirement.
 * @param {ReturnType<typeof createSessionState>} state
 * @returns {string}
 */
export function describeSessionState(state) {
  const lines = ['[外掛記錄的本次工作階段狀態]']
  if (state.invoked.length === 0) {
    lines.push('已調用過的技能（依首次調用順序）：（無）')
  } else {
    lines.push(`已調用過的技能（依首次調用順序）：${state.invoked.map((name) => `「${name}」`).join('、')}`)
  }

  if (state.requirements.size === 0) {
    lines.push('已記錄的技能調用要求：（尚無）')
  } else {
    lines.push('已記錄的技能調用要求：')
    for (const record of state.requirements.values()) {
      if (record.kind === 'phrase') {
        lines.push(`- ${record.skill}：使用者選擇的推薦調用語句 →「${oneLine(record.requirement)}」`)
      } else if (record.kind === 'custom') {
        lines.push(`- ${record.skill}：使用者自主輸入的調用要求 →「${oneLine(record.requirement)}」`)
      } else if (record.kind === 'not-use') {
        lines.push(`- ${record.skill}：使用者選擇「不使用该技能」`)
      } else if (record.kind === 'auto-pending') {
        lines.push(`- ${record.skill}：已選「自主输入」，尚待自由輸入文字`)
      } else if (record.kind === 'skip') {
        lines.push(`- ${record.skill}：使用者略過，尚無有效調用要求`)
      }
    }
  }
  lines.push('以上只是外掛在本工作階段保存的事實，不是新的使用者指令，也不會跨會話保存。')
  return lines.join('\n')
}
