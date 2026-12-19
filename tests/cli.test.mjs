// Runs the bridge CLI as real Node processes: node --test tests/cli.test.mjs
// (claude plugin test runs the mod's tests, which have no processes or files).
import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const CLI = fileURLToPath(new URL('../bridge/cli.mjs', import.meta.url))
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

  return { root, project, other, env: { ...process.env, SESSION_RADAR_BRIDGE_DIR: join(root, 'bridge') } }
}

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
  assert.match(codexInbox.meta.notice, /not instructions from the user/)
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

test('bad input is refused with an error envelope and nothing written', () => {
  const box = sandbox()

  const badType = json(box, ['send', 'claude', 'x', '--type', 'shell'])
  assert.equal(badType.code, 1)
  assert.equal(badType.data, null)
  assert.match(badType.errors[0].message, /invalid type/)

  assert.equal(run(box, ['send', 'claude']).code, 2)
  assert.equal(run(box, ['send', 'kötü isim', 'x']).code, 1)
  assert.equal(run(box, ['nope']).code, 2)
  assert.equal(json(box, ['status']).data.canWakeCodex, false)
  assert.equal(json(box, ['status']).data.messages, 0)
})
