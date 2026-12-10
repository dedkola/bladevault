import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { afterEach, describe, expect, it } from 'vitest'

const loadCommonJs = createRequire(import.meta.url)
const updateGuard = loadCommonJs('../../electron/update-guard.cjs')

const tempDirs: string[] = []
function makeUserDataDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bladevault-update-guard-'))
  tempDirs.push(dir)
  return dir
}

function writeMarker(userDataDir: string, content: string, ageMs = 0) {
  const markerPath = path.join(userDataDir, updateGuard.MARKER_FILE)
  fs.writeFileSync(markerPath, content)
  const time = new Date(Date.now() - ageMs)
  fs.utimesSync(markerPath, time, time)
  return markerPath
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe('desktop update guard', () => {
  it('lets BladeVault start when no update is installing', () => {
    const userData = makeUserDataDir()
    expect(
      updateGuard.getInstallInProgress({ userDataDir: userData, argv: [] }),
    ).toBeNull()
  })

  it('blocks a launch while the installer is copying an update', () => {
    const userData = makeUserDataDir()
    const markerPath = writeMarker(userData, '2.7.4\r\n', 30 * 1000)

    const install = updateGuard.getInstallInProgress({
      userDataDir: userData,
      argv: ['C:\\BladeVault\\BladeVault.exe'],
    })

    expect(install).toMatchObject({ version: '2.7.4' })
    expect(fs.existsSync(markerPath)).toBe(true)
  })

  it("starts the installer's own relaunch and clears the marker", () => {
    const userData = makeUserDataDir()
    const markerPath = writeMarker(userData, '2.7.4')

    expect(
      updateGuard.getInstallInProgress({
        userDataDir: userData,
        argv: ['C:\\BladeVault\\BladeVault.exe', '--updated'],
      }),
    ).toBeNull()
    expect(fs.existsSync(markerPath)).toBe(false)
  })

  it('ignores and clears a marker left by an install that never finished', () => {
    const userData = makeUserDataDir()
    const markerPath = writeMarker(
      userData,
      '2.7.4',
      updateGuard.MARKER_MAX_AGE_MS + 60 * 1000,
    )

    expect(
      updateGuard.getInstallInProgress({ userDataDir: userData, argv: [] }),
    ).toBeNull()
    expect(fs.existsSync(markerPath)).toBe(false)
  })

  it('ignores a marker dated far in the future', () => {
    const userData = makeUserDataDir()
    writeMarker(userData, '2.7.4', -(updateGuard.MARKER_MAX_AGE_MS + 60 * 1000))

    expect(
      updateGuard.getInstallInProgress({ userDataDir: userData, argv: [] }),
    ).toBeNull()
  })

  it('still blocks when the marker has no version', () => {
    const userData = makeUserDataDir()
    writeMarker(userData, '')

    const install = updateGuard.getInstallInProgress({
      userDataDir: userData,
      argv: [],
    })

    expect(install).toMatchObject({ version: null })
    expect(updateGuard.getDialogOptions(install).message).toBe(
      'A BladeVault update is still being installed.',
    )
  })

  it('names the version being installed in the notice', () => {
    const options = updateGuard.getDialogOptions({ version: '2.7.4' })
    expect(options.message).toBe('BladeVault 2.7.4 is still being installed.')
    expect(options.detail).toContain('installer window closes')
    expect(options.buttons).toEqual(['OK'])
  })
})
