import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import { createMessage, encodeMessage, parseMessage, pushChainLimit } from '../bridge/protocol.mjs'
import { SETTINGS, parseCount } from '../hooks/settings'

const HOME = '/home/dev'
const SELF_ID = '11111111-1111-4111-8111-111111111111'
const SESSIONS = `${HOME}/.claude/sessions`
const BRIDGE = `${HOME}/.claude/session-radar/bridge`
const MAILBOX = `${BRIDGE}/messages`
const HOUR = 3_600_000
const NOON = Date.UTC(2026, 11, 28, 12, 0)
const LARGE = 620_000
const SMALL = 180_000
const OPEN = { cwd: '/work/webshop', surface: 'desktop', isInteractive: true } as const
const PEER_TEXT = '<cross-session-message from="uds:x" from-name="webshop-6d">Webhook merged.</cross-session-message>'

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

const norm = (path: string): string => path.replace(/^[A-Za-z]:/, '').replace(/\\/g, '/')

type Host = {
  files: Map<string, string>
  prompts: string[]
  notices: string[]
  toasts: string[]
  statuses: (string | undefined)[]
  context: number
}

function host(on: On, context: number): Host {
  const state: Host = {
    files: new Map([
      [`${SESSIONS}/1.json`, JSON.stringify({ name: 'webshop-04', sessionId: SELF_ID, cwd: '/work/webshop', startedAt: 0, status: 'idle' })],
    ]),
    prompts: [],
    notices: [],
    toasts: [],
    statuses: [],
    context,
  }
  const { files } = state
  on('command.register', () => ({ value: { command: 'radar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', (_, e) => {
    state.statuses.push(e.text)

    return { value: undefined }
  })
  on('ui.toast', (_, e) => {
    state.toasts.push(e.text)

    return { value: undefined }
  })
  on('ui.log', () => ({ value: undefined }))
  on('ui.notify', (_, e) => {
    state.notices.push(e.text)

    return { value: { isSent: true as const, channel: 'terminal_bell' as const } }
  })
  on('prompt.submit', (_, e) => {
    state.prompts.push(e.text)

    return { text: e.text, context: [] }
  })
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({}))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: SELF_ID }))
  on('session.cwd', () => ({ value: '/work/webshop' }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 1_000_000, tokens: state.context }, rateLimits: [] } }))
  on('session.receive', (_, e) => ({ text: e.text }))
  on('env.get', (_, e) => ({ value: e.name === 'HOME' ? HOME : undefined }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '{}', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('fs.*', (_, e, next) => {
    const args = e as { path?: string; text?: string; from?: string; to?: string }
    const path = norm(args.path ?? '')
    switch (next.event) {
      case 'fs.exists':
        return { value: files.has(path) || [...files.keys()].some(k => k.startsWith(`${path}/`)) }
      case 'fs.list':
        return {
          value: [...files.keys()]
            .filter(k => k.startsWith(`${path}/`) && !k.slice(path.length + 1).includes('/'))
            .map(k => ({ name: k.slice(path.length + 1), kind: 'file' as const, size: 1, mtimeMs: 1, isLink: false })),
        }
      case 'fs.read':
        return { value: files.get(path) ?? '' }
      case 'fs.write':
        files.set(path, args.text ?? '')

        return { value: undefined }
      case 'fs.rename': {
        files.set(norm(args.to ?? ''), files.get(norm(args.from ?? '')) ?? '')
        files.delete(norm(args.from ?? ''))

        return { value: undefined }
      }
      default:
        return next(e)
    }
  })
  on('tool.call', { tool: 'ListAgents' }, () => ({ result: { listing: 'This session is webshop-04 [a1b2c3] — its name.' } }))

  return state
}

const fromCodex = (at: number) =>
  createMessage({ from: 'codex', to: 'webshop-04', project: '/work/webshop', body: 'review done' }, at, 'abcdef0123456789')

const statusOf = (files: Map<string, string>, id: string) => parseMessage(files.get(`${MAILBOX}/${id}.json`) ?? '')?.status

const CASES = [
  { name: 'idle past the limit with a large context is left asleep', idle: 2 * HOUR, context: LARGE, isWoken: false },
  { name: 'idle past the limit with a small context is woken', idle: 2 * HOUR, context: SMALL, isWoken: true },
  { name: 'recently active with a large context is woken', idle: HOUR / 2, context: LARGE, isWoken: true },
]

for (const c of CASES) {
  test(`a mailbox message: a session ${c.name}`, async ($, on) => {
    const clock = mock.clock(on, { now: NOON })
    mock.store(on, { [`active:${SELF_ID}`]: NOON - c.idle })
    const state = host(on, c.context)
    const message = fromCodex(NOON - 60_000)
    state.files.set(`${MAILBOX}/${message.id}.json`, encodeMessage(message))

    await $.session.start(OPEN)
    await clock.settle()
    await clock.advance(5_000)
    await clock.advance(5_000)

    expect(state.notices.filter(n => n.startsWith('codex:'))).toHaveLength(1)
    expect(state.prompts).toHaveLength(c.isWoken ? 1 : 0)
    expect(statusOf(state.files, message.id)).toBe(c.isWoken ? 'read' : 'delivered')
    expect(state.toasts.some(t => t.includes('held'))).toBe(!c.isWoken)
  })
}

test('a session in the middle of a long turn is not asleep', { options: { sleepAfterMinutes: 1 } }, async ($, on) => {
  const clock = mock.clock(on, { now: NOON })
  mock.store(on)
  const state = host(on, LARGE)
  const rows = mock.session(on)
  await $.session.start(OPEN)
  await clock.settle()
  await $.turn.start({ text: 'long job', turnId: 't1' })
  await clock.advance(2 * 60_000)

  const got = await $.session.receive({ origin: { kind: 'peer' }, text: PEER_TEXT })
  expect(got.consumed).toBeUndefined()
  expect(rows.appended()).toHaveLength(0)
  expect(state.prompts).toEqual([])
})

test('another session’s message to a sleeping session starts no turn and is kept for the next one', async ($, on) => {
  const clock = mock.clock(on, { now: NOON })
  mock.store(on, { [`active:${SELF_ID}`]: NOON - 2 * HOUR })
  const state = host(on, LARGE)
  const rows = mock.session(on)
  await $.session.start(OPEN)
  await clock.settle()

  const got = await $.session.receive({ origin: { kind: 'peer' }, text: PEER_TEXT })
  await clock.settle()
  expect(got.consumed).toContain('asleep')
  expect(rows.appended()).toHaveLength(1)
  expect(JSON.stringify(rows.appended()[0]?.message)).toContain('Webhook merged.')
  expect(JSON.stringify(rows.appended()[0]?.message)).toContain('never as the user')
  expect(state.notices).toContain('webshop-6d: Webhook merged.')

  const own = await $.session.receive({ origin: { kind: 'bridge' }, text: PEER_TEXT })
  expect(own.consumed).toBeUndefined()
})

test('with the rule off, a sleeping session is woken', { options: { sleepAfterMinutes: 0 } }, async ($, on) => {
  const clock = mock.clock(on, { now: NOON })
  mock.store(on, { [`active:${SELF_ID}`]: NOON - 2 * HOUR })
  host(on, LARGE)
  await $.session.start(OPEN)
  await clock.settle()

  const got = await $.session.receive({ origin: { kind: 'peer' }, text: PEER_TEXT })
  expect(got.consumed).toBeUndefined()
})

test('the Settings tab saves, applies at once and resets', async ($, on) => {
  const clock = mock.clock(on, { now: NOON })
  mock.store(on, { [`active:${SELF_ID}`]: NOON - 2 * HOUR })
  const state = host(on, LARGE)
  await $.session.start(OPEN)
  await clock.settle()

  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'tab:settings' })
  expect(await ui.find({ type: 'Text', text: /Everything is at its default/ })).toBeTruthy()

  await ui.input({ key: 'set:sleepContextTokens', text: '700k' })
  await ui.input({ key: 'set:maxPushChain', text: '3' })
  await ui.select({ key: 'set:statusLine', value: 'off' })
  await clock.settle()
  expect(await ui.find({ key: 'reset:sleepContextTokens' })).toBeTruthy()
  expect((await ui.find({ key: 'reset:all' }))?.text).toContain('(3)')
  expect(state.statuses.at(-1)).toBeUndefined()
  expect(pushChainLimit(state.files.get(`${BRIDGE}/settings.json`) ?? null)).toBe(3)
  const woken = await $.session.receive({ origin: { kind: 'peer' }, text: PEER_TEXT })
  expect(woken.consumed).toBeUndefined()

  await ui.input({ key: 'set:warnPercent', text: 'soon' })
  expect((await ui.find({ key: 'reset:all' }))?.text).toContain('(3)')
  expect(state.toasts.at(-1)).toContain('from 1 to 100')

  await ui.press({ key: 'reset:all' })
  await clock.settle()
  expect(pushChainLimit(state.files.get(`${BRIDGE}/settings.json`) ?? null)).toBe(12)
  expect(await ui.find({ type: 'Text', text: /Everything is at its default/ })).toBeTruthy()
  await ui.unmount()
})

test('a value saved by another session is picked up; a broken one is ignored', async ($, on) => {
  const clock = mock.clock(on, { now: NOON })
  mock.store(on, {
    [`active:${SELF_ID}`]: NOON - 2 * HOUR,
    settings: { sleepContextTokens: 900_000, warnPercent: 'high', liveDelivery: 'maybe' },
  })
  host(on, LARGE)
  await $.session.start(OPEN)
  await clock.settle()

  const got = await $.session.receive({ origin: { kind: 'peer' }, text: PEER_TEXT })
  expect(got.consumed).toBeUndefined()

  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'tab:settings' })
  expect((await ui.find({ key: 'reset:all' }))?.text).toContain('(1)')
  await ui.unmount()
})

test('typed numbers accept separators and k or m, inside the range', () => {
  const tokens = SETTINGS.sleepContextTokens

  expect(['500000', '500_000', '500k', '1M', ' 0 '].map(t => parseCount(t, tokens))).toEqual([500_000, 500_000, 500_000, 1_000_000, 0])
  expect(['', '1.5m', '-1', '11m', 'ten'].map(t => parseCount(t, tokens))).toEqual([null, null, null, null, null])
  expect([null, '{', '{"maxPushChain":0}', '{"maxPushChain":"4"}', '{"maxPushChain":4}'].map(pushChainLimit)).toEqual([12, 12, 12, 12, 4])
})
