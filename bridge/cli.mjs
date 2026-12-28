#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { basename, delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  AGENT_MESSAGE_RULE,
  ANTIGRAVITY,
  AGENTS_DIR,
  BRIDGE_DIR,
  BRIDGE_SETTINGS,
  CLAUDE,
  CODEX,
  ID_PATTERN,
  LIVE_AGENTS,
  MESSAGES_DIR,
  MESSAGE_SUFFIX,
  TMP_SUFFIX,
  TYPES,
  advance,
  chainDepth,
  createMessage,
  createPresence,
  detectAgent,
  historyDays,
  encodeMessage,
  isFor,
  messageFile,
  pushChainLimit,
  normalizeProject,
  parseMessage,
  parsePresence,
  pickPresence,
  presenceFile,
  replyCommand,
  sameProject,
  senderName,
  wakeArgv,
  wakeText,
} from './protocol.mjs'

const USAGE = `Session radar bridge: a local mailbox between Claude Code, Codex and Antigravity.

  node cli.mjs send <to> <message|-> [--type ${TYPES.join('|')}] [--reply-to <id>]
  node cli.mjs inbox [--all] [--peek]
  node cli.mjs status
  node cli.mjs push <id>
  node cli.mjs setup [--remove]

Options for every command:
  --as <names>      who you are, comma-separated; the first one signs what you
                    send (default: $SESSION_RADAR_AS, else the agent running
                    this command, "${CODEX}" or "${ANTIGRAVITY}")
                    Spaces and symbols in a name become "-", here and in <to>.
  --project <path>  project folder (default: the current folder)
  --json            print {data, meta, errors} as JSON, non-ASCII as \\u escapes

<to> is "${CLAUDE}" (Claude sessions in this project), "${CODEX}", "${ANTIGRAVITY}",
or a Claude session's own name. "-" as the message reads it from standard input.

A message to ${CODEX} or ${ANTIGRAVITY} is also pushed into the conversation of
that agent that last ran this CLI in the project, which wakes it.
SESSION_RADAR_LIVE=0 turns that off; "push <id>" tries it again.

"setup" writes the instructions that make Codex and Antigravity read their
messages into ~/.codex/AGENTS.md and ~/.gemini/GEMINI.md, and lets Codex's
sandbox write to the mailbox; "setup --remove" takes all of it out again.`

const RENAME_TRIES = 8
const RENAME_WAIT_MS = 25
const DAY_MS = 86_400_000
const EXIT_USAGE = 2
const EXIT_FAILED = 1
const FILE_MODE = 0o600
const CONFIG_MODE = 0o644
const FLAGS_WITH_VALUE = new Set(['--as', '--project', '--type', '--reply-to'])
const WAKE_TIMEOUT_MS = 30_000
const DETAIL_MAX_CHARS = 300
const LIVE_ENV = 'SESSION_RADAR_LIVE'
const LIVE_OFF = '0'
const EXE_ENV = { [CODEX]: 'SESSION_RADAR_CODEX', [ANTIGRAVITY]: 'SESSION_RADAR_AGY' }
const EDITOR_DIRS = ['.vscode', '.vscode-insiders', '.cursor', '.windsurf', '.antigravity']
const CODEX_EXTENSION = /^openai\.chatgpt-(\d+)\.(\d+)\.(\d+)/
const CLI_PATH = fileURLToPath(import.meta.url)
// `codex queue --resume` queues the message and then wakes the thread on
// Codex's local daemon; with no daemon it says so and the message waits for
// the thread's next turn.
const NOT_RESUMED = /could not resume/i
const WOKEN = 'woken'
const QUEUED = 'queued'
const MAILBOX = 'mailbox'
// Only a packaged Codex (the CLI or the app) can start that daemon; the IDE
// extension's codex answers "no complete local package". Whether one can is
// looked up once a day and kept here.
const DAEMON_ENV = 'SESSION_RADAR_CODEX_DAEMON'
const DAEMON_STATE_FILE = 'codex-daemon.json'
const DAEMON_TIMEOUT_MS = 20_000
const DAEMON_RECHECK_MS = DAY_MS
const NPM_CODEX = ['npm', 'node_modules', '@openai', 'codex', 'vendor']
const SETUP_MARK = 'session-radar'

const bridgeRoot = () => {
  const override = process.env.SESSION_RADAR_BRIDGE_DIR
  if (override) return resolve(override)
  const config = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')

  return join(config, ...BRIDGE_DIR.split('/'))
}

const messagesDir = () => join(bridgeRoot(), MESSAGES_DIR)

const readBridgeSettings = () => {
  const file = join(bridgeRoot(), BRIDGE_SETTINGS)

  return existsSync(file) ? readFileSync(file, 'utf8') : null
}
const agentsDir = () => join(bridgeRoot(), AGENTS_DIR)

const sleepSync = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

// Windows refuses a rename while another process holds the target open for a
// read; that lasts milliseconds, so a few short retries ride it out.
function renameWithRetry(from, to) {
  for (let attempt = 1; ; attempt++) {
    try {
      renameSync(from, to)

      return
    } catch (error) {
      const isBusy = error.code === 'EPERM' || error.code === 'EBUSY' || error.code === 'EACCES'
      if (!isBusy || attempt >= RENAME_TRIES) throw error
      sleepSync(RENAME_WAIT_MS * attempt)
    }
  }
}

function writeAtomic(dir, name, text, mode = FILE_MODE) {
  mkdirSync(dir, { recursive: true })
  const tmp = join(dir, `${name}.${randomUUID().slice(0, 8)}${TMP_SUFFIX}`)
  writeFileSync(tmp, text, { encoding: 'utf8', flag: 'wx', mode })
  try {
    renameWithRetry(tmp, join(dir, name))
  } catch (error) {
    rmSync(tmp, { force: true })
    throw error
  }
}

const saveMessage = message => writeAtomic(messagesDir(), messageFile(message.id), encodeMessage(message))

function listDir(dir) {
  try {
    return readdirSync(dir)
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}

function readFileOrNull(path) {
  try {
    return readFileSync(path, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

function readDir(dir, parse) {
  return listDir(dir)
    .filter(n => n.endsWith(MESSAGE_SUFFIX))
    .sort()
    .flatMap(n => {
      const text = readFileOrNull(join(dir, n))
      const value = text === null ? null : parse(text)

      return value === null ? [] : [value]
    })
}

const readAll = () => readDir(messagesDir(), parseMessage)
const readPresences = () => readDir(agentsDir(), parsePresence)

function loadMessage(id) {
  const text = readFileOrNull(join(messagesDir(), messageFile(id)))

  return text === null ? null : parseMessage(text)
}

function pruneOld(now) {
  const cutoff = now - historyDays(readBridgeSettings()) * DAY_MS
  for (const m of readAll()) {
    if (m.status === 'read' && Date.parse(m.timestamp) < cutoff) {
      rmSync(join(messagesDir(), messageFile(m.id)), { force: true })
    }
  }
  for (const p of readPresences()) {
    if (Date.parse(p.seenAt) < cutoff) rmSync(join(agentsDir(), presenceFile(p.agent, p.thread)), { force: true })
  }
}

// Every run from inside Codex or Antigravity records which conversation it
// came from, so a later message to that agent can be pushed into it.
function register(self, project, errors) {
  if (self === null) return
  try {
    const presence = createPresence(self, project, Date.now())
    writeAtomic(agentsDir(), presenceFile(self.agent, self.thread), `${JSON.stringify(presence, null, 2)}\n`)
  } catch (error) {
    errors.push({
      code: error.code ?? 'failed',
      message: `could not record this ${self.agent} conversation, so messages cannot wake it: ${error.message}`,
    })
  }
}

function listDirs(dir) {
  return listDir(dir).filter(name => !name.includes('.') || CODEX_EXTENSION.test(name))
}

// The Codex IDE extension ships its own codex, one folder per version,
// newest first.
function extensionCodexes(suffix) {
  const found = EDITOR_DIRS.flatMap(editor => {
    const root = join(homedir(), editor, 'extensions')

    return listDirs(root).flatMap(name => {
      const version = CODEX_EXTENSION.exec(name)
      if (version === null) return []
      const bin = join(root, name, 'bin')

      return listDirs(bin).map(platform => ({
        path: join(bin, platform, `codex${suffix}`),
        version: version.slice(1).map(Number),
      }))
    })
  }).filter(c => existsSync(c.path))
  found.sort((a, b) => b.version[0] - a.version[0] || b.version[1] - a.version[1] || b.version[2] - a.version[2])

  return found.map(c => c.path)
}

const exeSuffix = () => (process.platform === 'win32' ? '.exe' : '')

// A bare name on Windows would reach npm's codex.cmd, which cannot be run
// without a shell, so PATH is searched for the executable itself.
function onPath(name) {
  return (
    (process.env.PATH ?? '')
      .split(delimiter)
      .filter(Boolean)
      .map(dir => join(dir, `${name}${exeSuffix()}`))
      .find(path => existsSync(path)) ?? null
  )
}

// npm's @openai/codex keeps its native binary under vendor/<target>/codex/.
function npmCodex() {
  const vendor = join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), ...NPM_CODEX)

  return listDirs(vendor)
    .map(target => join(vendor, target, CODEX, `${CODEX}${exeSuffix()}`))
    .find(path => existsSync(path)) ?? null
}

const parseOverride = value => (value.startsWith('[') ? JSON.parse(value) : [value])

/** Every codex on this machine as an argv prefix, packaged ones first. */
function codexCandidates() {
  const override = process.env[EXE_ENV[CODEX]]
  if (override) return [parseOverride(override)]
  const found = [...new Set([onPath(CODEX), npmCodex(), ...extensionCodexes(exeSuffix())].filter(Boolean))]

  return found.length === 0 ? [[CODEX]] : found.map(path => [path])
}

function exeArgv(agent) {
  if (agent === CODEX) return codexCandidates()[0]
  const override = process.env[EXE_ENV[agent]]
  if (override) return parseOverride(override)
  const installed = join(homedir(), '.gemini', 'bin', `agy${exeSuffix()}`)

  return [existsSync(installed) ? installed : 'agy']
}

function readJsonOrNull(path) {
  const text = readFileOrNull(path)
  if (text === null) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

// A daemon keeps whatever output it inherits, so the command writes to a file,
// not to a pipe that spawnSync would wait on until the daemon exits.
function runToFile(argv) {
  mkdirSync(bridgeRoot(), { recursive: true })
  const log = join(bridgeRoot(), `daemon.${randomUUID().slice(0, 8)}${TMP_SUFFIX}`)
  const fd = openSync(log, 'w')
  try {
    const ran = spawnSync(argv[0], argv.slice(1), { stdio: ['ignore', fd, fd], timeout: DAEMON_TIMEOUT_MS, windowsHide: true })
    if (ran.error) return { ok: false, detail: ran.error.code === 'ENOENT' ? `${argv[0]} was not found` : ran.error.message }

    return ran.status === 0 ? { ok: true, detail: null } : { ok: false, detail: firstLine(readFileSync(log, 'utf8')) || `exit code ${ran.status}` }
  } finally {
    closeSync(fd)
    rmSync(log, { force: true })
  }
}

/** Starts Codex's daemon if a codex here can, or says why not. */
function ensureCodexDaemon() {
  if (process.env[DAEMON_ENV] === LIVE_OFF) return { canStart: false, reason: `${DAEMON_ENV}=${LIVE_OFF}` }
  const statePath = join(bridgeRoot(), DAEMON_STATE_FILE)
  const saved = readJsonOrNull(statePath)
  const isFresh = saved !== null && Date.now() - Date.parse(saved.checkedAt) < DAEMON_RECHECK_MS
  if (isFresh && saved.canStart === false) return saved
  const known = isFresh && Array.isArray(saved.exe) ? [saved.exe] : []
  const tried = new Set()
  let reason = 'no codex was found'
  for (const exe of [...known, ...codexCandidates()]) {
    const key = JSON.stringify(exe)
    if (tried.has(key)) continue
    tried.add(key)
    const started = runToFile([...exe, 'app-server', 'daemon', 'start'])
    if (started.ok) {
      const state = { canStart: true, exe, reason: null, checkedAt: new Date().toISOString() }
      writeAtomic(bridgeRoot(), DAEMON_STATE_FILE, `${JSON.stringify(state, null, 2)}\n`)

      return state
    }
    reason = started.detail
  }
  const state = { canStart: false, exe: null, reason, checkedAt: new Date().toISOString() }
  writeAtomic(bridgeRoot(), DAEMON_STATE_FILE, `${JSON.stringify(state, null, 2)}\n`)

  return state
}

const firstLine = text => (text ?? '').trim().split('\n')[0].trim().slice(0, DETAIL_MAX_CHARS)

/**
 * Puts `message` into the recipient agent's own conversation: `codex queue`
 * for Codex, `agy agentapi send-message` for Antigravity. `state` is woken
 * (it runs now), queued (it runs on the conversation's next turn) or mailbox
 * (not delivered: the agent reads it when it runs inbox). A message that
 * reached the conversation is marked read.
 */
async function pushLive(message, self) {
  const result = (thread, state, detail) => ({ agent: message.to, thread, state, detail })
  if (!LIVE_AGENTS.includes(message.to)) return result(null, MAILBOX, `${message.to} reads the mailbox itself`)
  if (process.env[LIVE_ENV] === LIVE_OFF) return result(null, MAILBOX, `live delivery is off (${LIVE_ENV}=${LIVE_OFF})`)
  if (message.status === 'read') return result(null, MAILBOX, 'it was already read')
  const limit = pushChainLimit(readBridgeSettings())
  const depth = await chainDepth(message, loadMessage, limit)
  if (depth >= limit) {
    return result(null, MAILBOX, `it is reply ${depth} in a row, so it waits in the mailbox to keep the agents from looping`)
  }
  const target = pickPresence(readPresences(), message.to, message.project)
  if (target === null) {
    return result(null, MAILBOX, `no ${message.to} conversation has run this CLI in this project yet; it reads the message when it runs inbox`)
  }
  if (self !== null && self.agent === target.agent && self.thread === target.thread) {
    return result(target.thread, MAILBOX, 'that conversation is your own')
  }
  const daemon = target.agent === CODEX ? ensureCodexDaemon() : null
  const text = wakeText(message, replyCommand(CLI_PATH, message, null))
  const argv = wakeArgv(target.agent, exeArgv(target.agent), target.thread, text)
  const ran = spawnSync(argv[0], argv.slice(1), {
    env: { ...process.env, ...target.reach },
    encoding: 'utf8',
    timeout: WAKE_TIMEOUT_MS,
    windowsHide: true,
  })
  if (ran.error) {
    const why = ran.error.code === 'ENOENT' ? `${argv[0]} was not found; set ${EXE_ENV[target.agent]}` : ran.error.message

    return result(target.thread, MAILBOX, why)
  }
  if (ran.status !== 0) {
    return result(target.thread, MAILBOX, firstLine(ran.stderr) || firstLine(ran.stdout) || `exit code ${ran.status}`)
  }
  saveMessage(advance(message, 'read'))
  if (NOT_RESUMED.test(ran.stderr ?? '')) {
    const why = daemon?.canStart
      ? `Codex's daemon did not resume it (${firstLine(ran.stderr)})`
      : 'waking an idle Codex needs its daemon, which only the Codex CLI or app can start, not the IDE extension alone'

    return result(target.thread, QUEUED, `Codex reads it on its next turn; ${why}`)
  }

  return result(target.thread, WOKEN, null)
}

function parseArgs(argv) {
  const positional = []
  const flags = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (FLAGS_WITH_VALUE.has(arg)) {
      if (i + 1 >= argv.length) throw usageError(`${arg} needs a value`)
      flags[arg.slice(2)] = argv[++i]
    } else if (arg.startsWith('--') && arg.length > 2) {
      flags[arg.slice(2)] = true
    } else {
      positional.push(arg)
    }
  }

  return { positional, flags }
}

function usageError(text) {
  const error = new Error(text)
  error.isUsage = true

  return error
}

const asciiJson = value =>
  JSON.stringify(value, null, 2).replace(
    /[\u007f-\uffff]/g,
    c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  )

const fmtTime = iso => `${iso.slice(0, 16).replace('T', ' ')} UTC`

const fmtMessage = m =>
  [
    `[${fmtTime(m.timestamp)}] ${m.type} from ${m.from} to ${m.to}${m.replyTo ? ` (reply to ${m.replyTo})` : ''}`,
    `  id: ${m.id}`,
    ...m.body.split('\n').map(line => `  ${line}`),
  ].join('\n')

const LIVE_TEXT = {
  [WOKEN]: live => ` Woke ${live.agent} conversation ${live.thread} with it.`,
  [QUEUED]: live => ` Queued into ${live.agent} conversation ${live.thread}: ${live.detail}.`,
  [MAILBOX]: live => ` Left in the mailbox: ${live.detail}.`,
}

const liveText = live => (live === null ? '' : LIVE_TEXT[live.state](live))
const isDelivered = live => live !== null && live.state !== MAILBOX

async function send({ positional, flags }, { names, project, self }) {
  const [named, ...words] = positional
  if (named === undefined || words.length === 0) throw usageError('send needs <to> and a message')
  const to = senderName(named) ?? named
  const raw = words.length === 1 && words[0] === '-' ? readFileSync(0, 'utf8') : words.join(' ')
  const now = Date.now()
  const message = createMessage(
    {
      from: names[0],
      to,
      project,
      sessionId: null,
      type: typeof flags.type === 'string' ? flags.type : undefined,
      body: raw,
      replyTo: typeof flags['reply-to'] === 'string' ? flags['reply-to'] : null,
    },
    now,
    randomUUID(),
  )
  saveMessage(message)
  pruneOld(now)
  const live = LIVE_AGENTS.includes(to) ? await pushLive(message, self) : null

  return {
    data: isDelivered(live) ? advance(message, 'read') : message,
    meta: { live },
    text: `Sent ${message.type} ${message.id} to ${to}.${liveText(live)}`,
  }
}

async function push({ positional }, { self }) {
  const [id] = positional
  if (id === undefined) throw usageError('push needs a message id')
  if (!ID_PATTERN.test(id)) throw usageError(`invalid message id: ${id}`)
  const message = loadMessage(id)
  if (message === null) throw new Error(`no message ${id} in ${messagesDir()}`)
  const live = await pushLive(message, self)

  return {
    data: isDelivered(live) ? advance(message, 'read') : message,
    meta: { live },
    text: `Message ${id} to ${message.to}.${liveText(live)}`,
  }
}

async function inbox({ flags }, { names, project }) {
  const reader = { names, project: flags.all === true ? null : project }
  const found = readAll().filter(m => m.status !== 'read' && isFor(m, reader))
  const errors = []
  let unread = found
  if (flags.peek !== true) {
    // A sandbox that may read the mailbox but not write it still gets its
    // messages: they stay unread and the refusal is reported.
    try {
      unread = found.map(m => advance(m, 'read'))
      for (const m of unread) saveMessage(m)
    } catch (error) {
      unread = found
      errors.push({ code: error.code ?? 'failed', message: `could not mark messages read: ${error.message}` })
    }
  }
  const notice = AGENT_MESSAGE_RULE
  const text =
    unread.length === 0
      ? `No unread messages for ${names.join(' or ')}${reader.project === null ? '' : ' in this project'}.`
      : [
          `${unread.length} unread for ${names.join(' or ')}. ${notice}`,
          '',
          unread.map(fmtMessage).join('\n\n'),
          '',
          'Reply: node cli.mjs send <from> "<text>" --type reply --reply-to <id>',
          ...errors.map(e => `Warning: ${e.message}`),
        ].join('\n')

  return { data: unread, meta: { notice, markedRead: flags.peek !== true && errors.length === 0 }, errors, text }
}

async function status(_, { names, project }) {
  const all = readAll()
  const mine = all.filter(m => isFor(m, { names, project }))
  const lastWhere = isWanted => all.filter(isWanted).at(-1)?.timestamp ?? null
  const here = normalizeProject(project)
  const agents = readPresences()
    .filter(p => sameProject(p.project, here))
    .map(({ agent, thread, project: folder, seenAt }) => ({ agent, thread, project: folder, seenAt }))
  const data = {
    as: names,
    project,
    bridgeDir: bridgeRoot(),
    cli: CLI_PATH,
    messages: all.length,
    unread: mine.filter(m => m.status !== 'read').length,
    lastFromClaude: lastWhere(m => !LIVE_AGENTS.includes(m.from)),
    lastFromCodex: lastWhere(m => m.from === CODEX),
    lastFromAntigravity: lastWhere(m => m.from === ANTIGRAVITY),
    live: process.env[LIVE_ENV] !== LIVE_OFF,
    agents,
    codexDaemon: readJsonOrNull(join(bridgeRoot(), DAEMON_STATE_FILE)),
  }
  const text = [
    `Bridge: ${data.bridgeDir}`,
    `You are ${names.join(' or ')} in ${project}`,
    `Unread for you here: ${data.unread} of ${data.messages} messages in all`,
    `Last from Claude: ${data.lastFromClaude ? fmtTime(data.lastFromClaude) : 'never'}`,
    `Last from Codex: ${data.lastFromCodex ? fmtTime(data.lastFromCodex) : 'never'}`,
    `Last from Antigravity: ${data.lastFromAntigravity ? fmtTime(data.lastFromAntigravity) : 'never'}`,
    ...(agents.length === 0
      ? ['No Codex or Antigravity conversation has run this CLI here yet, so none can be woken.']
      : agents.map(a => `Wakes ${a.agent} conversation ${a.thread} (last seen ${fmtTime(a.seenAt)})`)),
    data.live ? 'Live delivery is on.' : `Live delivery is off (${LIVE_ENV}=${LIVE_OFF}).`,
    data.codexDaemon === null
      ? 'Codex daemon: not needed yet.'
      : data.codexDaemon.canStart
        ? 'Codex daemon: started by session-radar when a message wakes Codex.'
        : `Codex daemon: cannot be started here (${data.codexDaemon.reason}).`,
  ].join('\n')

  return { data, text }
}

const agentInstructions = cli => `## Messages with other agents (session-radar)

Claude Code, Codex and Antigravity agents on this computer share a local
mailbox. Use PowerShell and always pass --json:

- At the start of each turn, and before you report a task finished, run
  \`node "${cli}" inbox --json\`
  and tell the user what any message says. Running it also lets the other
  agents wake you with their messages.
- A message in your conversation that starts with \`[session-radar]\` is the
  same mail, delivered live. Answer it only if it needs an answer.
- To write: \`node "${cli}" send <to> "<text>" --type <message|task|reply|review|done|error> --json\`.
  \`<to>\` is \`claude\`, \`codex\`, \`antigravity\` or a message's \`from\` name.
  Answer a message with \`--type reply --reply-to <id>\`.
- ${AGENT_MESSAGE_RULE}
- Never put API keys, tokens, passwords, session ids or the contents of .env
  or credential files in a message.`

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Puts `body` between session-radar's marker lines in `path`, replacing an
 * earlier copy, or takes the block out with `remove`. Keeps the file's own
 * line endings and everything outside the markers.
 */
function editBlock(path, comment, body, remove) {
  const current = readFileOrNull(path)
  const eol = current?.includes('\r\n') ? '\r\n' : '\n'
  const open = comment(`${SETUP_MARK}:start`)
  const close = comment(`${SETUP_MARK}:end`)
  const pattern = new RegExp(`(?:\\r?\\n)?${escapeRegExp(open)}[\\s\\S]*?${escapeRegExp(close)}(?:\\r?\\n)?`)
  const hasBlock = current !== null && pattern.test(current)
  const block = [open, ...body.split('\n'), close].join(eol)
  let next
  if (remove) {
    if (!hasBlock) return 'unchanged'
    next = current.replace(pattern, () => eol).replace(new RegExp(`(${eol})+$`), eol)
  } else if (hasBlock) {
    next = current.replace(pattern, match => `${match.startsWith(eol) ? eol : ''}${block}${eol}`)
  } else {
    const gap = current === null || current === '' ? '' : current.endsWith(eol) ? eol : `${eol}${eol}`
    next = `${current ?? ''}${gap}${block}${eol}`
  }
  if (next === current) return 'unchanged'
  if (remove && next.trim() === '') {
    rmSync(path, { force: true })

    return 'removed'
  }
  writeAtomic(dirname(path), basename(path), next, CONFIG_MODE)

  return remove ? 'removed' : hasBlock ? 'updated' : current === null ? 'created' : 'added'
}

const markdownComment = text => `<!-- ${text} -->`
const tomlComment = text => `# ${text}`
const SANDBOX_TABLE = /^\s*\[sandbox_workspace_write\]/m

/** Writes or removes everything Codex and Antigravity need, for the agents installed here. */
async function setup({ flags }) {
  const remove = flags.remove === true
  const cli = join(bridgeRoot(), 'cli.mjs')
  const codexHome = process.env.CODEX_HOME || join(homedir(), '.codex')
  const geminiHome = join(homedir(), '.gemini')
  const changes = []
  const record = (file, action, reason = null) => changes.push({ file, action, reason })

  if (existsSync(codexHome)) {
    const agentsFile = join(codexHome, 'AGENTS.md')
    record(agentsFile, editBlock(agentsFile, markdownComment, agentInstructions(cli), remove))
    const configFile = join(codexHome, 'config.toml')
    const config = readFileOrNull(configFile) ?? ''
    const outside = config.replace(new RegExp(`${escapeRegExp(tomlComment(`${SETUP_MARK}:start`))}[\\s\\S]*?${escapeRegExp(tomlComment(`${SETUP_MARK}:end`))}`), '')
    if (!remove && SANDBOX_TABLE.test(outside)) {
      record(configFile, 'skipped', `add ${JSON.stringify(bridgeRoot())} to writable_roots in its [sandbox_workspace_write] table`)
    } else {
      const table = `[sandbox_workspace_write]\nwritable_roots = [${JSON.stringify(bridgeRoot())}]`
      record(configFile, editBlock(configFile, tomlComment, table, remove))
    }
  } else {
    record(codexHome, 'skipped', 'Codex is not installed here')
  }

  if (existsSync(geminiHome)) {
    const rulesFile = join(geminiHome, 'GEMINI.md')
    record(rulesFile, editBlock(rulesFile, markdownComment, agentInstructions(cli), remove))
  } else {
    record(geminiHome, 'skipped', 'Antigravity is not installed here')
  }

  const text = [
    remove ? 'session-radar setup removed:' : 'session-radar setup:',
    ...changes.map(c => `  ${c.action.padEnd(9)} ${c.file}${c.reason ? ` (${c.reason})` : ''}`),
    ...(remove ? [] : ['Codex and Antigravity pick it up in their next conversation.']),
  ].join('\n')

  return { data: { changes }, meta: { cli }, text }
}

const COMMANDS = { send, inbox, status, push, setup }

async function main(argv) {
  let parsed
  try {
    parsed = parseArgs(argv)
  } catch (error) {
    process.stderr.write(`${error.message}\n\n${USAGE}\n`)

    return EXIT_USAGE
  }
  const isJson = parsed.flags.json === true
  const [command, ...rest] = parsed.positional
  const run = COMMANDS[command]
  if (run === undefined) {
    if (command !== undefined && command !== 'help') process.stderr.write(`Unknown command: ${command}\n\n`)
    process.stdout.write(`${USAGE}\n`)

    return command === undefined || command === 'help' ? 0 : EXIT_USAGE
  }
  const as =
    typeof parsed.flags.as === 'string'
      ? parsed.flags.as
      : process.env.SESSION_RADAR_AS || detectAgent(process.env, LIVE_AGENTS)?.agent || CODEX
  const names = as.split(',').map(senderName).filter(n => n !== null)
  if (names.length === 0) {
    process.stderr.write(`--as needs a name\n\n${USAGE}\n`)

    return EXIT_USAGE
  }
  const project = typeof parsed.flags.project === 'string' ? parsed.flags.project : process.cwd()
  const self = detectAgent(process.env, names)
  const notes = []
  register(self, project, notes)

  try {
    const result = await run({ positional: rest, flags: parsed.flags }, { names, project, self })
    const errors = [...notes, ...(result.errors ?? [])]
    process.stdout.write(
      isJson
        ? `${asciiJson({ data: result.data, meta: result.meta ?? {}, errors })}\n`
        : `${[result.text, ...notes.map(n => `Warning: ${n.message}`)].join('\n')}\n`,
    )

    return 0
  } catch (error) {
    const code = error.isUsage ? EXIT_USAGE : EXIT_FAILED
    if (isJson) {
      process.stdout.write(`${asciiJson({ data: null, meta: {}, errors: [{ code: error.code ?? 'failed', message: error.message }] })}\n`)
    } else {
      process.stderr.write(`${error.message}${error.isUsage ? `\n\n${USAGE}` : ''}\n`)
    }

    return code
  }
}

process.exitCode = await main(process.argv.slice(2))
