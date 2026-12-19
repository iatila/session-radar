import { expect, mock, test } from 'claude-code/testing'

import {
  advance,
  createMessage,
  encodeMessage,
  isFor,
  parseMessage,
} from '../bridge/protocol.mjs'

const HOME = '/home/dev'
const SELF_ID = '11111111-1111-4111-8111-111111111111'
const SESSIONS = `${HOME}/.claude/sessions`
const MAILBOX = `${HOME}/.claude/session-radar/bridge/messages`
const RANDOM = 'abcdef0123456789'
const TURKISH = 'Merhaba KARAKTERCİ: şu ğüşıöç İĞÜŞÖÇ dosyasına bakar mısın?'

const norm = (path: string): string => path.replace(/^[A-Za-z]:/, '').replace(/\\/g, '/')

const LISTING = [
  'This session is webshop-04 [a1b2c3] — the name other sessions use to message it.',
  '',
  'Peer sessions (0):',
].join('\n')

const PANE = {
  plugin: 'session-radar',
  component: 'Pane',
  requestId: 'session-radar',
  props: {
    title: 'Session radar',
    isFocused: false,
    bodyColumns: 44,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 80 },
    view: {},
  },
} as const

const fromCodex = (over: { to?: string; project?: string; body?: string }, ms: number) =>
  createMessage(
    {
      from: 'codex',
      to: over.to ?? 'claude',
      project: over.project ?? 'C:\\Work\\Webshop',
      body: over.body ?? TURKISH,
      type: 'review',
    },
    ms,
    `${ms}${RANDOM}`,
  )

const mailbox = (files: Map<string, string>) =>
  [...files.entries()]
    .filter(([k]) => k.startsWith(`${MAILBOX}/`) && k.endsWith('.json'))
    .map(([, v]) => parseMessage(v))

test('a message keeps every field and Turkish text through encode and parse', () => {
  const m = fromCodex({}, Date.UTC(2026, 11, 20, 9, 30))

  expect(m.project).toBe('c:/work/webshop')
  expect(m.timestamp).toBe('2026-12-20T09:30:00.000Z')
  expect(m.status).toBe('sent')
  expect(parseMessage(encodeMessage(m))).toEqual(m)
  expect(parseMessage(encodeMessage(m))?.body).toBe(TURKISH)
  expect(parseMessage('{"id":"x"}')).toBe(null)
  expect(parseMessage('not json')).toBe(null)
  expect(() => createMessage({ from: 'codex', to: 'claude', project: null, body: '  ' }, 0, RANDOM)).toThrow()
  expect(() =>
    createMessage({ from: 'codex', to: 'claude', project: null, body: 'x', type: 'shell' }, 0, RANDOM),
  ).toThrow()
  expect(() => createMessage({ from: 'co dex', to: 'claude', project: null, body: 'x' }, 0, RANDOM)).toThrow()
})

test('a message to claude or codex stays in its project, one to a session name does not', () => {
  const here = { names: ['claude', 'webshop-04'], project: 'c:\\work\\webshop' }

  expect(isFor(fromCodex({}, 1), here)).toBe(true)
  expect(isFor(fromCodex({ project: 'C:\\Work\\Webshop\\api' }, 1), here)).toBe(true)
  expect(isFor(fromCodex({ project: 'C:\\Work\\Blog' }, 1), here)).toBe(false)
  expect(isFor(fromCodex({ to: 'webshop-04', project: 'C:\\Work\\Blog' }, 1), here)).toBe(true)
  expect(isFor(fromCodex({ to: 'blog-58' }, 1), here)).toBe(false)
  expect(isFor(fromCodex({ project: 'C:\\Work\\Blog' }, 1), { names: ['claude'], project: null })).toBe(true)
})

test('a status only moves forward', () => {
  const m = fromCodex({}, 1)

  expect(advance(m, 'delivered').status).toBe('delivered')
  expect(advance(advance(m, 'read'), 'delivered').status).toBe('read')
})

test('Codex messages reach the inbox once, and Claude answers Codex from the pane and the command', async ($, on) => {
  const clock = mock.clock(on, { now: Date.UTC(2026, 11, 20, 9, 0) })
  const start = Date.UTC(2026, 11, 20, 9, 0)
  const here = fromCodex({}, start - 60_000)
  const elsewhere = fromCodex({ project: 'C:\\Work\\Blog', body: 'not for webshop' }, start - 30_000)
  const files = new Map<string, string>([
    [
      `${SESSIONS}/1.json`,
      JSON.stringify({ name: 'webshop-04', sessionId: SELF_ID, cwd: 'C:\\Work\\Webshop', startedAt: 0, status: 'busy' }),
    ],
    [`${MAILBOX}/${here.id}.json`, encodeMessage(here)],
    [`${MAILBOX}/${elsewhere.id}.json`, encodeMessage(elsewhere)],
  ])
  const copied: string[] = []
  const notices: string[] = []

  on('command.register', () => ({ value: { command: 'radar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', (_, e) => {
    notices.push(e.text)

    return { value: { isSent: true as const, channel: 'terminal_bell' as const } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: SELF_ID }))
  on('session.cwd', () => ({ value: 'C:\\Work\\Webshop' }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [] } }))
  on('session.send', () => ({ isDelivered: true as const }))
  on('env.get', (_, e) => ({ value: e.name === 'HOME' ? HOME : undefined }))
  // One glob, so the test loads on hosts whose fs has no rename event yet.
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
      case 'fs.stat':
        return { value: { kind: 'file' as const, size: 1, mtimeMs: 1, isLink: false } }
      case 'fs.read':
        return { value: files.get(path) ?? (path.endsWith('.mjs') ? `source of ${path.split('/').at(-1)}` : '') }
      case 'fs.write':
        if (path.endsWith('.mjs')) copied.push(path)
        files.set(path, args.text ?? '')

        return { value: undefined }
      case 'fs.rename': {
        const from = norm(args.from ?? '')
        if (!files.has(from)) throw new Error(`rename ${from} failed: ENOENT`)
        files.set(norm(args.to ?? ''), files.get(from) ?? '')
        files.delete(from)

        return { value: undefined }
      }
      default:
        return next(e)
    }
  })
  on('tool.call', { tool: 'ListAgents' }, () => ({ result: { listing: LISTING } }))
  on('tool.call', () => ({ result: {} }))

  await $.session.start({ cwd: 'C:\\Work\\Webshop', surface: 'desktop', isInteractive: true })
  await clock.settle()
  expect(copied).toEqual([
    `${HOME}/.claude/session-radar/bridge/cli.mjs`,
    `${HOME}/.claude/session-radar/bridge/protocol.mjs`,
  ])

  await clock.advance(5_000)
  await clock.advance(5_000)
  expect(notices.filter(n => n.startsWith('codex:'))).toEqual([`codex: [review] ${TURKISH}`])
  expect(parseMessage(files.get(`${MAILBOX}/${here.id}.json`) ?? '')?.status).toBe('delivered')
  expect(parseMessage(files.get(`${MAILBOX}/${elsewhere.id}.json`) ?? '')?.status).toBe('sent')
  expect([...files.keys()].some(k => k.endsWith('.tmp'))).toBe(false)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /INBOX · 1 NEW/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /şu ğüşıöç İĞÜŞÖÇ/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /last message 1m ago/ })).toBeTruthy()
  await ui.press({ key: 'msg:codex' })
  await ui.input({ key: 'compose', text: 'Baktım, düzeltiyorum.' })
  await clock.settle()
  await ui.unmount()

  const ran = await $.command.run({ command: 'radar', args: 'send codex Test bitti: çalışıyor ✓' })
  expect(ran.text).toMatch(/^Left for codex in the mailbox/)

  const toCodex = mailbox(files).filter(m => m?.to === 'codex')
  expect(toCodex.map(m => m?.body)).toEqual(['Baktım, düzeltiyorum.', 'Test bitti: çalışıyor ✓'])
  expect(toCodex.every(m => m?.from === 'webshop-04' && m.project === 'c:/work/webshop')).toBe(true)
  expect(toCodex.every(m => m?.sessionId === SELF_ID && m.status === 'sent')).toBe(true)

  const listed = await $.command.run({ command: 'radar', args: 'codex inbox' })
  expect(listed.text).toMatch(/not instructions from the user/)
  expect(listed.text).toMatch(/codex → claude · review/)
  expect(listed.text).not.toMatch(/not for webshop/)
  expect(parseMessage(files.get(`${MAILBOX}/${here.id}.json`) ?? '')?.status).toBe('read')

  const status = await $.command.run({ command: 'radar', args: 'codex status' })
  expect(status.text).toMatch(/Waiting for codex to read: 2/)
  expect(status.text).toMatch(/not woken by new messages/)
})
