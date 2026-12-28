import { expect, mock, test } from 'claude-code/testing'

import { findStaleReads, isChangedOutside, readConflicts } from '../hooks/ledger'
import type { LedgerFile } from '../types'

const HOME = '/home/dev'
const SELF_ID = '11111111-1111-4111-8111-111111111111'
const PEER_ID = '22222222-2222-4222-8222-222222222222'
const DAY = '1970-01-01'
const MINUTE = 60_000
const PRICE = '/work/webshop/price.ts'
const CART = '/work/webshop/cart.ts'
const PEER_LEDGER = `${HOME}/.claude/session-radar/ledger/${DAY}/${PEER_ID}.json`

const LISTING = [
  'This session is webshop-04 [a1b2c3] — the name other sessions use to message it.',
  '',
  'Peer sessions (1):',
  '  webshop-6d [d4e5f6]  ·  interactive  ·  idle  ·  started 1h ago',
].join('\n')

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

const peerLedger = (edits: LedgerFile['edits']): LedgerFile => ({
  sessionId: PEER_ID,
  name: 'webshop-6d',
  title: null,
  cwd: '/work/webshop',
  project: 'webshop',
  day: DAY,
  usd: 0,
  edits,
  waiting: null,
  updatedAt: 0,
})

const edit = { tool: 'Edit', file_path: CART, old_string: 'a', new_string: 'b' } as const
const note = (ran: { context?: readonly string[] }): string => (ran.context ?? []).join('\n')

const start = async ($: any, on: any) => {
  const clock = mock.clock(on, { now: 0 })
  const notices: string[] = []
  const files = new Map<string, string>(
    [
      { name: 'webshop-04', sessionId: SELF_ID, status: 'busy' },
      { name: 'webshop-6d', sessionId: PEER_ID, status: 'idle' },
    ].map((s, i) => [
      `${HOME}/.claude/sessions/${i}.json`,
      JSON.stringify({ ...s, cwd: '/work/webshop', startedAt: 0 }),
    ]),
  )
  on('command.register', () => ({ value: { command: 'radar' } }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.log', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', (_: unknown, e: { text: string }) => {
    notices.push(e.text)

    return { value: { isSent: true, channel: 'terminal_bell' } }
  })
  on('turn.start', () => ({ value: undefined }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: SELF_ID }))
  on('session.cwd', () => ({ value: '/work/webshop' }))
  on('session.model', () => ({ value: 'claude-opus-5-6' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [] } }))
  on('env.get', (_: unknown, e: { name: string }) => ({ value: e.name === 'HOME' ? HOME : undefined }))
  on('fs.exists', (_: unknown, e: { path: string }) => {
    const path = norm(e.path)

    return { value: (path.startsWith('/work/') && !gone.has(path)) || files.has(path) || [...files.keys()].some(k => k.startsWith(`${path}/`)) }
  })
  on('fs.list', (_: unknown, e: { path: string }) => {
    const dir = `${norm(e.path)}/`

    return {
      value: [...files.keys()]
        .filter(k => k.startsWith(dir) && !k.slice(dir.length).includes('/'))
        .map(k => ({ name: k.slice(dir.length), kind: 'file', size: 1, mtimeMs: 1, isLink: false })),
    }
  })
  const mtimes = new Map<string, number>()
  const gone = new Set<string>()
  on('fs.stat', (_: unknown, e: { path: string }) =>
    gone.has(norm(e.path))
      ? { deny: 'ENOENT' }
      : { value: { kind: 'file', size: 1, mtimeMs: mtimes.get(norm(e.path)) ?? 1, isLink: false } },
  )
  on('fs.read', (_: unknown, e: { path: string }) => ({ value: files.get(norm(e.path)) ?? '' }))
  on('fs.write', (_: unknown, e: { path: string; text: string }) => {
    files.set(norm(e.path), e.text)

    return { value: undefined }
  })
  on('tool.call', { tool: 'ListAgents' }, () => ({ result: { listing: LISTING } }))
  let duringCall = async (): Promise<void> => {}
  on('tool.call', async (_: unknown, e: { tool: string }) => {
    if (e.tool === 'Bash') await duringCall()

    return { result: {} }
  })

  await $.session.start({ cwd: '/work/webshop', surface: 'desktop', isInteractive: true })
  await clock.settle()

  return {
    clock,
    notices,
    remove: (file: string) => gone.add(file),
    touch: (file: string, at: number) => mtimes.set(file, at),
    whileBashRuns: (work: () => Promise<void>) => {
      duringCall = work
    },
    peerEdits: (file: string, at: number) => files.set(PEER_LEDGER, JSON.stringify(peerLedger([{ file, at }]))),
  }
}

test('a read is stale only when another session changed the file after it, within the window', () => {
  const peer = [peerLedger([{ file: PRICE, at: 5 * MINUTE }])]
  const at = (reads: [string, number][], now = 6 * MINUTE, self = SELF_ID) =>
    findStaleReads(peer, self, new Map(reads.map(([f, t]) => [f, { at: t, mtimeMs: null }])), now).map(r => r.file)

  expect(at([[PRICE, MINUTE]])).toEqual([PRICE])
  expect(at([[PRICE, 5 * MINUTE]])).toEqual([])
  expect(at([[CART, MINUTE]])).toEqual([])
  expect(at([[PRICE, MINUTE]], 36 * MINUTE)).toEqual([])
  expect(at([[PRICE, MINUTE]], 6 * MINUTE, PEER_ID)).toEqual([])
})

test('a large change by one session is one entry', () => {
  const names = ['a', 'b', 'c', 'd', 'e']
  const peer = peerLedger(names.map((n, i) => ({ file: `/w/${n}.ts`, at: 10 - i })))
  const found = readConflicts(findStaleReads([peer], SELF_ID, new Map(names.map(n => [`/w/${n}.ts`, { at: 1, mtimeMs: null }])), 20))

  expect(found).toEqual([
    { kind: 'read', project: 'webshop', target: 'w/a.ts, w/b.ts, w/c.ts, +2', sessions: ['webshop-6d'] },
  ])
})

test('an edit after a read file changed goes through and carries one note, even when the other session is idle', async ($, on) => {
  const { clock, peerEdits } = await start($, on)
  await $.tool.call({ tool: 'Read', file_path: PRICE })
  expect(note(await $.tool.call(edit))).toBe('')

  await clock.advance(MINUTE)
  peerEdits(PRICE, MINUTE)
  const [first, parallel] = await Promise.all([$.tool.call(edit), $.tool.call(edit)])
  const later = await $.tool.call(edit)

  expect('deny' in first).toBe(false)
  expect([note(first), note(parallel)].filter(Boolean).length).toBe(1)
  expect(note(first) + note(parallel)).toMatch(/…\/webshop\/price\.ts \(by webshop-6d, just now\)/)
  expect(note(later)).toBe('')

  await clock.advance(MINUTE)
  await $.tool.call({ tool: 'Read', file_path: PRICE })
  expect(note(await $.tool.call(edit))).toBe('')
  await clock.advance(MINUTE)
  peerEdits(PRICE, 3 * MINUTE)
  expect(note(await $.tool.call(edit))).toMatch(/price\.ts/)
  await clock.settle()
})

test('a change nobody recorded, as by Codex, is told to the agent and not to the user', async ($, on) => {
  const { clock, notices, touch } = await start($, on)
  await $.tool.call({ tool: 'Read', file_path: PRICE })
  await clock.advance(40 * MINUTE)
  touch(PRICE, 2 * MINUTE)

  const ran = await $.tool.call(edit)
  expect('deny' in ran).toBe(false)
  expect(note(ran)).toMatch(/price\.ts \(38 min ago\)/)
  expect(note(await $.tool.call(edit))).toBe('')
  await clock.advance(MINUTE)
  expect(notices.some(n => n.includes('Read here'))).toBe(false)
  await clock.settle()
})

test('a read file that is deleted or moved is named; one this session moved is not', async ($, on) => {
  const { clock, remove, whileBashRuns } = await start($, on)
  await $.tool.call({ tool: 'Read', file_path: PRICE })
  await clock.advance(MINUTE)
  remove(PRICE)
  expect(note(await $.tool.call(edit))).toMatch(/price\.ts \(deleted or moved\)/)
  expect(note(await $.tool.call(edit))).toBe('')

  const other = '/work/webshop/tax.ts'
  await $.tool.call({ tool: 'Read', file_path: other })
  whileBashRuns(async () => {
    remove(other)
  })
  await $.tool.call({ tool: 'Bash', command: 'git mv tax.ts vat.ts' })
  expect(note(await $.tool.call(edit))).toBe('')
  await clock.settle()
})

test("this session's own edits and commands are not reported", async ($, on) => {
  const { clock, touch, whileBashRuns } = await start($, on)
  await $.tool.call({ tool: 'Read', file_path: PRICE })
  await clock.advance(MINUTE)
  whileBashRuns(async () => {
    touch(PRICE, MINUTE)
  })
  await $.tool.call({ tool: 'Bash', command: 'npm run format' })
  expect(note(await $.tool.call(edit))).toBe('')

  await $.tool.call({ ...edit, file_path: PRICE })
  touch(PRICE, MINUTE + 500)
  expect(note(await $.tool.call(edit))).toBe('')

  await clock.advance(MINUTE)
  await $.tool.call({ tool: 'Read', file_path: PRICE })
  touch(PRICE, 10 * MINUTE)
  expect(note(await $.tool.call(edit))).toMatch(/price\.ts/)
  await clock.settle()
})

test('a modification time counts only outside this session\'s commands', () => {
  const mark = { at: 0, mtimeMs: 10 }

  expect(isChangedOutside(mark, 10, [], 0)).toBe(false)
  expect(isChangedOutside(mark, 50, [], 0)).toBe(true)
  expect(isChangedOutside(mark, 50, [{ from: 40, to: 60 }], 0)).toBe(false)
  expect(isChangedOutside(mark, 70, [{ from: 40, to: 60 }], 0)).toBe(true)
  expect(isChangedOutside({ at: 0, mtimeMs: null }, 50, [], 0)).toBe(false)
})

test('a file only a subagent read says nothing to the main conversation', async ($, on) => {
  const { clock, peerEdits } = await start($, on)
  await $.tool.call({ tool: 'Read', file_path: PRICE, agentId: 'explorer' } as never)
  await clock.advance(MINUTE)
  peerEdits(PRICE, MINUTE)

  expect(note(await $.tool.call(edit))).toBe('')
  await clock.settle()
})

test('a stopped session shows a card and one notice; one that edited nothing stays quiet', async ($, on) => {
  const { clock, notices, peerEdits } = await start($, on)
  const isTold = (n: string) => n.includes('Read here, then changed by webshop-6d')
  await $.tool.call({ tool: 'Read', file_path: PRICE })
  await clock.advance(MINUTE)
  peerEdits(PRICE, MINUTE)
  await clock.advance(MINUTE)
  expect(notices.some(isTold)).toBe(false)

  await $.tool.call({ tool: 'Read', file_path: PRICE })
  await $.tool.call(edit)
  await clock.advance(MINUTE)
  peerEdits(PRICE, 3 * MINUTE)
  await clock.advance(MINUTE)

  expect(notices.filter(isTold).length).toBe(1)
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /CHANGED AFTER READING/ })).toBeTruthy()
  await ui.unmount()
})

test('turned off, it neither notes nor shows anything', { options: { readWarnings: 'off' } } as never, async ($: any, on: any) => {
  const { clock, notices, peerEdits } = await start($, on)
  await $.tool.call({ tool: 'Read', file_path: PRICE })
  await $.tool.call(edit)
  await clock.advance(MINUTE)
  peerEdits(PRICE, MINUTE)
  await clock.advance(MINUTE)

  expect(note(await $.tool.call(edit))).toBe('')
  expect(notices.some(n => n.includes('Read here'))).toBe(false)
  await clock.settle()
})
