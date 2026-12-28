// Which files a shell command may have written, from its text alone. The caller
// confirms each by its modification time, so a file counts only when the
// command both names it and it changed while the command ran.

export const SHELL_TOOLS = new Set(['Bash', 'PowerShell'])

const CANDIDATES_MAX = 40
// Redirects (not 2>&1 or >/dev/null), in-place editors, moves, copies, and the
// write calls of a script passed inline.
const WRITES =
  /(?<![0-9&])>{1,2}(?!\s*(?:&|\/dev\/null|nul\b|\$null))|\b(?:tee|mv|cp|patch)\b|\bsed\s+(?:-\w+\s+)*-\w*i|\b(?:Set-Content|Add-Content|Out-File|Move-Item|Copy-Item)\b|write|open\(/i
const REMOVES = /\b(?:rm|rmdir|mv|del|erase|move|ren|rename|unlink|git|Remove-Item|Move-Item|Rename-Item)\b/i
const FILE_NAME = /[\w~@.\-/\\:]*[\w\-]\.[A-Za-z][A-Za-z0-9]{0,7}\b/g
const CHANGE_DIR = /\bcd\s+(?:"([^"]+)"|'([^']+)'|([^\s;&|]+))/g
const DRIVE_MOUNT = /^\/([a-z])\//i
const ABSOLUTE = /^(?:[A-Za-z]:\/|\/)/

const toHostPath = (path: string): string => path.replace(/\\/g, '/').replace(DRIVE_MOUNT, '$1:/')

/** Whether a command may delete or move files, so one missing after it is its own doing. */
export const mayRemove = (command: string): boolean => REMOVES.test(command)

export const writtenCandidates = (command: string, cwd: string): string[] => {
  if (!WRITES.test(command)) return []
  const bases = [...command.matchAll(CHANGE_DIR)]
    .map(m => toHostPath(m[1] ?? m[2] ?? m[3] ?? ''))
    .concat(toHostPath(cwd))
  const named = new Set([...command.matchAll(FILE_NAME)].map(m => toHostPath(m[0])))
  const paths = [...named].flatMap(name =>
    ABSOLUTE.test(name) ? [name] : bases.map(base => `${base.replace(/\/+$/, '')}/${name.replace(/^\.\//, '')}`),
  )

  return [...new Set(paths)].slice(0, CANDIDATES_MAX)
}
