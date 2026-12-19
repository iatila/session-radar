// The mailbox format Claude Code (through the session-radar mod) and Codex
// (through cli.mjs) share. Pure functions only: the mod runs with no Node, the
// CLI with no mod host, and both import this file.

export const CLAUDE = 'claude'
export const CODEX = 'codex'
export const BRIDGE_DIR = 'session-radar/bridge'
export const MESSAGES_DIR = 'messages'
export const MESSAGE_SUFFIX = '.json'
export const TMP_SUFFIX = '.tmp'
export const TYPES = ['message', 'task', 'reply', 'review', 'done', 'error']
export const DEFAULT_TYPE = 'message'
export const STATUSES = ['sent', 'delivered', 'read']
export const MAX_BODY_CHARS = 16_000
export const NAME_PATTERN = /^[\p{L}\p{N}._-]{1,64}$/u

const GENERIC = new Set([CLAUDE, CODEX])
const FIELDS = ['id', 'from', 'to', 'project', 'sessionId', 'timestamp', 'type', 'body', 'status', 'replyTo']

/** @param {string} path */
export const normalizeProject = path => {
  const slashed = path.replace(/\\/g, '/').replace(/\/+$/, '')

  return /^[A-Za-z]:(\/|$)/.test(slashed) ? slashed.toLowerCase() : slashed
}

/** @param {string} a @param {string} b */
export const sameProject = (a, b) => a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`)

/** @param {number} ms @param {string} random */
export const newId = (ms, random) =>
  `${new Date(ms).toISOString().replace(/[-:.]/g, '').replace('T', '-').replace('Z', '')}-${random.slice(0, 8)}`

/** @param {string} id */
export const messageFile = id => `${id}${MESSAGE_SUFFIX}`

/** @param {string} id @param {string} random */
export const tmpFile = (id, random) => `${id}.${random.slice(0, 8)}${TMP_SUFFIX}`

/**
 * @param {{ from: string, to: string, project: string | null, sessionId?: string | null,
 *           type?: string, body: string, replyTo?: string | null }} input
 * @param {number} ms
 * @param {string} random
 */
export function createMessage(input, ms, random) {
  const body = input.body.trim()
  const type = input.type ?? DEFAULT_TYPE
  if (!NAME_PATTERN.test(input.from)) throw new Error(`invalid sender name: ${input.from}`)
  if (!NAME_PATTERN.test(input.to)) throw new Error(`invalid recipient name: ${input.to}`)
  if (!TYPES.includes(type)) throw new Error(`invalid type: ${type} (one of ${TYPES.join(', ')})`)
  if (body === '') throw new Error('empty message')
  if (body.length > MAX_BODY_CHARS) throw new Error(`message over ${MAX_BODY_CHARS} characters`)

  return {
    id: newId(ms, random),
    from: input.from,
    to: input.to,
    project: input.project === null ? null : normalizeProject(input.project),
    sessionId: input.sessionId ?? null,
    timestamp: new Date(ms).toISOString(),
    type,
    body,
    status: STATUSES[0],
    replyTo: input.replyTo ?? null,
  }
}

const isText = value => typeof value === 'string'
const isTextOrNull = value => value === null || typeof value === 'string'

/** @param {string} text */
export function parseMessage(text) {
  let value
  try {
    value = JSON.parse(text)
  } catch {
    return null
  }
  if (value === null || typeof value !== 'object') return null
  const isValid =
    isText(value.id) &&
    isText(value.from) &&
    isText(value.to) &&
    isTextOrNull(value.project) &&
    isTextOrNull(value.sessionId) &&
    isText(value.timestamp) &&
    !Number.isNaN(Date.parse(value.timestamp)) &&
    TYPES.includes(value.type) &&
    isText(value.body) &&
    STATUSES.includes(value.status) &&
    isTextOrNull(value.replyTo)
  if (!isValid) return null

  return Object.fromEntries(FIELDS.map(f => [f, value[f]]))
}

/** @param {object} message */
export const encodeMessage = message => `${JSON.stringify(message, null, 2)}\n`

/**
 * Whether a reader answering to one of `names` should see this message. A
 * message to "claude" or "codex" stays in its project folder; one sent to a
 * session's own name reaches it anywhere. A reader with no project sees all.
 *
 * @param {{ to: string, project: string | null }} message
 * @param {{ names: string[], project: string | null }} reader
 */
export const isFor = (message, reader) => {
  if (!reader.names.includes(message.to)) return false
  if (!GENERIC.has(message.to) || reader.project === null || message.project === null) return true

  return sameProject(message.project, normalizeProject(reader.project))
}

/** A status only moves forward: sent, then delivered, then read. */
export const advance = (message, status) =>
  STATUSES.indexOf(status) > STATUSES.indexOf(message.status) ? { ...message, status } : message
