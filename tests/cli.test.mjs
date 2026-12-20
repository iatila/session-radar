// Runs the bridge CLI as real Node processes: node --test tests/cli.test.mjs
// (claude plugin test runs the mod's tests, which have no processes or files).
import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { AGENT_MESSAGE_RULE } from '../bridge/protocol.mjs'

const CLI = fileURLToPath(new URL('../bridge/cli.mjs', import.meta.url))
const FAKE_WAKE = fileURLToPath(new URL('./fixtures/fake-wake.mjs', import.meta.url))
const CODEX_THREAD = '019b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d'
const AGY_CONVERSATION = 'af903c16-6c46-458d-ba30-8ef56d49d3dc'
const AGENT_ENV = /^(CODEX_|ANTIGRAVITY_|SESSION_RADAR_)/
const NOT_RESUMED = `Warning: message was queued, but could not resume thread ${CODEX_THREAD}: start a local daemon`
const TURKISH = 'Merhaba KARAKTERCİ: ğüşıöç İĞÜŞÖÇ — çalışıyor mu?'
const PARALLEL = 25
const roots = []

const sandbox = () => {
  const root = mkdtempSync(join(tmpdir(), 'radar-bridge-'))
  roots.push(root)
  const project = join(root, 'webshop')
  const other = join(root, 'blog')
  mkdirSync(project)
  mkdirSync(other)

  // Hermetic: a test run from inside Codex or Antigravity must not wake the
  // conversation running it, so their variables are dropped and both agents
  // are the fake waker.
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([k]) => !AGENT_ENV.test(k)))
  const waker = JSON.stringify([process.execPath, FAKE_WAKE])
  const wakeLog = join(root, 'wake.log')

  return {
    root,
    project,
    other,
    wakeLog,
    env: {
      ...inherited,
      SESSION_RADAR_BRIDGE_DIR: join(root, 'bridge'),
      SESSION_RADAR_CODEX: waker,
      SESSION_RADAR_AGY: waker,
      FAKE_WAKE_LOG: wakeLog,
    },
  }
}

const calls = box =>
  existsSync(box.wakeLog) ? readFileSync(box.wakeLog, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : []
const isDaemonStart = call => call.argv.slice(0, 3).join(' ') === 'app-server daemon start'
const wakes = box => calls(box).filter(call => !isDaemonStart(call))
const daemonStarts = box => calls(box).filter(isDaemonStart)

const asCodex = box => ({ ...box, env: { ...box.env, CODEX_THREAD_ID: CODEX_THREAD } })
const asAntigravity = box => ({
  ...box,
  env: {
    ...box.env,
    ANTIGRAVITY_CONVERSATION_ID: AGY_CONVERSATION,
    ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:54321',
    ANTIGRAVITY_CSRF_TOKEN: 'csrf-secret-value',
  },
})

after(() => roots.forEach(r => rmSync(r, { recursive: true, force: true })))

const run = (box, args, { cwd = box.project, input } = {}) => {
  const ran = spawnSync(process.execPath, [CLI, ...args], { cwd, env: box.env, input, encoding: 'utf8' })

  return { code: ran.status, out: ran.stdout, err: ran.stderr }
}

const json = (box, args, options) => {
  const ran = run(box, [...args, '--json'], options)
  assert.doesNotMatch(ran.out, /[^\x00-\x7f]/, 'JSON output stays ASCII')

  return { ...JSON.parse(ran.out), code: ran.code }
}

const messageFiles = box => readdirSync(join(box.root, 'bridge', 'messages'))

test('Claude and Codex message each other both ways, with replies and read status', () => {
  const box = sandbox()

  const asked = json(box, ['send', 'codex', 'Cart.ts', 'incelemesi', '--as', 'webshop-04', '--type', 'review'])
  assert.equal(asked.code, 0)
  assert.equal(asked.data.body, 'Cart.ts incelemesi')

  const codexInbox = json(box, ['inbox'])
  assert.equal(codexInbox.data.length, 1)
  assert.equal(codexInbox.data[0].from, 'webshop-04')
  assert.equal(codexInbox.data[0].status, 'read')
  assert.equal(codexInbox.meta.notice, AGENT_MESSAGE_RULE)
  assert.equal(json(box, ['inbox']).data.length, 0, 'read once, not again')

  const replied = json(box, ['send', 'webshop-04', 'Bitti', '--type', 'done', '--reply-to', asked.data.id])
  const claudeInbox = json(box, ['inbox', '--as', 'webshop-04'])
  assert.deepEqual(
    claudeInbox.data.map(m => [m.from, m.type, m.replyTo]),
    [['codex', 'done', asked.data.id]],
  )
  assert.equal(replied.data.id, claudeInbox.data[0].id)

  const fields = Object.keys(JSON.parse(readFileSync(join(box.root, 'bridge', 'messages', messageFiles(box)[0]), 'utf8')))
  assert.deepEqual(fields, ['id', 'from', 'to', 'project', 'sessionId', 'timestamp', 'type', 'body', 'status', 'replyTo'])
})

test('Turkish text survives arguments, standard input, the file and both outputs', () => {
  const box = sandbox()

  assert.equal(run(box, ['send', 'claude', TURKISH]).code, 0)
  assert.equal(run(box, ['send', 'claude', '-'], { input: `${TURKISH}\nikinci satır` }).code, 0)

  const peeked = json(box, ['inbox', '--as', 'claude', '--peek'])
  assert.deepEqual(peeked.data.map(m => m.body), [TURKISH, `${TURKISH}\nikinci satır`])
  assert.equal(peeked.data[0].status, 'sent')

  const onDisk = messageFiles(box).map(n => readFileSync(join(box.root, 'bridge', 'messages', n), 'utf8'))
  assert.ok(onDisk.every(text => text.includes('KARAKTERCİ')), 'stored as UTF-8, not escaped')

  const plain = run(box, ['inbox', '--as', 'claude'])
  assert.ok(plain.out.includes(TURKISH))
})

test('parallel senders each land one whole message, with no temporary files left', async () => {
  const box = sandbox()
  const execAsync = promisify(execFile)

  await Promise.all(
    Array.from({ length: PARALLEL }, (_, i) =>
      execAsync(process.execPath, [CLI, 'send', i % 2 ? 'claude' : 'codex', `eşzamanlı ${i} ğ`], {
        cwd: box.project,
        env: box.env,
      }),
    ),
  )

  const names = messageFiles(box)
  assert.equal(names.length, PARALLEL)
  assert.ok(names.every(n => n.endsWith('.json')))
  assert.equal(new Set(names).size, PARALLEL)

  const bodies = [
    ...json(box, ['inbox', '--as', 'claude']).data,
    ...json(box, ['inbox', '--as', 'codex']).data,
  ].map(m => m.body)
  assert.deepEqual(
    bodies.sort(),
    Array.from({ length: PARALLEL }, (_, i) => `eşzamanlı ${i} ğ`).sort(),
  )
})

test('generic addresses stay in their project, a session name and --all do not', () => {
  const box = sandbox()

  run(box, ['send', 'codex', 'webshop only', '--as', 'webshop-04'])
  run(box, ['send', 'webshop-04', 'direct to the session'], { cwd: box.other })

  assert.equal(json(box, ['inbox', '--peek'], { cwd: box.other }).data.length, 0)
  assert.equal(json(box, ['inbox', '--peek', '--all'], { cwd: box.other }).data.length, 1)
  assert.equal(json(box, ['inbox', '--peek'], { cwd: box.project }).data.length, 1)
  assert.equal(json(box, ['inbox', '--as', 'webshop-04']).data[0].body, 'direct to the session')

  run(box, ['send', 'claude', 'to any Claude here'])
  run(box, ['send', 'webshop-04', 'to the session by name'])
  const both = json(box, ['inbox', '--as', 'webshop-04,claude'])
  assert.deepEqual(both.data.map(m => m.body), ['to any Claude here', 'to the session by name'])
  const signed = json(box, ['send', 'codex', 'hi', '--as', 'webshop-04,claude'])
  assert.equal(signed.data.from, 'webshop-04')
  assert.equal(run(box, ['inbox', '--as', ',']).code, 2)
})

test('a session name with spaces signs and is reached in the form the mailbox carries', () => {
  const box = sandbox()
  const named = 'Codex ve Antigravity canlı'
  const safe = 'Codex-ve-Antigravity-canlı'

  const signed = json(box, ['send', 'codex', 'merhaba', '--as', `${named},claude`])
  assert.equal(signed.code, 0)
  assert.equal(signed.data.from, safe)
  const answer = json(box, ['send', named, 'cevap'], { cwd: box.other })
  assert.equal(answer.data.to, safe)
  assert.deepEqual(json(box, ['inbox', '--as', named]).data.map(m => m.body), ['cevap'])
})

test('a bridge folder given with mixed or trailing separators is used in its plain form', () => {
  const box = sandbox()
  const plain = join(box.root, 'bridge')
  const mixed = { ...box, env: { ...box.env, SESSION_RADAR_BRIDGE_DIR: `${plain}/./` } }

  assert.equal(json(mixed, ['status']).data.bridgeDir, plain)
})

test('bad input is refused with an error envelope and nothing written', () => {
  const box = sandbox()

  const badType = json(box, ['send', 'claude', 'x', '--type', 'shell'])
  assert.equal(badType.code, 1)
  assert.equal(badType.data, null)
  assert.match(badType.errors[0].message, /invalid type/)

  assert.equal(run(box, ['send', 'claude']).code, 2)
  assert.equal(run(box, ['send', '✓ ✓', 'x']).code, 1)
  assert.equal(run(box, ['nope']).code, 2)
  assert.equal(json(box, ['status']).data.live, true)
  assert.equal(json(box, ['status']).data.messages, 0)
  assert.equal(run(box, ['push', '../../etc/passwd']).code, 2)
  assert.equal(json(box, ['push', '20261220-000000000-deadbeef']).code, 1)
})

test('a Codex conversation that ran the CLI is woken by a message, then answers Claude', () => {
  const box = sandbox()
  const codex = asCodex(box)

  const before = json(box, ['send', 'codex', 'Kimse yok mu?', '--as', 'webshop-04'])
  assert.equal(before.meta.live.state, 'mailbox')
  assert.match(before.meta.live.detail, /no codex conversation has run this CLI/)
  assert.equal(wakes(box).length, 0)

  const seen = json(codex, ['inbox'])
  assert.equal(seen.data.length, 1, 'Codex signs and reads as codex by default')
  assert.equal(json(box, ['status']).data.agents[0].thread, CODEX_THREAD)

  const asked = json(box, ['send', 'codex', 'Cart.ts için inceleme ğüş', '--as', 'webshop-04', '--type', 'review'])
  assert.equal(asked.meta.live.state, 'woken')
  assert.equal(asked.meta.live.thread, CODEX_THREAD)
  assert.equal(asked.data.status, 'read')
  const [wake] = wakes(box)
  assert.deepEqual(wake.argv.slice(0, 3), ['queue', '--thread', CODEX_THREAD])
  assert.ok(isDaemonStart(calls(box)[0]), 'Codex\'s daemon is started before the message is queued')
  assert.equal(wake.argv[3], '--message')
  assert.equal(wake.argv.at(-1), '--resume')
  assert.match(wake.argv[4], /^\[session-radar\] review from webshop-04/)
  assert.match(wake.argv[4], /Cart\.ts için inceleme ğüş/)
  assert.ok(wake.argv[4].includes(AGENT_MESSAGE_RULE), 'the woken agent reads the same rule as its instructions')
  assert.match(wake.argv[4], new RegExp(`send webshop-04 "<text>" --type reply --reply-to ${asked.data.id}`))
  assert.equal(json(codex, ['inbox']).data.length, 0, 'not shown twice')

  const answered = json(codex, ['send', 'webshop-04', 'Baktım', '--type', 'reply', '--reply-to', asked.data.id])
  assert.equal(answered.data.from, 'codex')
  assert.equal(answered.meta.live, null, 'Claude sessions get it through the pane')
  assert.equal(wakes(box).length, 1)
})

test('Antigravity is woken through agentapi with its own server address, which status never prints', () => {
  const box = sandbox()
  const agy = asAntigravity(box)

  const hello = json(agy, ['send', 'claude', 'Orkestratör burada'])
  assert.equal(hello.data.from, 'antigravity')
  const status = run(box, ['status', '--json'])
  assert.doesNotMatch(status.out, /csrf-secret-value/)
  assert.match(status.out, new RegExp(AGY_CONVERSATION))

  const task = json(asCodex(box), ['send', 'antigravity', 'Rig raporu hazır', '--type', 'done'])
  assert.equal(task.meta.live.state, 'woken')
  const [wake] = wakes(box)
  assert.deepEqual(wake.argv.slice(0, 3), ['agentapi', 'send-message', AGY_CONVERSATION])
  assert.match(wake.argv[3], /done from codex/)
  assert.equal(wake.lsAddress, '127.0.0.1:54321')
  assert.equal(wake.csrfToken, 'csrf-secret-value')

  const elsewhere = json(box, ['send', 'antigravity', 'başka proje'], { cwd: box.other })
  assert.equal(elsewhere.meta.live.state, 'mailbox', 'only a conversation seen in the same project is woken')
  assert.equal(json(agy, ['send', 'antigravity', 'kendime']).meta.live.state, 'mailbox')
  assert.equal(wakes(box).length, 1)
})

test('a failed wake leaves the message in the mailbox, push retries it, loops and SESSION_RADAR_LIVE=0 stop it', () => {
  const box = sandbox()
  json(asCodex(box), ['status'])

  const failing = { ...box, env: { ...box.env, FAKE_WAKE_EXIT: '1' } }
  const left = json(failing, ['send', 'codex', 'Tekrar dene', '--as', 'webshop-04'])
  assert.equal(left.meta.live.state, 'mailbox')
  assert.equal(left.meta.live.detail, 'thread is gone')
  assert.equal(left.data.status, 'sent')

  const pushed = json(box, ['push', left.data.id])
  assert.equal(pushed.meta.live.state, 'woken')
  assert.equal(pushed.data.status, 'read')
  assert.equal(json(box, ['push', left.data.id]).meta.live.state, 'mailbox', 'pushed once')

  let previous = null
  for (let i = 0; i < 13; i++) {
    const sent = json(box, ['send', 'codex', `ping ${i}`, '--as', 'webshop-04', ...(previous ? ['--reply-to', previous] : [])])
    previous = sent.data.id
    assert.equal(sent.meta.live.state, i < 12 ? 'woken' : 'mailbox', `reply ${i}`)
  }
  assert.match(json(box, ['push', previous]).meta.live.detail, /keep the agents from looping/)

  const notResumed = { ...box, env: { ...box.env, FAKE_WAKE_STDERR: NOT_RESUMED } }
  const queued = json(notResumed, ['send', 'codex', 'sırada', '--as', 'webshop-04'])
  assert.equal(queued.meta.live.state, 'queued')
  assert.match(queued.meta.live.detail, /daemon did not resume it/)
  assert.equal(queued.data.status, 'read', 'in the conversation, so not shown again by inbox')

  const off = { ...box, env: { ...box.env, SESSION_RADAR_LIVE: '0' } }
  assert.match(json(off, ['send', 'codex', 'sessiz', '--as', 'webshop-04']).meta.live.detail, /live delivery is off/)
})

test('with only the IDE extension, Codex is queued, and the failed daemon start is not retried for a day', () => {
  const box = sandbox()
  json(asCodex(box), ['status'])
  const extensionOnly = { ...box, env: { ...box.env, FAKE_DAEMON_EXIT: '1', FAKE_WAKE_STDERR: NOT_RESUMED } }

  const first = json(extensionOnly, ['send', 'codex', 'bir', '--as', 'webshop-04'])
  assert.equal(first.meta.live.state, 'queued')
  assert.match(first.meta.live.detail, /only the Codex CLI or app can start/)
  json(extensionOnly, ['send', 'codex', 'iki', '--as', 'webshop-04'])
  assert.equal(daemonStarts(box).length, 1, 'the answer is kept')
  assert.equal(wakes(box).length, 2)

  const status = json(box, ['status'])
  assert.equal(status.data.codexDaemon.canStart, false)
  assert.match(status.data.codexDaemon.reason, /no complete local package/)
  assert.match(run(box, ['status']).out, /Codex daemon: cannot be started here/)
  assert.deepEqual(
    readdirSync(join(box.root, 'bridge')).filter(n => n.endsWith('.tmp')),
    [],
    'the daemon output file is removed',
  )

  const optedOut = sandbox()
  json(asCodex(optedOut), ['status'])
  json({ ...optedOut, env: { ...optedOut.env, SESSION_RADAR_CODEX_DAEMON: '0' } }, ['send', 'codex', 'üç', '--as', 'webshop-04'])
  assert.equal(daemonStarts(optedOut).length, 0)
  assert.equal(wakes(optedOut).length, 1)
})

test('setup writes the agents\' instructions and the Codex sandbox root once, and --remove restores every file', () => {
  const box = sandbox()
  const home = join(box.root, 'home')
  const codexHome = join(home, '.codex')
  const geminiHome = join(home, '.gemini')
  mkdirSync(codexHome, { recursive: true })
  mkdirSync(geminiHome, { recursive: true })
  const config = 'model = "gpt-6.2-astra"\n[windows]\nsandbox = "unelevated"\n'
  const rules = '# Kurallarım\r\n\r\nTürkçe yaz.\r\n'
  writeFileSync(join(codexHome, 'config.toml'), config)
  writeFileSync(join(geminiHome, 'GEMINI.md'), rules)
  const at = { ...box, env: { ...box.env, HOME: home, USERPROFILE: home } }
  const cli = join(box.root, 'bridge', 'cli.mjs')

  const done = json(at, ['setup'])
  assert.deepEqual(done.data.changes.map(c => c.action), ['created', 'added', 'added'])
  const agentsMd = readFileSync(join(codexHome, 'AGENTS.md'), 'utf8')
  assert.match(agentsMd, /^<!-- session-radar:start -->\n## Messages with other agents/)
  assert.ok(agentsMd.includes(`node "${cli}" inbox --json`))
  assert.ok(agentsMd.includes(AGENT_MESSAGE_RULE))
  const toml = readFileSync(join(codexHome, 'config.toml'), 'utf8')
  assert.ok(toml.startsWith(config))
  assert.ok(toml.includes(`[sandbox_workspace_write]\nwritable_roots = [${JSON.stringify(join(box.root, 'bridge'))}]`))
  const gemini = readFileSync(join(geminiHome, 'GEMINI.md'), 'utf8')
  assert.ok(gemini.startsWith(rules), 'the user\'s own rules stay first and untouched')
  assert.doesNotMatch(gemini.replace(/\r\n/g, ''), /\n/, 'keeps the file\'s CRLF line endings')

  assert.deepEqual(json(at, ['setup']).data.changes.map(c => c.action), ['unchanged', 'unchanged', 'unchanged'])

  const removed = json(at, ['setup', '--remove'])
  assert.deepEqual(removed.data.changes.map(c => c.action), ['removed', 'removed', 'removed'])
  assert.equal(existsSync(join(codexHome, 'AGENTS.md')), false, 'a file setup created goes away')
  assert.equal(readFileSync(join(codexHome, 'config.toml'), 'utf8'), config)
  assert.equal(readFileSync(join(geminiHome, 'GEMINI.md'), 'utf8'), rules)

  writeFileSync(join(codexHome, 'config.toml'), `${config}[sandbox_workspace_write]\nnetwork_access = true\n`)
  const own = json(at, ['setup']).data.changes.find(c => c.file.endsWith('config.toml'))
  assert.equal(own.action, 'skipped', 'a sandbox table of the user\'s own is not edited')
  assert.match(own.reason, /writable_roots/)
  rmSync(geminiHome, { recursive: true })
  assert.match(json(at, ['setup']).data.changes.at(-1).reason, /Antigravity is not installed/)
})
