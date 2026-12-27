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
const PANE_WIDTH = 440
const STATUS_WIDTH = 820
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
#page{padding:14px;box-sizing:border-box;overflow-wrap:break-word}
#page div{min-width:0;box-sizing:border-box}
.button,.dim{white-space:nowrap;font:inherit;border:1px solid #454545;border-radius:4px;padding:0 8px;flex-shrink:0;align-self:flex-start}
.button{background:#0078d4;color:#fff}.dim{background:none;color:#9d9d9d}
.prompt{border:1px solid #3c3c3c;border-radius:6px;padding:11px 12px;color:#7a7a7a}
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
    default:
      throw new Error(`render.mjs cannot draw <${type}> yet`)
  }
}

const statusHtml = line =>
  `<div class="prompt">Ask Claude to edit, review or explain…</div><div class="status"><b>session-radar plugin</b> ${escape(line)}</div>`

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
  if (!found.pane || !found.inbox || !found.statusline) throw new Error(`the scene printed no tree:\n${output.slice(0, 2000)}`)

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
  await Promise.all([
    capture(browser, work, 'pane', page(draw(scene.pane), PANE_WIDTH), PANE_WIDTH),
    capture(browser, work, 'inbox', page(draw(scene.inbox), PANE_WIDTH), PANE_WIDTH),
    capture(browser, work, 'statusline', page(statusHtml(scene.statusline), STATUS_WIDTH), STATUS_WIDTH),
  ])
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
