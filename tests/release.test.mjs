import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const text = path => readFileSync(join(ROOT, path), 'utf8').replace(/\r\n/g, '\n')

const plugin = JSON.parse(text('.claude-plugin/plugin.json'))
const readme = text('README.md')
const mod = text('hooks/register.tsx')

const section = (markdown, heading) => markdown.split(`\n## ${heading}\n`)[1]?.split('\n## ')[0] ?? ''

test('the latest changelog entry is the plugin version, dated and linked', () => {
  const changelog = text('CHANGELOG.md')
  const released = [...changelog.matchAll(/^## \[(\d+\.\d+\.\d+)\] - \d{4}-\d{2}-\d{2}$/gm)].map(m => m[1])

  assert.equal(released[0], plugin.version)
  for (const version of released) {
    assert.ok(changelog.includes(`\n[${version}]: https://`), `no link for ${version} at the end of CHANGELOG.md`)
  }
})

test('every /radar command is in the README table and in the command help', () => {
  const verbs = [...new Set([...mod.matchAll(/\bverb === '(\w+)'/g)].map(m => m[1])), 'codex', 'antigravity']
  const help = mod.split('await $.command.register({')[1]?.split('})')[0] ?? ''
  const commands = section(readme, 'Commands')

  assert.ok(verbs.length > 5)
  for (const verb of verbs) {
    assert.match(commands, new RegExp(`/radar (send )?${verb}\\b`), `README Commands: ${verb}`)
    assert.match(help.split('argumentHint')[0], new RegExp(`\\b${verb}\\b`), `command description: ${verb}`)
    assert.match(help.split('argumentHint')[1], new RegExp(`\\b${verb}\\b`), `argumentHint: ${verb}`)
  }
})

test('every setting is in the README table with its values', () => {
  const rows = section(readme, 'Settings').split('\n')

  for (const setting of Object.values(plugin.userConfig)) {
    const row = rows.find(r => r.startsWith(`| ${setting.title} |`))
    assert.ok(row, `README Settings: ${setting.title}`)
    for (const value of setting.options ?? []) assert.ok(row.includes(`\`${value}\``), `${setting.title}: ${value}`)
    if (setting.type === 'number') assert.ok(row.includes(`${setting.min} to ${setting.max}`), `${setting.title}: range`)
    assert.ok(row.includes(`\`${setting.default}\` (default)`), `${setting.title}: default`)
  }
})

test('the Settings tab and /config declare the same settings', async () => {
  const { SETTINGS } = await import('../hooks/settings.ts')

  assert.deepEqual(Object.keys(plugin.userConfig), Object.keys(SETTINGS))
  for (const [key, setting] of Object.entries(SETTINGS)) {
    const field = plugin.userConfig[key]
    assert.equal(field.title, setting.label, key)
    assert.equal(field.default, setting.default, key)
    if (setting.kind === 'choice') assert.deepEqual(field.options, [...setting.options], key)
    else assert.deepEqual([field.type, field.min, field.max], ['number', setting.min, setting.max], key)
  }
})

test('every language has every text people read, with the same placeholders', async () => {
  const { LOCALES } = await import('../hooks/i18n.ts')
  const { SETTINGS, SETTING_GROUPS } = await import('../hooks/settings.ts')
  const quoted = /(?<![\w.])t\(\s*(?:'((?:[^'\\\n]|\\.)*)'|"([^"\n]*)")/g
  const inCode = [...mod.matchAll(quoted)].map(m => m[1] ?? m[2])
  const inSettings = Object.values(SETTINGS).flatMap(s => [s.label, s.help])
  const read = [...new Set([...inCode, ...inSettings, ...Object.values(SETTING_GROUPS)])]
  const holes = value => (value.match(/\{\w+\}/g) ?? []).sort().join()

  assert.ok(inCode.length > 80)
  for (const [language, texts] of Object.entries(LOCALES)) {
    assert.deepEqual(read.filter(key => !texts[key]?.trim()), [], `${language}: missing`)
    for (const [key, value] of Object.entries(texts)) assert.equal(holes(value), holes(key), `${language}: ${key}`)
    assert.deepEqual(Object.keys(texts), Object.keys(LOCALES.tr), `${language}: keys`)
  }
})

test('every image and file the README links to exists', () => {
  const links = [...readme.matchAll(/(?:src="|\]\()(?!https?:|#)([^")#]+)/g)].map(m => m[1])

  assert.ok(links.length > 3)
  for (const link of links) assert.ok(existsSync(join(ROOT, link)), link)
})

test('BRIDGE.md shows the instructions that setup writes', () => {
  const home = mkdtempSync(join(tmpdir(), 'session-radar-'))
  try {
    const codex = join(home, '.codex')
    const bridge = join(home, 'bridge')
    mkdirSync(codex)
    const ran = spawnSync(process.execPath, [join(ROOT, 'bridge/cli.mjs'), 'setup'], {
      env: { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: codex, SESSION_RADAR_BRIDGE_DIR: bridge },
      encoding: 'utf8',
    })
    assert.equal(ran.status, 0, ran.stderr)
    const written = readFileSync(join(codex, 'AGENTS.md'), 'utf8')
      .replace(/^<!--.*-->\n/gm, '')
      .replaceAll(join(bridge, 'cli.mjs'), '$HOME\\.claude\\session-radar\\bridge\\cli.mjs')
      .trim()
    const shown = /```markdown\n([\s\S]*?)\n```/.exec(text('BRIDGE.md'))?.[1]

    assert.equal(shown, written)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})
