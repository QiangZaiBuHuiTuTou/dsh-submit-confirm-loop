/**
 * dsh-submit-confirm-loop — Host plugin.
 *
 * Registers the `submit-confirm-loop` runtime skill and listens on
 * `agent/pre-step`. Whenever the DSH agent loop hands over a batch of newly
 * admitted real user messages, the plugin appends one frozen, synthetic
 * instruction message per submission. The synthetic message carries the
 * exact-text classification (confirm / cancel / resume / general) plus the
 * complete skill rules for a general submission.
 *
 * It also watches the committed session log for an unexpectedly interrupted
 * turn and appends a context notice explaining that "继续"/"繼續" can resume
 * it. For a resume keyword the next pre-step reads the log to verify that the
 * interruption is real and still resumable, and quotes any text that had
 * already streamed before the failure.
 *
 * The plugin does not execute any user task itself, does not touch the
 * network or filesystem. For the current work session only, it keeps an
 * in-memory record of skills that were actually invoked and the invocation
 * requirement the user selected through the built-in question cards. That
 * record is never persisted or shared across sessions. Whether a confirmation
 * question is open is still read by the model from the conversation.
 */
import { randomUUID } from 'node:crypto'
import {
  SOURCE_KIND,
  SKILL_NAME,
  SKILL_DESCRIPTION,
  SKILL_WHEN,
  SKILL_BODY,
  classifySubmission,
  findResumablePartialText,
  findResumableTurnEnd,
  isUnexpectedInterruption,
  messageText,
  renderDirective,
  renderInterruptionNotice,
} from './lib/content.js'
import { createSessionState, describeSessionState, ingestSessionEvent } from './lib/invocation.js'

export const name = SKILL_NAME
export const inject = ['skills', 'workingDirectory']

/** Remember recently processed message ids so a retried pre-step never doubles an injection. */
const SEEN_LIMIT = 512

/** Remember recently notified turn ends so a replayed observer never doubles a notice. */
const NOTIFIED_LIMIT = 512

/** Cached dynamic-import probe for the Host's official message factory. */
let officialCreateUserMessage

/** Live per-session state. Bounded so abandoned sessions cannot grow forever. */
const STATE_LIMIT = 64
const sessionStates = new Map()

/**
 * Read the session's committed working directory without filesystem I/O.
 * `WorkingDirectoryService.get()` is the current workspace root (the original
 * project before any Host workspace-root move, or the moved directory after),
 * so it must not be replaced by a hard-coded workspace name. Fall back to the
 * original header only when a minimal test harness has no service.
 */
function workspacePathOf(ctx, session) {
  try {
    if (session && ctx.workingDirectory && typeof ctx.workingDirectory.get === 'function') {
      const current = ctx.workingDirectory.get(session)
      if (typeof current === 'string' && current.trim() !== '') return current.trim()
    }
  } catch (error) {
    try {
      ctx.logger?.warn?.(`[${SOURCE_KIND}] working-directory lookup skipped: ${String(error)}`)
    } catch {
      // Logging must never break the pre-step pipeline.
    }
  }
  const cwd = session?.header?.cwd
  return typeof cwd === 'string' ? cwd.trim() : ''
}

/**
 * @param {string} key
 * @returns {ReturnType<typeof createSessionState>}
 */
function getSessionState(key) {
  let state = sessionStates.get(key)
  if (state === undefined) {
    state = createSessionState()
    sessionStates.set(key, state)
    while (sessionStates.size > STATE_LIMIT) {
      const oldest = sessionStates.keys().next().value
      if (oldest === undefined || oldest === key) break
      sessionStates.delete(oldest)
    }
  }
  return state
}

/**
 * On the first pre-step after this plugin instance loaded, replay the existing
 * session log once so a hot-reload does not forget skills invoked earlier in
 * the same work session. Failure leaves the live state usable.
 * @param {ReturnType<typeof createSessionState>} state
 * @param {object} session
 * @returns {Promise<readonly object[]|null>} events read now, or null when no read was needed
 */
async function hydrateSessionState(state, session) {
  if (state.hydrated === true) return null
  if (!session || typeof session.readEvents !== 'function') {
    state.hydrated = true
    return null
  }
  try {
    const events = await session.readEvents()
    if (Array.isArray(events)) {
      for (const event of events) ingestSessionEvent(state, event)
      state.hydrated = true
      return events
    }
  } catch {
    // Keep hydrated=false so a later pre-step can retry; live events still
    // keep feeding the record in the meantime.
  }
  return null
}

/**
 * Ask the Host's @deepseek-ai/dsh-llm for the official factory when that
 * package is resolvable; otherwise use the local equivalent below.
 * @returns {Promise<Function|null>}
 */
async function loadCreateUserMessage() {
  if (officialCreateUserMessage === undefined) {
    try {
      const mod = await import('@deepseek-ai/dsh-llm')
      officialCreateUserMessage = typeof mod.createUserMessage === 'function' ? mod.createUserMessage : null
    } catch {
      officialCreateUserMessage = null
    }
  }
  return officialCreateUserMessage
}

/**
 * Fallback matching the shape of dsh-llm's createUserMessage: a frozen
 * user-role message with a fresh random id.
 * @param {string} text
 * @param {{kind: string, form: string}} source
 * @returns {object}
 */
function freezeInjectedMessage(text, source) {
  return Object.freeze({
    id: randomUUID(),
    role: 'user',
    content: Object.freeze([Object.freeze({ type: 'text', text })]),
    source: Object.freeze({ ...source }),
  })
}

/**
 * @param {string} text
 * @param {{kind: string, form: string}} source
 * @returns {Promise<object>}
 */
async function createInjectedMessage(text, source) {
  const factory = await loadCreateUserMessage()
  if (factory !== null) {
    try {
      return factory({ content: [{ type: 'text', text }], source })
    } catch {
      // A Host build that rejects a custom source still gets the plain,
      // exactly-shaped fallback message below.
    }
  }
  return freezeInjectedMessage(text, source)
}

/**
 * @param {Set<string>} seen
 * @param {string} key
 * @param {number} [limit]
 */
function remember(seen, key, limit = SEEN_LIMIT) {
  if (seen.has(key)) return
  seen.add(key)
  if (seen.size > limit) {
    const oldest = seen.values().next().value
    if (oldest !== undefined) seen.delete(oldest)
  }
}

/**
 * Read the append-only session log for a resume keyword. A read failure is
 * reported as `null` (unknown) so the model falls back to conversation
 * context instead of the plugin claiming there is nothing to resume.
 * @param {object} payload agent/pre-step payload
 * @param {readonly object[]|null} [preloadedEvents] events already read during this pre-step
 * @returns {Promise<{resumable: boolean, reason?: unknown, partialText?: string}|null>}
 */
async function probeResumption(payload, preloadedEvents = null) {
  try {
    const session = payload?.agent?.session
    if (!session || typeof session.readEvents !== 'function' || !Number.isFinite(payload?.turn)) return null
    const events = Array.isArray(preloadedEvents) ? preloadedEvents : await session.readEvents()
    if (!Array.isArray(events)) return null
    const turnEnd = findResumableTurnEnd(events, payload.turn)
    if (turnEnd === null) return { resumable: false }
    return {
      resumable: true,
      reason: turnEnd.data?.reason,
      partialText: findResumablePartialText(events, turnEnd),
    }
  } catch {
    return null
  }
}

/**
 * @param {object} session
 * @param {object} event a committed turn/end event
 * @returns {string}
 */
function noticeKey(session, event) {
  const sequence = Number.isFinite(event?.seq) ? event.seq : `${event?.data?.turn ?? 'turn'}:${event?.time ?? 'time'}`
  return `${String(session?.id ?? 'session')}:${sequence}`
}

/**
 * Install the submit-confirm-loop skill and its pre-step injector.
 * @param {object} ctx the Cordis plugin context for this bundle row
 */
export function apply(ctx) {
  ctx.skills.register({
    name: SKILL_NAME,
    description: SKILL_DESCRIPTION,
    whenToUse: SKILL_WHEN,
    source: 'runtime',
    content: SKILL_BODY,
    invocation: { modelInvocable: true, userInvocable: true },
  })

  const seen = new Set()
  const notified = new Set()

  // `session/event` is emitted synchronously from inside Session.append's
  // publication guard. Appending from this callback would throw a reentrancy
  // error, so wait for the current publication to finish before adding the
  // model-visible context notice (a `user/message` with a notice source).
  ctx.on('session/event', (session, event) => {
    try {
      if (session?.header?.origin === 'subagent') return
      if (typeof session?.id === 'string' && session.id !== '') {
        ingestSessionEvent(getSessionState(`session:${session.id}`), event)
      }
      if (event?.type !== 'turn/end') return
      const reason = event.data?.reason
      if (!isUnexpectedInterruption(reason)) return

      const key = noticeKey(session, event)
      if (notified.has(key)) return
      remember(notified, key, NOTIFIED_LIMIT)
      const notice = renderInterruptionNotice(reason)

      queueMicrotask(() => {
        void (async () => {
          try {
            if (typeof session?.append !== 'function') return
            const message = await createInjectedMessage(notice.text, notice.source)
            await session.append('user/message', message, { surfaceOp: 'append' })
          } catch (error) {
            try {
              ctx.logger?.warn?.(`[${SOURCE_KIND}] interruption notice not appended: ${String(error)}`)
            } catch {
              // Logging must never break the Host's event dispatch.
            }
          }
        })()
      })
    } catch (error) {
      try {
        ctx.logger?.warn?.(`[${SOURCE_KIND}] interruption handler skipped: ${String(error)}`)
      } catch {
        // Observers are contained by the Host, but stay defensive.
      }
    }
  })

  ctx.on('agent/pre-step', async (payload, next) => {
    const decision = await next()
    if (!decision || decision.kind !== 'enter' || !Array.isArray(decision.messages)) return decision

    try {
      if (payload?.signal?.aborted === true) return decision

      const submitter = String(payload?.agent?.id ?? payload?.agentId ?? 'unknown-agent')
      const turn = Number.isFinite(payload?.turn) ? payload.turn : 0
      const step = Number.isFinite(payload?.step) ? payload.step : 0
      const session = payload?.agent?.session
      const workspacePath = workspacePathOf(ctx, session)
      const stateKey =
        typeof session?.id === 'string' && session.id !== '' ? `session:${session.id}` : `agent:${submitter}`
      const state = getSessionState(stateKey)
      const freshlyReadEvents = await hydrateSessionState(state, session)
      const fresh = []

      for (let index = 0; index < decision.messages.length; index += 1) {
        const message = decision.messages[index]
        if (message === null || typeof message !== 'object') continue
        if (message.role !== 'user' || message.source?.kind !== 'user') continue
        const key =
          typeof message.id === 'string' && message.id.length > 0
            ? message.id
            : `${submitter}:${turn}:${step}:${index}`
        if (seen.has(key)) continue
        fresh.push({ key, message })
      }

      if (fresh.length === 0) return decision

      const injected = []
      for (const { message } of fresh) {
        const kind = classifySubmission(messageText(message))
        const probe = kind === 'resume' ? await probeResumption(payload, freshlyReadEvents) : undefined
        const rendered = renderDirective(kind, {
          ...(probe ?? {}),
          stateSummary: describeSessionState(state),
          invokedSkills: [...state.invoked],
          workspacePath,
        })
        injected.push(await createInjectedMessage(rendered.text, rendered.source))
      }

      for (const { key } of fresh) remember(seen, key)
      return { ...decision, messages: [...decision.messages, ...injected] }
    } catch (error) {
      try {
        ctx.logger?.warn?.(`[${SOURCE_KIND}] pre-step injection skipped: ${String(error)}`)
      } catch {
        // Logging must never break the Host's pre-step pipeline.
      }
      return decision
    }
  })
}
