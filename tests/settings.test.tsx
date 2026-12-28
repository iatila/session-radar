import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import { createMessage, encodeMessage, parseMessage, pushChainLimit } from '../bridge/protocol.mjs'
import { detectLanguage, translate } from '../hooks/i18n'
import { SETTINGS, numberChoices, numberLabel } from '../hooks/settings'
import { daysSince, mergeBySession } from '../hooks/ledger'
import { writtenCandidates } from '../hooks/shell'
import type { LedgerFile } from '../types'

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
  mtimes: Map<string, number>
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
    mtimes: new Map(),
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
  on('turn.complete', () => ({ text: 'ok' }) as never)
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
      case 'fs.list': {
        const under = [...files.keys()].filter(k => k.startsWith(`${path}/`)).map(k => k.slice(path.length + 1).split('/'))
        const names = new Map(under.map(parts => [parts[0] ?? '', parts.length > 1 ? ('dir' as const) : ('file' as const)]))

        return { value: [...names].map(([name, kind]) => ({ name, kind, size: 1, mtimeMs: 1, isLink: false })) }
      }
      case 'fs.stat': {
        const mtimeMs = state.mtimes.get(path)
        if (mtimeMs === undefined) return { deny: 'ENOENT' }

        return { value: { kind: 'file' as const, size: 1, mtimeMs, isLink: false } }
      }
      case 'fs.remove':
        files.delete(path)

        return { value: undefined }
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
  on('tool.call', () => ({ result: {} }))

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

  expect(await ui.find({ type: 'Input' })).toBeFalsy()
  await ui.select({ key: 'set:sleepContextTokens', value: '800000' })
  await ui.select({ key: 'set:maxPushChain', value: '4' })
  await ui.select({ key: 'set:statusLine', value: 'off' })
  await clock.settle()
  expect(await ui.find({ key: 'reset:sleepContextTokens' })).toBeTruthy()
  expect((await ui.find({ key: 'reset:all' }))?.text).toContain('(3)')
  expect(state.statuses.at(-1)).toBeUndefined()
  expect(pushChainLimit(state.files.get(`${BRIDGE}/settings.json`) ?? null)).toBe(4)
  const woken = await $.session.receive({ origin: { kind: 'peer' }, text: PEER_TEXT })
  expect(woken.consumed).toBeUndefined()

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

test('the pane follows the chosen language', async ($, on) => {
  const clock = mock.clock(on, { now: NOON })
  mock.store(on, { settings: { language: 'tr' } })
  const state = host(on, SMALL)
  await $.session.start(OPEN)
  await clock.settle()

  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /GELEN KUTUSU/ })).toBeTruthy()
  await ui.press({ key: 'tab:settings' })
  expect(await ui.find({ type: 'Text', text: /MESAJLAR VE UYANDIRMA/ })).toBeTruthy()
  await ui.select({ key: 'set:language', value: 'en' })
  await clock.settle()
  expect(await ui.find({ type: 'Text', text: /MESSAGES AND WAKING/ })).toBeTruthy()
  expect(state.statuses.at(-1) ?? '').not.toContain('bağlam')
  await ui.unmount()
})

test('automatic follows the VS Code display language, else the system locale', () => {
  expect(detectLanguage('{"resolvedLanguage":"tr","userLocale":"tr-tr"}', 'en_US')).toBe('tr')
  expect(detectLanguage('{"resolvedLanguage":"en","osLocale":"tr"}', 'tr_TR.UTF-8')).toBe('en')
  expect(detectLanguage(undefined, 'pt_BR.UTF-8')).toBe('pt-br')
  expect(['zh-cn', 'zh-Hant', 'zh_HK', 'de-AT', 'sv-se', 'C'].map(l => detectLanguage(undefined, l))).toEqual([
    'zh-cn',
    'zh-tw',
    'zh-tw',
    'de',
    'en',
    'en',
  ])
  expect(detectLanguage('{', undefined)).toBe('en')
  expect(translate('tr', '{n} new', { n: 2 })).toBe('2 yeni')
  expect(translate('tr', 'not listed {n}', { n: 1 })).toBe('not listed 1')
})

test('a finished turn is counted and charted', async ($, on) => {
  const clock = mock.clock(on, { now: NOON })
  mock.store(on)
  host(on, SMALL)
  await $.session.start(OPEN)
  await clock.settle()
  for (const durationMs of [2_000, 4_000]) {
    await $.turn.complete({ reason: 'answer', isAborted: false, answer: 'ok', text: 'ok', durationMs } as never)
  }

  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'tab:usage' })
  expect(await ui.find({ type: 'Text', text: /^2$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /Turn time · last 4s/ })).toBeTruthy()
  await ui.unmount()
})

test('a shell command counts only for a file it names, writes and really changed', async ($, on) => {
  const clock = mock.clock(on, { now: NOON })
  mock.store(on)
  const state = host(on, SMALL)
  state.mtimes.set('/work/webshop/cart.ts', NOON)
  state.mtimes.set('/work/webshop/old.ts', NOON - HOUR)
  state.mtimes.set('/work/webshop/read.ts', NOON)
  await $.session.start(OPEN)
  await clock.settle()

  await $.tool.call({ tool: 'Bash', command: "sed -i 's/a/b/' cart.ts old.ts missing.ts" })
  await $.tool.call({ tool: 'Bash', command: 'cat read.ts 2>&1 >/dev/null' })
  await clock.settle()
  const ledger = JSON.parse(state.files.get(`${HOME}/.claude/session-radar/ledger/2026-12-28/${SELF_ID}.json`) ?? '{}')
  expect(ledger.edits?.map((e: { file: string }) => e.file)).toEqual(['/work/webshop/cart.ts'])
})

test('commands name the files they write, from the folder they change into', () => {
  expect(writtenCandidates('cat a.ts | grep x', '/w')).toEqual([])
  expect(writtenCandidates('node test.js 2>&1', '/w')).toEqual([])
  expect(writtenCandidates('echo hi > notes.md', 'C:\\Work')).toEqual(['C:/Work/notes.md'])
  expect(writtenCandidates('cd /c/laragon/app && python - <<EOF\nopen("hooks/x.tsx","w")\nEOF', 'C:\\Work')).toContain(
    'c:/laragon/app/hooks/x.tsx',
  )
  expect(writtenCandidates("Set-Content -Path D:\\data\\cfg.json -Value 1", 'C:\\Work')).toEqual(['D:/data/cfg.json'])
})

test('yesterday is still read just after midnight, one entry per session', () => {
  const at = Date.UTC(2026, 11, 29, 0, 10)

  expect(daysSince(at, 0, HOUR / 2)).toEqual(['2026-12-28', '2026-12-29'])
  expect(daysSince(NOON, 0, HOUR)).toEqual(['2026-12-28'])
  const file = (updatedAt: number, path: string, waiting: LedgerFile['waiting']): LedgerFile =>
    ({ sessionId: 'a', name: 'a', title: null, cwd: '/w', project: 'w', day: 'd', usd: 0, edits: [{ file: path, at: updatedAt }], waiting, updatedAt })
  const merged = mergeBySession([file(2, '/new', null), file(1, '/old', { kind: 'k', message: 'm', at: 1 })])
  expect(merged).toHaveLength(1)
  expect(merged[0]?.edits.map(e => e.file)).toEqual(['/old', '/new'])
  expect(merged[0]?.waiting).toBeNull()
})

test('old read messages go at start; unread ones and a year of spend records stay', async ($, on) => {
  const clock = mock.clock(on, { now: NOON })
  mock.store(on)
  const state = host(on, SMALL)
  const day = 24 * HOUR
  const make = (ago: number, random: string, status: 'sent' | 'read') => {
    const m = createMessage({ from: 'codex', to: 'claude', project: '/work/webshop', body: 'x' }, NOON - ago * day, random)

    return [`${MAILBOX}/${m.id}.json`, encodeMessage({ ...m, status })] as const
  }
  const [oldRead, newRead, oldUnread] = [make(9, 'aaaaaaaa', 'read'), make(2, 'bbbbbbbb', 'read'), make(9, 'cccccccc', 'sent')]
  for (const [path, text] of [oldRead, newRead, oldUnread]) state.files.set(path, text)
  const ledgers = `${HOME}/.claude/session-radar/ledger`
  state.files.set(`${ledgers}/2025-10-01/x.json`, '{}')
  state.files.set(`${ledgers}/2026-12-01/x.json`, '{}')
  state.files.set(`${ledgers}/2026-12-27/x.json`, '{}')

  await $.session.start(OPEN)
  await clock.settle()

  expect([oldRead, newRead, oldUnread].map(([path]) => state.files.has(path))).toEqual([false, true, true])
  expect(state.files.has(`${ledgers}/2025-10-01/x.json`)).toBe(false)
  expect(state.files.has(`${ledgers}/2026-12-01/x.json`)).toBe(true)
  expect(state.files.has(`${ledgers}/2026-12-27/x.json`)).toBe(true)
})

test('numbers are offered as a list, with a value set elsewhere kept in it', () => {
  const tokens = SETTINGS.sleepContextTokens

  expect([0, 500_000, 1_000_000, 1234].map(v => numberLabel(tokens, v))).toEqual(['any size', '500k', '1M', '1234'])
  expect(numberLabel(SETTINGS.sleepAfterMinutes, 0)).toBe('off')
  expect(numberLabel(SETTINGS.warnPercent, 60)).toBe('60%')
  expect(numberChoices(SETTINGS.warnPercent, 65, 60)).toEqual([40, 50, 60, 65, 70, 80, 90])
  for (const setting of Object.values(SETTINGS)) {
    if (setting.kind !== 'number') continue
    expect(setting.choices).toContain(setting.default)
    expect(setting.choices.every(v => v >= setting.min && v <= setting.max)).toBe(true)
  }
  expect([null, '{', '{"maxPushChain":0}', '{"maxPushChain":"4"}', '{"maxPushChain":4}'].map(pushChainLimit)).toEqual([12, 12, 12, 12, 4])
})
