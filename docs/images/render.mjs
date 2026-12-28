// Redraws the README images from what the plugin really returns:
//   node docs/images/render.mjs
// Runs scene.tsx in a copy of the plugin, turns each tree into HTML the way the
// VS Code panel does, and captures it with Chrome or Edge (or the browser in CHROME).
import { execFile, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const DOCS = join(ROOT, 'docs')
const PLUGIN_PARTS = ['.claude-plugin/plugin.json', 'hooks', 'bridge', 'types', 'skills']
const BROWSERS = [
  process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
]
const HERO_WIDTH = 1480
const INBOX_WIDTH = 940
const SETTINGS_WIDTH = 1480
const STATUS_WIDTH = 940
const MAX_HEIGHT = 6000
const SCALE = 2
const TIMEOUT_MS = 60_000

// The VS Code panel's own rules (Claude Code 2.1.358) in the Dark Modern theme:
// one text size, gaps in lines and characters, buttons without inner colors.
const THEME = {
  subtle: '#7f7f7f',
  inactive: '#9d9d9d',
  success: '#73c991',
  warning: '#cca700',
  error: '#f85149',
  claude: '#d97757',
}
const STYLE = `body{margin:0;background:#181818;color:#ccc;font:13px/1.4 "Segoe UI",system-ui,sans-serif}
#page{position:relative;overflow:hidden;box-sizing:border-box;padding:40px;overflow-wrap:break-word;
background:radial-gradient(1100px 600px at 88% -10%,#3a2013 0%,transparent 60%),radial-gradient(900px 700px at -10% 110%,#10263f 0%,transparent 60%),#0e0f13}
#page div{min-width:0;box-sizing:border-box}
.rings,.sweep{position:absolute;top:-300px;right:-260px;width:860px;height:860px}
.sweep{border-radius:50%;background:conic-gradient(from 195deg,transparent,#d9592640 60deg,transparent 61deg);
mask:radial-gradient(closest-side,#000 30%,transparent)}
.stage{position:relative;display:flex;flex-direction:column;gap:28px}
.head{display:flex;align-items:center;gap:16px}
.head h1{margin:0;font-size:34px;line-height:1.1;color:#fff;letter-spacing:-.01em}
.head p{margin:4px 0 0;font-size:16px;color:#a9adb8}
.chips{display:flex;flex-wrap:wrap;gap:10px}
.chip{display:flex;align-items:center;gap:8px;border:1px solid #2c2f38;border-radius:999px;padding:5px 14px;background:#16181fcc;font-size:13px;color:#d6d8de}
.chip i{width:8px;height:8px;border-radius:50%}
.columns{display:flex;gap:28px;align-items:flex-start}
.window{flex:1;border:1px solid #2e313a;border-radius:12px;background:#181818;box-shadow:0 30px 60px -20px #000c,0 0 0 1px #0006;overflow:hidden}
.bar{display:flex;align-items:center;gap:7px;padding:9px 14px;background:#20222a;border-bottom:1px solid #2e313a;font-size:12px;color:#8e93a0}
.bar i{width:10px;height:10px;border-radius:50%;background:#3b3f4a}
.bar b{margin-left:8px;font-weight:600;color:#c4c7d0}
.body{padding:14px;display:flex;flex-direction:column;gap:14px}
.notes{width:340px;display:flex;flex-direction:column;gap:14px}
.note{border-left:3px solid;border-radius:6px;padding:12px 16px;background:#16181fd9}
.note h2{margin:0 0 4px;font-size:15px;color:#fff}.note p{margin:0;color:#a9adb8}
.select,.input{display:flex;justify-content:space-between;align-items:center;gap:12px;border:1px solid #3c3c3c;border-radius:4px;background:#232326;padding:2px 9px;color:#ddd;align-self:flex-start;min-width:170px}
.field{display:flex;gap:8px;align-items:center}
.field .dim{align-self:center}
.stack{flex:1;display:flex;flex-direction:column;gap:14px}.stack .window{flex:none}
.button,.dim{white-space:nowrap;font:inherit;border:1px solid #454545;border-radius:4px;padding:0 8px;flex-shrink:0;align-self:flex-start}
.button{background:#0078d4;color:#fff}.dim{background:none;color:#9d9d9d}
.prompt{border:1px solid #3c3c3c;border-radius:6px;padding:11px 12px;color:#7a7a7a;background:#1f1f1f}
.status{margin-top:6px;white-space:pre}
svg{display:block;max-width:100%}`

const escape = value => String(value).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)
const color = name => THEME[name] ?? name
const size = (value, unit) => (typeof value === 'number' ? `${value}${unit}` : value)

const boxCss = p => {
  const direction = p.flexDirection ?? 'row'
  const rules = {
    display: 'flex',
    'flex-direction': direction,
    'flex-wrap': p.flexWrap ?? (direction.startsWith('row') ? 'wrap' : undefined),
    'flex-grow': p.flexGrow,
    'flex-shrink': p.flexShrink,
    'justify-content': p.justifyContent,
    'align-items': p.alignItems,
    'row-gap': size(p.rowGap ?? p.gap, 'lh'),
    'column-gap': size(p.columnGap ?? p.gap, 'ch'),
    width: size(p.width, 'ch'),
    'padding-left': size(p.paddingLeft ?? p.paddingX, 'ch'),
    'padding-right': size(p.paddingRight ?? p.paddingX, 'ch'),
    border: p.borderStyle && `1px solid ${color(p.borderColor ?? '#454545')}`,
    'border-radius': p.borderStyle === 'round' ? '6px' : undefined,
    background: p.backgroundColor && color(p.backgroundColor),
  }

  return css(rules)
}

const textCss = p => {
  const isWrapped = p.wrap === undefined || p.wrap === 'wrap'

  return css({
    color: p.color && color(p.color),
    opacity: p.dimColor ? 0.65 : undefined,
    'font-weight': p.bold ? 700 : undefined,
    'white-space': isWrapped ? 'pre-wrap' : 'pre',
    overflow: isWrapped ? undefined : 'hidden',
    'text-overflow': isWrapped ? undefined : 'ellipsis',
  })
}

const css = rules =>
  Object.entries(rules)
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => `${name}:${value}`)
    .join(';')

const words = nodes => (nodes ?? []).map(n => (typeof n === 'object' ? words(n?.children) : n)).join('')

function draw(node, isInline = false) {
  if (node === null || typeof node === 'boolean') return ''
  if (typeof node !== 'object') return escape(node)
  const { type, props = {}, children = [] } = node
  const inside = isText => children.map(child => draw(child, isText)).join('')
  switch (type) {
    case 'Box':
      return `<div style="${boxCss(props)}">${inside(false)}</div>`
    case 'Text': {
      const tag = isInline ? 'span' : 'div'

      return `<${tag} style="${textCss(props)}">${inside(true)}</${tag}>`
    }
    case 'Button':
      return `<span class="${props.dimColor ? 'dim' : 'button'}">${escape(props.label ?? words(children))}</span>`
    case 'Svg':
      return `<div>${props.source}</div>`
    case 'Select':
      return `<div class="select"><span>${escape(props.value)}</span><span>▾</span></div>`
    case 'Input':
      return `<div class="field"><div class="input"><span>${escape(props.value)}</span></div><span class="dim">${escape(props.submitLabel)}</span></div>`
    default:
      throw new Error(`render.mjs cannot draw <${type}> yet`)
  }
}

const RINGS = `<div class="sweep"></div><svg class="rings" viewBox="0 0 860 860" fill="none">
${[110, 210, 310, 410].map(r => `<circle cx="430" cy="430" r="${r}" stroke="#8f8f8a" stroke-opacity=".12"/>`).join('')}
</svg>`

const LOGO = `<svg width="56" height="56" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="none" stroke="#8f8f8a" stroke-opacity=".5" stroke-width="1.2"/><circle cx="12" cy="12" r="6" fill="none" stroke="#8f8f8a" stroke-opacity=".4"/><path d="M12 12L9.15 1.37A11 11 0 0 1 22.63 9.15Z" fill="#d95926" fill-opacity=".8"/><circle cx="12" cy="12" r="1.8" fill="#d95926"/><circle cx="16.4" cy="6.8" r="2" fill="#3987e5"/></svg>`

const stage = body => `${RINGS}<div class="stage">${body}</div>`
const heading = (title, line) => `<div class="head">${LOGO}<div><h1>${title}</h1><p>${line}</p></div></div>`
const chips = list => `<div class="chips">${list.map(([label, hex]) => `<span class="chip"><i style="background:${hex}"></i>${label}</span>`).join('')}</div>`
const frame = (title, body) => `<div class="window"><div class="bar"><i></i><i></i><i></i><b>${title}</b></div><div class="body">${body}</div></div>`
const columns = list => `<div class="columns">${list.join('')}</div>`
const note = (hex, title, line) => `<div class="note" style="border-color:${hex}"><h2>${title}</h2><p>${line}</p></div>`

const keyOf = node => node?.key ?? node?.props?.key ?? ''

/** The pane's children with the given keys, in that order. */
const pick = (pane, keys) =>
  keys.map(key => {
    const found = pane.children.find(child => keyOf(child) === key)
    if (found === undefined) throw new Error(`the scene drew no ${key}`)

    return draw(found)
  }).join('')

const heroHtml = ({ pane }) =>
  stage(
    heading('Session radar', 'Every Claude Code session on your machine, with Codex and Antigravity, in one side pane.') +
      chips([
        ['Live session list', '#3987e5'],
        ['Edit conflict warnings', '#fab219'],
        ['Messages that wake agents', '#199e70'],
        ['Large idle sessions stay asleep', '#d95926'],
        ['Usage and spend', '#9085e9'],
      ]) +
      columns([
        frame('Overview', pane.children.slice(0, 2).map(child => draw(child)).join('') + pick(pane, ['card:alerts', 'card:self', 'card:overview'])),
        frame('Sessions and inbox', pick(pane, ['card:sessions', 'card:inbox'])),
        `<div class="stack">${[
          frame('Spend, tokens, tools', pick(pane, ['card:spend', 'card:tokens', 'card:tools'])),
          note('#fab219', 'Two sessions, one file', 'The pane warns you, and the second agent is told before it overwrites anything.'),
          note('#d95926', 'Sleeping stays asleep', 'A large session idle for an hour is not woken. The message waits for you.'),
          note('#c28a00', 'Set it in the pane', 'Every limit and switch is on the Settings tab, with a reset to the defaults.'),
        ].join('')}</div>`,
      ]),
  )

const inboxHtml = ({ inbox }) =>
  stage(
    heading('One inbox for every agent', 'Claude Code sessions, Codex and Antigravity, one conversation each.') +
      columns([
        frame('Inbox', draw(inbox)),
        `<div class="notes">${[
          note('#3987e5', 'Both sides of a thread', 'Open a conversation to read it in full and reply without leaving the pane.'),
          note('#199e70', 'A message wakes its agent', 'Codex and Antigravity start on it in their own conversation. No server, no network.'),
          note('#d95926', 'Unless the session is asleep', 'A large session idle for an hour is not woken. The message waits and you are still notified.'),
        ].join('')}</div>`,
      ]),
  )

const settingsHtml = ({ settings }) =>
  stage(
    heading('Set it up in the pane', 'Every limit and switch on the Settings tab, saved where /config keeps them.') +
      columns([
        frame('Settings', settings.children.slice(0, 2).map(child => draw(child)).join('') + pick(settings, ['card:settings-waking'])),
        frame('Settings', pick(settings, ['card:settings-notices'])),
        frame('Settings', pick(settings, ['card:settings-display', 'settings:footer'])),
      ]),
  )

const statusHtml = ({ statusline }) =>
  stage(
    frame(
      'Status line',
      `<div class="prompt">Ask Claude to edit, review or explain…</div><div class="status"><b>session-radar plugin</b> ${escape(statusline)}</div>`,
    ),
  )

const page = (body, width) =>
  `<!doctype html><meta charset="utf-8"><style>${STYLE}</style><div id="page" style="width:${width}px">${body}</div>
<script>document.documentElement.dataset.height=Math.ceil(document.getElementById('page').getBoundingClientRect().height)</script>`

const LIMITS = { encoding: 'utf8', timeout: TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 }
const runBrowser = promisify(execFile)

function playScene(work) {
  const copy = join(work, 'plugin')
  for (const part of PLUGIN_PARTS) cpSync(join(ROOT, part), join(copy, part), { recursive: true })
  mkdirSync(join(copy, 'tests'))
  cpSync(join(DOCS, 'images/scene.tsx'), join(copy, 'tests/scene.test.tsx'))
  // A shell finds claude whether it is an .exe or npm's .cmd; the arguments are fixed.
  const ran = spawnSync('claude plugin test .', { ...LIMITS, cwd: copy, shell: true })
  if (ran.error) throw ran.error
  const output = `${ran.stdout}\n${ran.stderr}`
  if (ran.status !== 0) throw new Error(`the scene failed:\n${output.slice(0, 2000)}`)
  const found = Object.fromEntries([...output.matchAll(/SCENE (\w+) (.+)/g)].map(m => [m[1], JSON.parse(m[2])]))
  if (!found.pane || !found.inbox || !found.settings || !found.statusline) throw new Error(`the scene printed no tree:\n${output.slice(0, 2000)}`)

  return found
}

async function capture(browser, work, name, html, width) {
  const file = join(work, `${name}.html`)
  const target = join(DOCS, `${name}.png`)
  writeFileSync(file, html)
  const flags = ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--user-data-dir=${join(work, `profile-${name}`)}`]
  const url = pathToFileURL(file).href
  const dom = await runBrowser(browser, [...flags, `--window-size=${width},${MAX_HEIGHT}`, '--dump-dom', url], LIMITS)
  const height = Number(/data-height="(\d+)"/.exec(dom.stdout)?.[1])
  if (!height) throw new Error(`could not measure ${name}`)
  await runBrowser(
    browser,
    [...flags, `--force-device-scale-factor=${SCALE}`, `--window-size=${width},${height}`, `--screenshot=${target}`, url],
    LIMITS,
  )
  console.log(`docs/${name}.png  ${width * SCALE}x${height * SCALE}  ${Math.round(statSync(target).size / 1024)} KB`)
}

const browser = BROWSERS.find(path => path && existsSync(path))
if (browser === undefined) throw new Error('Chrome or Edge was not found; set CHROME to its path')
const work = mkdtempSync(join(tmpdir(), 'session-radar-images-'))
try {
  const scene = playScene(work)
  const images = [
    ['pane', heroHtml, HERO_WIDTH],
    ['inbox', inboxHtml, INBOX_WIDTH],
    ['settings', settingsHtml, SETTINGS_WIDTH],
    ['statusline', statusHtml, STATUS_WIDTH],
  ]
  await Promise.all(images.map(([name, html, width]) => capture(browser, work, name, page(html(scene), width), width)))
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
