import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { afterEach, describe, expect, it } from 'vitest'

const loadCommonJs = createRequire(import.meta.url)
const serverLog = loadCommonJs('../../electron/server-log.cjs')

const tempDirs: string[] = []
function makeUserDataDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bladevault-server-log-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe('desktop server log', () => {
  it('writes what the server prints to the log and keeps the last lines', () => {
    const userData = makeUserDataDir()
    const log = serverLog.createServerLog(userData, {
      tailLines: 3,
      header: '2.6.4, port 5501',
    })

    log.write('stdout', '▲ Next.js\r\n- Local: http://127.0.0.1:5501\n')
    log.write('stderr', 'Error: An error occurred while loading ')
    log.write('stderr', 'instrumentation hook: boom\n    at register\n')

    expect(log.tail()).toEqual([
      '- Local: http://127.0.0.1:5501',
      'Error: An error occurred while loading instrumentation hook: boom',
      '    at register',
    ])
    const written = fs.readFileSync(log.path, 'utf8')
    expect(written).toContain('server start (2.6.4, port 5501)')
    expect(written).toContain('instrumentation hook: boom')
    expect(log.path).toBe(path.join(userData, 'logs', serverLog.LOG_FILE))
  })

  it('includes a line the server has not finished', () => {
    const log = serverLog.createServerLog(makeUserDataDir())
    log.write('stderr', 'fatal: no newline')
    expect(log.tail()).toEqual(['fatal: no newline'])
  })

  it('starts a new log once the old one is large, keeping one previous', () => {
    const userData = makeUserDataDir()
    const { dir, file, previousFile } = serverLog.getServerLogPaths(userData)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(file, 'x'.repeat(2048))

    serverLog.createServerLog(userData, { maxBytes: 1024 })

    expect(fs.readFileSync(previousFile, 'utf8')).toBe('x'.repeat(2048))
    expect(fs.statSync(file).size).toBeLessThan(1024)
  })

  it('never throws when the log cannot be written', () => {
    const userData = makeUserDataDir()
    // A file where the logs folder should be makes every write fail.
    fs.writeFileSync(path.join(userData, 'logs'), '')
    const log = serverLog.createServerLog(userData)
    expect(() => log.write('stderr', 'still kept\n')).not.toThrow()
    expect(log.tail()).toEqual(['still kept'])
  })

  it('describes a server that stopped while starting', () => {
    const message = serverLog.describeEarlyExit({
      code: 1,
      signal: null,
      tail: ['a', 'b', 'Error: boom'],
      logPath: 'C:\\Users\\me\\AppData\\Roaming\\BladeVault\\logs\\server.log',
    })
    expect(message).toContain(
      "BladeVault's server stopped while starting (exit code 1).",
    )
    expect(message).toContain('Last output:\na\nb\nError: boom')
    expect(message).toContain('Full log: C:\\Users\\me')
    expect(
      serverLog.describeEarlyExit({ code: null, signal: 'SIGKILL', tail: [] }),
    ).toBe("BladeVault's server stopped while starting (signal SIGKILL).")
  })

  it('explains missing files instead of showing the stack trace', () => {
    const message = serverLog.describeEarlyExit({
      code: 1,
      signal: null,
      tail: [
        '    at require (node:internal/modules/helpers:157:16) {',
        "  code: 'MODULE_NOT_FOUND',",
        "  requestPath: 'next'",
        '}',
      ],
      logPath: 'C:\\Users\\me\\AppData\\Roaming\\bladevault\\logs\\server.log',
    })
    expect(message).toContain(
      "BladeVault's files are incomplete, so its server could not start (exit code 1).",
    )
    expect(message).toContain('an update is still installing')
    expect(message).toContain('Full log: C:\\Users\\me')
    expect(message).not.toContain('Last output')
    expect(message).not.toContain('MODULE_NOT_FOUND')
  })
})
