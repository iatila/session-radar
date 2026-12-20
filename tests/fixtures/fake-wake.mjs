// Stands in for codex and agy in tests/cli.test.mjs: records how it was
// called, writes FAKE_WAKE_STDERR, then exits with FAKE_WAKE_EXIT (or, for
// "app-server daemon start", with FAKE_DAEMON_EXIT).
import { appendFileSync } from 'node:fs'

appendFileSync(
  process.env.FAKE_WAKE_LOG,
  `${JSON.stringify({
    argv: process.argv.slice(2),
    lsAddress: process.env.ANTIGRAVITY_LS_ADDRESS ?? null,
    csrfToken: process.env.ANTIGRAVITY_CSRF_TOKEN ?? null,
  })}\n`,
)
const isDaemonStart = process.argv.slice(2, 5).join(' ') === 'app-server daemon start'
if (isDaemonStart) {
  const code = Number(process.env.FAKE_DAEMON_EXIT ?? 0)
  if (code !== 0) process.stdout.write('Error: this CLI has no complete local package\n')
  process.exit(code)
}
const code = Number(process.env.FAKE_WAKE_EXIT ?? 0)
if (code !== 0) process.stderr.write('thread is gone\n')
if (process.env.FAKE_WAKE_STDERR) process.stderr.write(`${process.env.FAKE_WAKE_STDERR}\n`)
process.exitCode = code
