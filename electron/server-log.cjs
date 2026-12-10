const fs = require('fs')
const path = require('path')

// What the embedded Next server prints. A packaged Windows app has no
// console, so without this a server that dies while starting leaves nothing
// behind: the app could only say it timed out. The output goes to a log in
// the user-data folder, and the last lines are kept for the error dialog and
// the crash report.

const LOG_DIR = 'logs'
const LOG_FILE = 'server.log'
const PREVIOUS_LOG_FILE = 'server.previous.log'
const MAX_LOG_BYTES = 1024 * 1024
const TAIL_LINES = 40
const MAX_LINE_LENGTH = 400

function getServerLogPaths(userDataDir) {
  const dir = path.join(userDataDir, LOG_DIR)
  return {
    dir,
    file: path.join(dir, LOG_FILE),
    previousFile: path.join(dir, PREVIOUS_LOG_FILE),
  }
}

function rotateIfLarge(paths, maxBytes) {
  try {
    if (fs.statSync(paths.file).size < maxBytes) return
  } catch {
    return
  }
  try {
    fs.rmSync(paths.previousFile, { force: true })
    fs.renameSync(paths.file, paths.previousFile)
  } catch {
    // A locked or unwritable log only means a longer one.
  }
}

/**
 * One log per server start. Writing is best effort: a full disk or a locked
 * file must never keep BladeVault from starting.
 */
function createServerLog(
  userDataDir,
  { maxBytes = MAX_LOG_BYTES, tailLines = TAIL_LINES, header } = {},
) {
  const paths = getServerLogPaths(userDataDir)
  let writable = true
  try {
    fs.mkdirSync(paths.dir, { recursive: true })
    rotateIfLarge(paths, maxBytes)
  } catch {
    writable = false
  }

  const lines = []
  const partial = { stdout: '', stderr: '' }

  function append(text) {
    if (!writable) return
    try {
      fs.appendFileSync(paths.file, text, 'utf8')
    } catch {
      writable = false
    }
  }

  function remember(line) {
    const trimmed = line.replace(/\s+$/, '')
    if (!trimmed) return
    lines.push(
      trimmed.length > MAX_LINE_LENGTH
        ? `${trimmed.slice(0, MAX_LINE_LENGTH)}…`
        : trimmed,
    )
    if (lines.length > tailLines) lines.splice(0, lines.length - tailLines)
  }

  append(
    `\n=== ${new Date().toISOString()} server start${header ? ` (${header})` : ''} ===\n`,
  )

  return {
    path: paths.file,
    write(stream, chunk) {
      const text = String(chunk)
      append(text)
      const pieces = (partial[stream] + text).split(/\r?\n/)
      partial[stream] = pieces.pop() ?? ''
      for (const piece of pieces) remember(piece)
    },
    note(message) {
      append(`=== ${new Date().toISOString()} ${message} ===\n`)
    },
    /** The last lines the server printed, oldest first. */
    tail() {
      const pending = [partial.stdout, partial.stderr].filter((text) =>
        text.trim(),
      )
      return [...lines, ...pending].slice(-tailLines)
    },
  }
}

// Node's error for a file the server needs that is not there. In an
// installed app this means its files are incomplete, almost always because
// BladeVault was opened while an update was still copying them.
const MISSING_FILE_PATTERN = /MODULE_NOT_FOUND|Cannot find module/

/** Error for a server that stopped before it answered. */
function describeEarlyExit({ code, signal, tail, logPath }) {
  const how =
    code !== null && code !== undefined
      ? `exit code ${code}`
      : `signal ${signal ?? 'unknown'}`
  if ((tail || []).some((line) => MISSING_FILE_PATTERN.test(line))) {
    const parts = [
      `BladeVault's files are incomplete, so its server could not start (${how}).`,
      'This usually means an update is still installing. Wait until the installer window closes, then open BladeVault again. If this keeps happening, reinstall BladeVault from https://github.com/dedkola/bladevault/releases/latest.',
    ]
    if (logPath) parts.push(`Full log: ${logPath}`)
    return parts.join('\n\n')
  }
  const lastLines = (tail || []).slice(-8)
  const parts = [`BladeVault's server stopped while starting (${how}).`]
  if (lastLines.length) parts.push(`Last output:\n${lastLines.join('\n')}`)
  if (logPath) parts.push(`Full log: ${logPath}`)
  return parts.join('\n\n')
}

module.exports = {
  createServerLog,
  describeEarlyExit,
  getServerLogPaths,
  LOG_FILE,
  PREVIOUS_LOG_FILE,
}
