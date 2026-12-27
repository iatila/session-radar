import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import {
  AGENT_MESSAGE_RULE,
  advance,
  chainDepth,
  createMessage,
  detectAgent,
  encodeMessage,
  isFor,
  NAME_PATTERN,
  parseMessage,
  parsePresence,
  pickPresence,
  senderName,
  wakeArgv,
} from '../bridge/protocol.mjs'

const HOME = '/home/dev'
const SELF_ID = '11111111-1111-4111-8111-111111111111'
const PEER_ID = '22222222-2222-4222-8222-222222222222'
const SESSIONS = `${HOME}/.claude/sessions`
const MAILBOX = `${HOME}/.claude/session-radar/bridge/messages`
const AGENTS = `${HOME}/.claude/session-radar/bridge/agents`
const CLI = `${HOME}/.claude/session-radar/bridge/cli.mjs`
const CODEX_THREAD = '019b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d'
const AGY_CONVERSATION = 'af903c16-6c46-458d-ba30-8ef56d49d3dc'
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

test('a session name with spaces or symbols becomes a sender name the mailbox accepts', () => {
  const names = [
    senderName('canli3d-95'),
    senderName('Codex ve Antigravity canlı entegrasyonu'),
    senderName(' /radar: İş, bitti! '),
    senderName(`${'x'.repeat(63)} tail`),
    senderName('ş'.repeat(80)),
  ]

  expect(names).toEqual([
    'canli3d-95',
    'Codex-ve-Antigravity-canlı-entegrasyonu',
    'radar-İş-bitti',
    'x'.repeat(63),
    'ş'.repeat(64),
  ])
  expect(names.every(n => n !== null && NAME_PATTERN.test(n))).toBe(true)
  expect(senderName('✓ ✓')).toBeNull()
})

test('a status only moves forward', () => {
  const m = fromCodex({}, 1)

  expect(advance(m, 'delivered').status).toBe('delivered')
  expect(advance(advance(m, 'read'), 'delivered').status).toBe('read')
})

test('an agent is known from the variables it sets, and a wake goes to its newest conversation here', async () => {
  const env = {
    CODEX_THREAD_ID: CODEX_THREAD,
    ANTIGRAVITY_CONVERSATION_ID: AGY_CONVERSATION,
    ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:1',
    ANTIGRAVITY_CSRF_TOKEN: 't',
  }

  expect(detectAgent(env, ['codex'])).toEqual({ agent: 'codex', thread: CODEX_THREAD, reach: {} })
  expect(detectAgent(env, ['antigravity'])?.reach).toEqual({ ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:1', ANTIGRAVITY_CSRF_TOKEN: 't' })
  expect(detectAgent(env, ['webshop-04', 'claude'])).toBe(null)
  expect(detectAgent({ CODEX_THREAD_ID: '--resume' }, ['codex'])).toBe(null)

  const seen = (thread: string, project: string, seenAt: string) =>
    parsePresence(JSON.stringify({ agent: 'codex', thread, project, seenAt, reach: {} }))
  const records = [
    seen('old-thread', 'c:/work/webshop', '2026-12-20T08:00:00Z'),
    seen('new-thread', 'c:/work/webshop', '2026-12-20T09:00:00Z'),
    seen('blog-thread', 'c:/work/blog', '2026-12-20T10:00:00Z'),
  ].filter(r => r !== null)
  expect(pickPresence(records, 'codex', 'C:\\Work\\Webshop')?.thread).toBe('new-thread')
  expect(pickPresence(records, 'antigravity', 'C:\\Work\\Webshop')).toBe(null)
  expect(parsePresence('{"agent":"shell","thread":"x","project":"p","seenAt":"2026-12-20T08:00:00Z","reach":{}}')).toBe(null)

  expect(wakeArgv('codex', ['codex'], 't1', 'hi')).toEqual(['codex', 'queue', '--thread', 't1', '--message', 'hi', '--resume'])
  expect(wakeArgv('antigravity', ['agy'], 'c1', 'hi')).toEqual(['agy', 'agentapi', 'send-message', 'c1', 'hi'])

  const chain = new Map([
    ['m3', { replyTo: 'm2' }],
    ['m2', { replyTo: 'm1' }],
    ['m1', { replyTo: null }],
  ])
  expect(await chainDepth({ replyTo: 'm3' }, id => chain.get(id) ?? null)).toBe(3)
  expect(await chainDepth({ replyTo: '../m3' }, id => chain.get(id) ?? null)).toBe(0)
})

type Bridge = {
  files: Map<string, string>
  notices: string[]
  prompts: string[]
  runs: string[][]
  copied: string[]
  toasts: string[]
  listing: string
}

// One Claude session, webshop-04, with the host answered from `files`.
function bridgeHost(on: On, files: Map<string, string>): Bridge {
  const host: Bridge = { files, notices: [], prompts: [], runs: [], copied: [], toasts: [], listing: LISTING }

  on('command.register', () => ({ value: { command: 'radar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', (_, e) => {
    host.toasts.push(e.text)

    return { value: undefined }
  })
  on('ui.log', () => ({ value: undefined }))
  on('ui.notify', (_, e) => {
    host.notices.push(e.text)

    return { value: { isSent: true as const, channel: 'terminal_bell' as const } }
  })
  on('prompt.submit', (_, e) => {
    host.prompts.push(e.text)

    return { text: e.text, context: [] }
  })
  on('process.run', (_, e) => {
    host.runs.push([...e.argv])
    if (e.argv[2] === 'setup') {
      const stdout = `session-radar setup:\n  created   ${HOME}/.codex/AGENTS.md\n`

      return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    const id = e.argv[3] ?? ''
    const message = parseMessage(files.get(`${MAILBOX}/${id}.json`) ?? '')
    if (message !== null) files.set(`${MAILBOX}/${id}.json`, encodeMessage(advance(message, 'read')))
    const live = { agent: message?.to ?? null, thread: CODEX_THREAD, state: 'woken', detail: null }

    const stdout = JSON.stringify({ data: message, meta: { live }, errors: [] })

    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: SELF_ID }))
  on('session.cwd', () => ({ value: 'C:\\Work\\Webshop' }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [] } }))
  on('session.send', () => ({ isDelivered: true as const }))
  on('session.receive', (_, e) => ({ text: e.text }))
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
        if (path.endsWith('.mjs')) host.copied.push(path)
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
  on('tool.call', { tool: 'ListAgents' }, () => ({ result: { listing: host.listing } }))
  on('tool.call', () => ({ result: {} }))

  return host
}

const registry = (): [string, string] => [
  `${SESSIONS}/1.json`,
  JSON.stringify({ name: 'webshop-04', sessionId: SELF_ID, cwd: 'C:\\Work\\Webshop', startedAt: 0, status: 'busy' }),
]

const presence = (agent: string, thread: string, project: string): [string, string] => [
  `${AGENTS}/${agent}-${thread}.json`,
  JSON.stringify({ agent, thread, project, seenAt: '2026-12-20T08:55:00.000Z', reach: { ANTIGRAVITY_CSRF_TOKEN: 'never-shown' } }),
]

test('a Codex message wakes this session, Claude answers Codex live from the pane and the command, and agents get tabs', async ($, on) => {
  const clock = mock.clock(on, { now: Date.UTC(2026, 11, 20, 9, 0) })
  const start = Date.UTC(2026, 11, 20, 9, 0)
  const here = fromCodex({}, start - 60_000)
  const elsewhere = fromCodex({ project: 'C:\\Work\\Blog', body: 'not for webshop' }, start - 30_000)
  const host = bridgeHost(
    on,
    new Map<string, string>([
      registry(),
      [`${MAILBOX}/${here.id}.json`, encodeMessage(here)],
      [`${MAILBOX}/${elsewhere.id}.json`, encodeMessage(elsewhere)],
      presence('codex', CODEX_THREAD, 'c:/work/webshop'),
      presence('antigravity', AGY_CONVERSATION, 'c:/work/video'),
    ]),
  )
  const { files } = host

  await $.session.start({ cwd: 'C:\\Work\\Webshop', surface: 'desktop', isInteractive: true })
  await clock.settle()
  expect(host.copied).toEqual([
    `${HOME}/.claude/session-radar/bridge/cli.mjs`,
    `${HOME}/.claude/session-radar/bridge/protocol.mjs`,
  ])

  await clock.advance(5_000)
  await clock.advance(5_000)
  expect(host.notices.filter(n => n.startsWith('codex:'))).toEqual([`codex: [review] ${TURKISH}`])
  expect(host.prompts).toHaveLength(1)
  expect(host.prompts[0]).toMatch(/^\[session-radar\] review from codex/)
  expect(host.prompts[0]).toContain(TURKISH)
  expect(host.prompts[0]).toContain(AGENT_MESSAGE_RULE)
  expect(host.prompts[0]).toContain(`node "${CLI}" send codex "<text>" --type reply --reply-to ${here.id} --as webshop-04,claude --json`)
  expect(parseMessage(files.get(`${MAILBOX}/${here.id}.json`) ?? '')?.status).toBe('read')
  expect(parseMessage(files.get(`${MAILBOX}/${elsewhere.id}.json`) ?? '')?.status).toBe('sent')
  expect([...files.keys()].some(k => k.endsWith('.tmp'))).toBe(false)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /INBOX · 1 NEW/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /şu ğüşıöç İĞÜŞÖÇ/ })).toBeTruthy()
  expect(await ui.find({ key: 'agent:claude' })).toBeTruthy()
  expect(await ui.find({ key: 'agent:antigravity' })).toBeTruthy()
  await ui.press({ key: 'agent:codex' })
  expect(await ui.find({ type: 'Text', text: /live · a message wakes it · last message 1m ago/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /webshop · 019b3c4d · seen 5m ago/ })).toBeTruthy()
  await ui.press({ key: 'msg:codex' })
  await ui.input({ key: 'compose', text: 'Baktım, düzeltiyorum.' })
  await clock.settle()
  await ui.press({ key: 'agent:antigravity' })
  expect(await ui.find({ type: 'Text', text: /mailbox · not seen in this project/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /never-shown/ })).toBeFalsy()
  await ui.unmount()

  const ran = await $.command.run({ command: 'radar', args: 'send codex Test bitti: çalışıyor ✓' })
  expect(ran.text).toMatch(/^Woke codex with the message/)

  const toCodex = [...files.entries()]
    .filter(([k]) => k.startsWith(`${MAILBOX}/`) && k.endsWith('.json'))
    .map(([, v]) => parseMessage(v))
    .filter(m => m?.to === 'codex')
  expect(toCodex.map(m => m?.body)).toEqual(['Baktım, düzeltiyorum.', 'Test bitti: çalışıyor ✓'])
  expect(toCodex.every(m => m?.from === 'webshop-04' && m.project === 'c:/work/webshop')).toBe(true)
  expect(toCodex.every(m => m?.sessionId === SELF_ID && m.status === 'read')).toBe(true)
  expect(host.runs).toEqual(toCodex.map(m => ['node', CLI, 'push', m?.id ?? '', '--json']))

  const listed = await $.command.run({ command: 'radar', args: 'codex inbox' })
  expect(listed.text).toContain(AGENT_MESSAGE_RULE)
  expect(listed.text).toMatch(/codex → claude · review/)
  expect(listed.text).not.toMatch(/not for webshop/)

  const status = await $.command.run({ command: 'radar', args: 'codex status' })
  expect(status.text).toMatch(/Waiting for codex to read in this project: 0/)
  expect(status.text).toMatch(new RegExp(`A message wakes codex conversation ${CODEX_THREAD}`))
  const agy = await $.command.run({ command: 'radar', args: 'antigravity status' })
  expect(agy.text).toMatch(/No antigravity conversation has run the CLI in this project yet/)
})

test('a message found when the session opens wakes it only if it is under 30 minutes old; /radar setup runs the CLI', async ($, on) => {
  const clock = mock.clock(on, { now: Date.UTC(2026, 11, 21, 9, 0) })
  const overnight = fromCodex({ body: 'Gece bitti' }, Date.UTC(2026, 11, 21, 2, 10))
  const fresh = fromCodex({ body: 'Az önce bitti' }, Date.UTC(2026, 11, 21, 8, 50))
  const host = bridgeHost(
    on,
    new Map<string, string>([
      registry(),
      [`${MAILBOX}/${overnight.id}.json`, encodeMessage(overnight)],
      [`${MAILBOX}/${fresh.id}.json`, encodeMessage(fresh)],
    ]),
  )

  await $.session.start({ cwd: 'C:\\Work\\Webshop', surface: 'terminal', isInteractive: true })
  await clock.settle()
  await clock.advance(5_000)
  await clock.advance(5_000)
  expect(host.notices.filter(n => n.startsWith('codex:'))).toHaveLength(2)
  expect(host.prompts).toHaveLength(1)
  expect(host.prompts[0]).toContain('Az önce bitti')
  expect(parseMessage(host.files.get(`${MAILBOX}/${overnight.id}.json`) ?? '')?.status).toBe('delivered')
  expect(parseMessage(host.files.get(`${MAILBOX}/${fresh.id}.json`) ?? '')?.status).toBe('read')

  const set = await $.command.run({ command: 'radar', args: 'setup' })
  expect(set.text).toMatch(/created\s+.*AGENTS\.md/)
  const undo = await $.command.run({ command: 'radar', args: 'setup remove' })
  expect(undo.text).toMatch(/session-radar setup/)
  expect(host.runs).toEqual([
    ['node', CLI, 'setup'],
    ['node', CLI, 'setup', '--remove'],
  ])
})

test('with live delivery off, messages wait in the mailbox and nothing is woken', { options: { liveDelivery: 'off' } }, async ($, on) => {
  const clock = mock.clock(on, { now: Date.UTC(2026, 11, 20, 9, 0) })
  const here = fromCodex({}, Date.UTC(2026, 11, 20, 8, 59))
  const host = bridgeHost(
    on,
    new Map<string, string>([registry(), [`${MAILBOX}/${here.id}.json`, encodeMessage(here)], presence('codex', CODEX_THREAD, 'c:/work/webshop')]),
  )

  await $.session.start({ cwd: 'C:\\Work\\Webshop', surface: 'terminal', isInteractive: true })
  await clock.settle()
  await clock.advance(5_000)
  await clock.advance(5_000)
  expect(host.notices.filter(n => n.startsWith('codex:'))).toHaveLength(1)
  expect(parseMessage(host.files.get(`${MAILBOX}/${here.id}.json`) ?? '')?.status).toBe('delivered')

  const ran = await $.command.run({ command: 'radar', args: 'send codex sessiz' })
  expect(ran.text).toMatch(/^Left for codex in the mailbox/)
  const status = await $.command.run({ command: 'radar', args: 'codex status' })
  expect(status.text).toMatch(/Live delivery is off/)
  expect(host.prompts).toEqual([])
  expect(host.runs).toEqual([])
})

test('a session titled with spaces sends, reads and is woken under a name the mailbox accepts', async ($, on) => {
  const titled = 'Codex ve Antigravity canlı entegrasyonu'
  const safe = 'Codex-ve-Antigravity-canlı-entegrasyonu'
  const clock = mock.clock(on, { now: Date.UTC(2026, 11, 20, 9, 0) })
  const toMe = fromCodex({ to: safe, project: 'C:\\Work\\Blog', body: 'sana özel' }, Date.UTC(2026, 11, 20, 8, 59))
  const host = bridgeHost(
    on,
    new Map<string, string>([
      [`${SESSIONS}/1.json`, JSON.stringify({ name: titled, sessionId: SELF_ID, cwd: 'C:\\Work\\Webshop', startedAt: 0, status: 'busy' })],
      [`${MAILBOX}/${toMe.id}.json`, encodeMessage(toMe)],
      presence('codex', CODEX_THREAD, 'c:/work/webshop'),
    ]),
  )

  await $.session.start({ cwd: 'C:\\Work\\Webshop', surface: 'terminal', isInteractive: true })
  await clock.settle()
  await clock.advance(5_000)
  await clock.advance(5_000)
  expect(host.prompts).toHaveLength(1)
  expect(host.prompts[0]).toContain('sana özel')
  expect(host.prompts[0]).toContain(`--as ${safe},claude --json`)

  const ran = await $.command.run({ command: 'radar', args: 'send codex merhaba' })
  expect(ran.text).toMatch(/^Woke codex with the message/)
  expect(mailbox(host.files).find(m => m?.to === 'codex')?.from).toBe(safe)
})

const OPEN = { cwd: 'C:\\Work\\Webshop', surface: 'desktop', isInteractive: true } as const
const NOON = Date.UTC(2026, 11, 27, 12, 0)

const stored = (...messages: ReturnType<typeof createMessage>[]) =>
  messages.map((m): [string, string] => [`${MAILBOX}/${m.id}.json`, encodeMessage(m)])

const withStatus = (m: ReturnType<typeof createMessage>, status: 'delivered' | 'read') => advance(m, status)

test('a conversation opens with both sides, whole on demand, and answers in place', async ($, on) => {
  const clock = mock.clock(on, { now: NOON })
  const long = `Uzun rapor: ${'ğüşıöç '.repeat(200)}SON`
  const older = Array.from({ length: 8 }, (_, i) =>
    withStatus(fromCodex({ to: 'webshop-04', body: `eski ${i}` }, NOON - (60 - i) * 60_000), 'read'),
  )
  const mine = createMessage(
    { from: 'webshop-04', to: 'codex', project: 'c:/work/webshop', body: 'Sepete bakar mısın?' },
    NOON - 20 * 60_000,
    `mine${RANDOM}`,
  )
  const fresh = fromCodex({ to: 'webshop-04', body: long }, NOON - 60_000)
  const host = bridgeHost(
    on,
    new Map<string, string>([
      registry(),
      ...stored(...older, withStatus(mine, 'read'), fresh),
      presence('codex', CODEX_THREAD, 'c:/work/webshop'),
    ]),
  )
  await $.session.start(OPEN)
  await clock.settle()
  await clock.advance(5_000)
  await clock.advance(5_000)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /INBOX · 1 NEW/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /Sepete bakar/ })).toBeFalsy()

  await ui.press({ key: 'open:codex' })
  expect(await ui.find({ type: 'Text', text: /INBOX · 1 NEW/ })).toBeFalsy()
  expect(await ui.find({ type: 'Text', text: /Sepete bakar mısın\?/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /this session/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /eski 0/ })).toBeFalsy()
  await ui.press({ key: 'inbox:earlier' })
  expect(await ui.find({ type: 'Text', text: /eski 0/ })).toBeTruthy()

  expect(await ui.find({ type: 'Text', text: /SON$/ })).toBeFalsy()
  await ui.press({ key: `whole:${fresh.id}` })
  expect(await ui.find({ type: 'Text', text: /SON$/ })).toBeTruthy()
  await ui.press({ key: `whole:${fresh.id}` })
  expect(await ui.find({ type: 'Text', text: /SON$/ })).toBeFalsy()

  await ui.press({ key: 'reply:codex' })
  await ui.input({ key: 'compose', text: 'Okudum, teşekkürler.' })
  await clock.settle()
  expect(await ui.find({ type: 'Text', text: /Okudum, teşekkürler\./ })).toBeTruthy()
  expect(await ui.find({ key: 'compose' })).toBeFalsy()
  await clock.advance(5_000)
  await clock.advance(5_000)
  expect(await ui.findAll({ type: 'Text', text: /^Okudum, teşekkürler\.$/ })).toHaveLength(1)
  await ui.unmount()
  expect(mailbox(host.files).filter(m => m?.body === 'Okudum, teşekkürler.')).toHaveLength(1)
})

test('a message left while no session was open is still new after a later one was read', async ($, on) => {
  const clock = mock.clock(on, { now: NOON })
  const host = bridgeHost(on, new Map<string, string>([registry()]))
  await $.session.start(OPEN)
  await clock.settle()

  const add = (m: ReturnType<typeof createMessage>) => host.files.set(...(stored(m)[0] as [string, string]))
  add(fromCodex({ body: 'yeni olan' }, NOON))
  await clock.advance(5_000)
  await clock.advance(5_000)
  await $.command.run({ command: 'radar', args: 'inbox' })
  add(fromCodex({ body: 'geç gelen' }, NOON - 3 * 3_600_000))
  await clock.advance(5_000)

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /INBOX · 1 NEW/ })).toBeTruthy()
  await ui.unmount()
})

test('/radar inbox prints every unread message it marks read, and reading one agent leaves the others unread', async ($, on) => {
  const clock = mock.clock(on, { now: NOON })
  const many = Array.from({ length: 7 }, (_, i) => fromCodex({ body: `iş ${i}` }, NOON - (10 - i) * 60_000))
  const agy = createMessage(
    { from: 'antigravity', to: 'claude', project: 'c:/work/webshop', body: 'ekran hazır' },
    NOON - 30 * 60_000,
    `agy1${RANDOM}`,
  )
  bridgeHost(on, new Map<string, string>([registry(), ...stored(agy, ...many)]))
  await $.session.start(OPEN)
  await clock.settle()
  await clock.advance(5_000)
  await clock.advance(5_000)

  const codex = await $.command.run({ command: 'radar', args: 'codex inbox' })
  for (const m of many) expect(codex.text).toContain(m.body)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /INBOX · 1 NEW/ })).toBeTruthy()
  const all = await $.command.run({ command: 'radar', args: 'inbox' })
  expect(all.text).toContain('ekran hazır')
  expect(all.text).toContain('[review] iş 0')
  expect(await ui.find({ type: 'Text', text: /INBOX · 1 NEW/ })).toBeFalsy()
  await ui.unmount()
})

test('an answer sent to the name before a rename still arrives', async ($, on) => {
  const clock = mock.clock(on, { now: NOON })
  const host = bridgeHost(on, new Map<string, string>([registry()]))
  await $.session.start(OPEN)
  await clock.settle()
  await clock.advance(5_000)

  host.listing = LISTING.replace('webshop-04', 'webshop-47')
  host.files.set(registry()[0], registry()[1].replace('webshop-04', 'webshop-47'))
  await $.command.run({ command: 'radar', args: 'peers' })
  const late = fromCodex({ to: 'webshop-04', project: 'C:\\Work\\Blog', body: 'eski ada cevap' }, NOON)
  host.files.set(...(stored(late)[0] as [string, string]))
  await clock.advance(5_000)
  await clock.advance(5_000)

  expect(host.prompts).toHaveLength(1)
  expect(host.prompts[0]).toContain('eski ada cevap')
  expect(host.prompts[0]).toContain('--as webshop-47,claude')
})

test('a peer session is one conversation: its message notifies, the answer joins it, and a note to "claude" does not come back', async ($, on) => {
  const clock = mock.clock(on, { now: NOON })
  const own = createMessage(
    { from: 'webshop-04', to: 'claude', project: 'c:/work/webshop', body: 'herkese not' },
    NOON - 60_000,
    `own1${RANDOM}`,
  )
  const host = bridgeHost(on, new Map<string, string>([registry(), ...stored(own)]))
  host.listing = `${LISTING.replace('(0)', '(1)')}\n  webshop-6d [d4e5f6]  ·  interactive  ·  busy  ·  started 1h ago`
  host.files.set(
    `${SESSIONS}/2.json`,
    JSON.stringify({ name: 'webshop-6d', sessionId: PEER_ID, cwd: 'C:\\Work\\Webshop', startedAt: 0, status: 'busy' }),
  )
  host.files.set(
    `${HOME}/.claude/session-radar/ledger/2026-12-27/${PEER_ID}.json`,
    JSON.stringify({ sessionId: PEER_ID, day: '2026-12-27', usd: 0, project: 'webshop', cwd: 'C:\\Work\\Webshop', title: 'Sepet ekranı', edits: [] }),
  )
  await $.session.start(OPEN)
  await clock.settle()
  await clock.advance(5_000)
  await clock.advance(5_000)
  expect(host.prompts).toEqual([])
  expect(parseMessage(host.files.get(`${MAILBOX}/${own.id}.json`) ?? '')?.status).toBe('sent')

  await $.session.receive({
    origin: { kind: 'peer' },
    text: '<cross-session-message from="uds:x" from-name="webshop-6d">Sepet bitti.</cross-session-message>',
  })
  await clock.settle()
  expect(host.notices).toContain('webshop-6d: Sepet bitti.')
  expect(host.toasts.filter(t => t.includes('Sepet bitti.'))).toHaveLength(1)

  await $.session.send({ to: 'uds:x', text: 'Eline sağlık.', origin: { kind: 'model' } })
  await $.session.send({ to: 'some-subagent', text: 'devam et', origin: { kind: 'model' } })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ key: 'open:webshop-6d' }))?.text).toMatch(/Sepet ekranı ● 1 new/)
  await ui.press({ key: 'open:webshop-6d' })
  expect(await ui.find({ type: 'Text', text: /Sepet bitti\./ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /Eline sağlık\./ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /devam et/ })).toBeFalsy()
  await ui.unmount()
})

test('only the open tab, unread conversations and Reply are filled buttons, and a name equal to the title shows once', async ($, on) => {
  const clock = mock.clock(on, { now: NOON })
  const host = bridgeHost(on, new Map<string, string>([registry(), ...stored(fromCodex({ body: 'bitti' }, NOON - 60_000))]))
  host.listing = `${LISTING.replace('(0)', '(1)')}\n  kedo [d4e5f6]  ·  interactive  ·  busy  ·  started 1h ago`
  host.files.set(
    `${SESSIONS}/2.json`,
    JSON.stringify({ name: 'kedo', sessionId: PEER_ID, cwd: 'C:\\Work\\Webshop', startedAt: 0, status: 'busy' }),
  )
  host.files.set(
    `${HOME}/.claude/session-radar/ledger/2026-12-27/${PEER_ID}.json`,
    JSON.stringify({ sessionId: PEER_ID, day: '2026-12-27', usd: 0, project: 'webshop', cwd: 'C:\\Work\\Webshop', title: 'kedo', edits: [] }),
  )
  await $.session.start(OPEN)
  await clock.settle()
  await clock.advance(5_000)
  await clock.advance(5_000)

  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  const filled = async () =>
    (await ui.findAll({ type: 'Button' })).filter(b => b.props.dimColor !== true).map(b => b.key)
  expect(await filled()).toEqual(['tab:all', 'agent:claude', 'open:codex'])
  await ui.press({ key: 'tab:sessions' })
  await ui.press({ key: 'open:codex' })
  expect(await filled()).toEqual(['tab:sessions', 'agent:claude', 'reply:codex'])

  const row = await ui.find({ key: 'peer:d4e5f6' })
  expect(row?.text.match(/kedo/g)).toHaveLength(1)
  await ui.unmount()
})
