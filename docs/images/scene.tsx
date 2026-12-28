// The demo session behind the README images. render.mjs runs it as a plugin
// test and draws what the plugin returns. Names and numbers are made up.
import { mock, test } from 'claude-code/testing'

import { advance, createMessage, encodeMessage } from '../bridge/protocol.mjs'

const HOME = '/home/dev'
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const NOW = Date.UTC(2026, 0, 15, 12, 0)
const RADAR = `${HOME}/.claude/session-radar`
const SELF = 'session-04'
const SETTLE_MS = 11_000

const PANE = {
  plugin: 'session-radar',
  component: 'Pane',
  requestId: 'session-radar',
  surface: 'desktop',
  props: {
    title: 'Session radar',
    isFocused: false,
    bodyColumns: 44,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 80 },
    view: {},
  },
} as const

const SESSIONS = [
  { id: SELF, name: 'webshop-04', title: 'Checkout refactor', project: 'webshop', status: 'idle', up: 134, usd: 4.67, edits: true },
  { id: 'session-6d', name: 'webshop-6d', title: 'Payment webhook retries', project: 'webshop', status: 'busy', up: 900, usd: 3.93, edits: true },
  { id: 'session-26', name: 'webshop-26', title: 'Product search tests', project: 'webshop', status: 'idle', up: 30, usd: 1.2, edits: false },
  { id: 'session-58', name: 'blog-58', title: 'Newsletter export', project: 'blog', status: 'idle', up: 65, usd: 2.6, edits: false },
]
const EARLIER_USD = 49.35

const REVIEW = `Reviewed cart.ts and the retry path. Two findings:

1. retryCharge() runs again after a timeout, but the first charge may have gone through. Send the same idempotency key on every try.
2. cart.total is read before the lock, so two tabs can pay different amounts.

Both are small. I did not change any file.`

const MESSAGES = [
  { from: 'webshop-04', to: 'antigravity', type: 'task', ago: 25, body: 'Please open the checkout page at 390 px and tell me what breaks.' },
  { from: 'webshop-04', to: 'codex', type: 'review', ago: 14, body: 'Can you review cart.ts before I merge? Look at the retry path first.' },
  { from: 'codex', to: 'webshop-04', type: 'reply', ago: 9, body: REVIEW },
  { from: 'webshop-04', to: 'codex', type: 'reply', ago: 4, body: 'Good catch on the key. Fixed both, tests are green.' },
  { from: 'antigravity', to: 'webshop-04', type: 'done', ago: 2, isNew: true, body: 'Done at 390 px: the pay button wraps to two lines, everything else fits.' },
]
const PEER_MESSAGE =
  '<cross-session-message from="uds:x" from-name="webshop-6d">Webhook retries are merged, tests green.</cross-session-message>'

const TURN_SECONDS = [18, 34, 14, 52, 29, 24, 43, 26, 38, 33, 22, 61, 28, 35, 31]
const TURNS = 31
const TOOL_CALLS = { Bash: 42, Read: 31, Edit: 18, Grep: 9 }
const OLDER_SPEND = [[9, 214.3], [13, 96.8], [22, 388.2], [33, 512.7], [41, 307.4], [55, 441.9], [70, 268.5]] as const

const iso = (ms: number): string => new Date(ms).toISOString()
const plain = (path: string): string => path.replace(/^[A-Za-z]:/, '').replace(/\\/g, '/')

const listing = [
  `This session is ${SESSIONS[0]?.name} [a1] — the name other sessions use to message it.`,
  '',
  `Peer sessions (${SESSIONS.length - 1}):`,
  ...SESSIONS.slice(1).map((s, i) => `  ${s.name} [b${i}]  ·  interactive  ·  ${s.status}  ·  started ${s.up}m ago`),
].join('\n')

function demoFiles(): Map<string, string> {
  const files = new Map<string, string>()
  const ledger = (daysAgo: number, id: string, more: object): void => {
    const day = iso(NOW - daysAgo * DAY).slice(0, 10)
    files.set(`${RADAR}/ledger/${day}/${id}.json`, JSON.stringify({ sessionId: id, day, waiting: null, updatedAt: NOW, edits: [], ...more }))
  }
  SESSIONS.forEach(({ id, name, title, project, status, up, usd, edits }, i) => {
    const cwd = `/work/${project}`
    files.set(`${HOME}/.claude/sessions/${i}.json`, JSON.stringify({ name, sessionId: id, cwd, status, startedAt: NOW - up * MINUTE }))
    ledger(0, id, { name, title, project, cwd, usd, edits: edits ? [{ file: '/work/webshop/cart.ts', at: NOW - 3 * MINUTE }] : [] })
  })
  ledger(2, 'session-11', { name: 'webshop-11', title: 'Earlier work', project: 'webshop', cwd: '/work/webshop', usd: EARLIER_USD })
  // Older months, so the Spend card has something to add up.
  for (const [daysAgo, usd] of OLDER_SPEND) {
    ledger(daysAgo, `session-${daysAgo}d`, { project: 'webshop', cwd: '/work/webshop', usd })
  }
  for (const { ago, isNew, ...m } of MESSAGES) {
    const message = createMessage({ ...m, project: '/work/webshop' }, NOW - ago * MINUTE, `${ago}abcdefgh`)
    files.set(`${RADAR}/bridge/messages/${message.id}.json`, encodeMessage(isNew ? message : advance(message, 'read')))
  }
  for (const [agent, thread] of [['codex', '019b3c4d-5e6f'], ['antigravity', 'af903c16-6c46']]) {
    const seen = { agent, thread, project: '/work/webshop', seenAt: iso(NOW - 4 * MINUTE), reach: {} }
    files.set(`${RADAR}/bridge/agents/${agent}-${thread}.json`, JSON.stringify(seen))
  }

  return files
}

test('scene', async ($, on) => {
  const clock = mock.clock(on, { now: NOW - SETTLE_MS })
  const files = demoFiles()
  let percent = 42
  let statusLine = ''

  on('command.register', () => ({ value: { command: 'radar' } }))
  on('ui.status', (_, e) => {
    statusLine = e.text ?? ''

    return { value: undefined }
  })
  on('ui.toast', () => ({ value: undefined }))
  on('ui.log', () => ({ value: undefined }))
  on('ui.notify', () => ({ value: { isSent: true as const, channel: 'terminal_bell' as const } }))
  on('prompt.submit', (_, e) => ({ text: e.text, context: [] }))
  on('turn.complete', () => ({ text: 'ok' }) as never)
  // One value off its default, so the Settings image shows how a change looks.
  mock.store(on, { settings: { sleepContextTokens: 400_000 } })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: SELF }))
  on('session.cwd', () => ({ value: '/work/webshop' }))
  on('session.model', () => ({ value: 'claude-opus-5-6' }))
  on('session.receive', (_, e) => ({ text: e.text }))
  on('session.usage', () => ({
    value: {
      startedAt: NOW - 134 * MINUTE,
      context: { window: 200_000, tokens: 84_000, percent },
      rateLimits: [
        { kind: 'five_hour', percentUsed: 23, resetsAt: iso(NOW + 130 * MINUTE) },
        { kind: 'seven_day', percentUsed: 8, resetsAt: iso(NOW + 4 * DAY + 360 * MINUTE) },
      ],
      cost: { usd: 4.67 },
    },
  }))
  on('env.get', (_, e) => ({ value: e.name === 'HOME' ? HOME : undefined }))
  on('fs.*', (_, e, next) => {
    const args = e as { path?: string; text?: string; from?: string; to?: string }
    const path = plain(args.path ?? '')
    const inFolder = [...files.keys()].filter(k => k.startsWith(`${path}/`))
    const entry = { kind: 'file' as const, size: 1, mtimeMs: 1, isLink: false }
    switch (next.event) {
      case 'fs.exists':
        return { value: files.has(path) || inFolder.length > 0 }
      case 'fs.list': {
        const under = inFolder.map(k => k.slice(path.length + 1).split('/'))
        const names = new Map(under.map(parts => [parts[0] ?? '', parts.length > 1 ? ('dir' as const) : ('file' as const)]))

        return { value: [...names].map(([name, kind]) => ({ ...entry, name, kind })) }
      }
      case 'fs.stat':
        return { value: entry }
      case 'fs.read':
        return { value: files.get(path) ?? '' }
      case 'fs.write':
        files.set(path, args.text ?? '')

        return { value: undefined }
      case 'fs.rename': {
        const from = plain(args.from ?? '')
        if (!files.has(from)) throw new Error('ENOENT')
        files.set(plain(args.to ?? ''), files.get(from) ?? '')
        files.delete(from)

        return { value: undefined }
      }
      default:
        return next(e)
    }
  })
  on('tool.call', { tool: 'ListAgents' }, () => ({ result: { listing } }))
  on('tool.call', () => ({ result: {} }))

  await $.session.start({ cwd: '/work/webshop', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await clock.advance(SETTLE_MS - 1000)
  await clock.advance(1000)
  for (let i = 0; i < TURNS; i++) {
    percent = 5 + Math.round((37 * i) / (TURNS - 1))
    await $.turn.complete({
      reason: 'answer',
      isAborted: false,
      answer: 'ok',
      text: 'ok',
      durationMs: 1000 * (i === TURNS - 1 ? 36 : (TURN_SECONDS[(i * 7) % TURN_SECONDS.length] ?? 0) + (i % 4) * 3),
      usage: { input_tokens: 1323, output_tokens: 3097, cache_read_input_tokens: 67_742, cache_creation_input_tokens: 6774 },
    } as never)
  }
  for (const [tool, calls] of Object.entries(TOOL_CALLS)) {
    for (let i = 0; i < calls; i++) await $.tool.call({ tool, command: 'x', pattern: 'x' } as never)
  }
  await $.session.receive({ origin: { kind: 'peer' }, text: PEER_MESSAGE } as never)
  await clock.settle()

  const ui = await $.ui.mount(PANE)
  const print = (name: string, value: unknown): void => console.log(`SCENE ${name} ${JSON.stringify(value)}`)
  print('pane', await ui.find({ type: 'Box' }))
  print('statusline', statusLine)
  await ui.press({ key: 'open:codex' })
  print('inbox', await ui.find({ key: 'card:inbox' }))
  await ui.press({ key: 'tab:settings' })
  print('settings', await ui.find({ type: 'Box' }))
  await ui.unmount()
})
