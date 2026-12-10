const fs = require('fs')
const path = require('path')

// Opening BladeVault while the Windows installer is still copying an update
// starts the server on half-copied files, which fails with MODULE_NOT_FOUND.
// The installer (build/installer.nsh) writes this marker, holding the new
// version, into the user-data folder before it replaces any file, and
// deletes it once every file is in place.

const MARKER_FILE = 'update-installing.txt'
// An install still running after this long has failed or been killed; the
// marker is then ignored, so BladeVault cannot stay blocked.
const MARKER_MAX_AGE_MS = 10 * 60 * 1000
// The installer passes this when it reopens BladeVault after the copy, so
// that launch always starts.
const RELAUNCH_FLAG = '--updated'
// A running BladeVault.exe locks files the installer must replace, so the
// notice closes by itself after this long even if nobody answers it.
const NOTICE_MAX_MS = 20 * 1000

function removeMarker(markerPath) {
  try {
    fs.rmSync(markerPath, { force: true })
  } catch {
    // A marker that cannot be removed expires on its own.
  }
}

/**
 * The update being installed, or null when BladeVault can start. Clears a
 * marker the installer left behind.
 */
function getInstallInProgress({ userDataDir, argv, now = Date.now() }) {
  const markerPath = path.join(userDataDir, MARKER_FILE)
  if (argv.includes(RELAUNCH_FLAG)) {
    removeMarker(markerPath)
    return null
  }

  let startedAt
  try {
    startedAt = fs.statSync(markerPath).mtimeMs
  } catch {
    return null
  }
  // A clock change can also put the marker in the future.
  if (Math.abs(now - startedAt) > MARKER_MAX_AGE_MS) {
    removeMarker(markerPath)
    return null
  }

  let version = null
  try {
    version = fs.readFileSync(markerPath, 'utf8').trim() || null
  } catch {
    // The age alone is enough to wait.
  }
  return { version, startedAt }
}

function getDialogOptions({ version }) {
  return {
    type: 'info',
    title: 'BladeVault is updating',
    message: version
      ? `BladeVault ${version} is still being installed.`
      : 'A BladeVault update is still being installed.',
    detail:
      "Please wait until the installer window closes. If BladeVault doesn't open by itself then, open it again.",
    buttons: ['OK'],
    noLink: true,
  }
}

module.exports = {
  getDialogOptions,
  getInstallInProgress,
  MARKER_FILE,
  MARKER_MAX_AGE_MS,
  NOTICE_MAX_MS,
  RELAUNCH_FLAG,
}
