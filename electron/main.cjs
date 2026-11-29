const {
  app,
  BrowserWindow,
  Menu,
  Notification,
  nativeImage,
  session,
  Tray,
  clipboard,
  dialog,
  ipcMain,
  powerMonitor,
  shell,
} = require('electron')
const { spawn } = require('child_process')
const { autoUpdater } = require('electron-updater')
const crypto = require('crypto')
const fs = require('fs')
const https = require('https')
const os = require('os')
const path = require('path')
const net = require('net')
const { Readable } = require('stream')
const { pipeline } = require('stream/promises')
const {
  closeScrapeBrowser,
  registerScrapeBrowser,
} = require('./scrape-browser.cjs')
const backgroundMode = require('./background-mode.cjs')
const priceNotifier = require('./price-notifier.cjs')
const errorReporting = require('./error-reporting.cjs')
const claudeDesktopConfig = require('./claude-desktop-config.cjs')
const whatsNew = require('./whats-new.cjs')
const serverLog = require('./server-log.cjs')
const desktopPackage = require('../package.json')

const DEV_SERVER_URL = process.env.ELECTRON_START_URL || 'http://127.0.0.1:3000'
const DEV_SERVER_ORIGIN = new URL(DEV_SERVER_URL).origin
const FORCE_PRODUCTION_SERVER = process.env.BLADEVAULT_FORCE_PROD_SERVER === '1'
const SMOKE_TEST_MODE = process.env.BLADEVAULT_SMOKE_TEST === '1'
const SKIP_UPDATE_CHECK = process.env.BLADEVAULT_SKIP_UPDATE_CHECK === '1'
const UPDATE_DEBUG_ENABLED =
  (process.platform === 'win32' || usesLinuxAppImageUpdater()) &&
  process.env.BLADEVAULT_UPDATE_DEBUG !== '0'
const UPDATE_AUTO_TEST = process.env.BLADEVAULT_UPDATE_AUTOTEST === '1'
const UPDATE_AUTO_TEST_INSTALL =
  process.env.BLADEVAULT_UPDATE_AUTOTEST_INSTALL === '1'
const PREFERRED_DESKTOP_PORT = Number.parseInt(
  process.env.BLADEVAULT_DESKTOP_PORT || '5501',
  10,
)
const FALLBACK_CLOUD_AUTH_URL = 'https://auth.bladevault.pro'

// Error reporting starts only after the user opts in from Settings, and only
// in release builds that carry DSNs. A changed choice applies after restart.
const errorReportingState = errorReporting.getErrorReportingState({
  userDataDir: app.getPath('userData'),
  packageJson: desktopPackage,
  isPackaged: app.isPackaged,
  smokeTest: SMOKE_TEST_MODE,
})
// Checked before the error reporting prompt can write to the user-data folder,
// so a fresh install is not mistaken for an update.
const pendingWhatsNew = whatsNew.getPendingWhatsNew({
  userDataDir: app.getPath('userData'),
  packageJson: desktopPackage,
  version: app.getVersion(),
  isPackaged: app.isPackaged,
  disabled: SMOKE_TEST_MODE || UPDATE_AUTO_TEST,
})
// Smoke runs keep the choice in memory so they never read or change the
// developer's own user-data folder.
let backgroundModeEnabled = SMOKE_TEST_MODE
  ? false
  : backgroundMode.readBackgroundMode(app.getPath('userData'))
let priceNotificationsEnabled = SMOKE_TEST_MODE
  ? false
  : priceNotifier.readPriceNotifications(app.getPath('userData'))
// With background mode on, BladeVault keeps running in the tray, so opening
// it again (a Windows shortcut, say) must show that instance instead of
// starting a second server on the same vault.
const isSecondInstance =
  backgroundModeEnabled && !app.requestSingleInstanceLock()
if (isSecondInstance) {
  app.quit()
}
let Sentry = null
if (errorReportingState.enabled) {
  Sentry = require('@sentry/electron/main')
  Sentry.init(
    errorReporting.getSentryOptions(errorReportingState, {
      release: `bladevault@${app.getVersion()}`,
      homeDir: os.homedir(),
    }),
  )
}

function captureDesktopError(error, context, server) {
  if (!Sentry) return
  Sentry.withScope((scope) => {
    scope.setTag('desktop_context', context)
    // The embedded server's last output, scrubbed like the rest of the
    // event: contexts are not covered by scrubEvent.
    if (server && Array.isArray(server.serverOutput)) {
      const homeDir = os.homedir()
      scope.setContext('embedded_server', {
        startup_completed: Boolean(server.startupCompleted),
        output: server.serverOutput
          .slice(-20)
          .map((line) => errorReporting.scrubText(line, homeDir))
          .join('\n'),
      })
    }
    Sentry.captureException(error)
  })
}

function getErrorReportingStatus() {
  const record = errorReporting.readConsentRecord(app.getPath('userData'))
  const chosen = errorReportingState.available && record.enabled
  const chosenUsage = chosen && record.usageMetrics
  return {
    available: errorReportingState.available,
    enabled: chosen,
    usageMetrics: chosenUsage,
    // The embedded server reads the usage setting only when it starts.
    restartRequired:
      chosen !== errorReportingState.enabled ||
      chosenUsage !== errorReportingState.usageMetrics,
  }
}

// For someone who agreed before usage data existed: crash reports stay on
// either way, so this asks about the new part only.
async function askAboutUsageData(userDataDir, version) {
  const { response } = await dialog.showMessageBox({
    type: 'question',
    title: 'BladeVault',
    message: 'New: anonymous import statistics',
    detail:
      'You already send crash reports, and they stay on. BladeVault can now also send anonymous usage data: which shop websites product imports work or fail on, so broken imports get fixed sooner. Your knives, images, notes, and backups are never included.\n\nYou can change this anytime in Settings → About.',
    buttons: ['Also Send Usage Data', 'Crash Reports Only'],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  })
  const agreed = response === 0
  errorReporting.writeConsent(userDataDir, true, version, {
    usageMetrics: agreed,
  })
  // Sentry is already running; the embedded server has not started yet, so
  // it picks up the new setting without a relaunch.
  errorReportingState.usageMetrics = agreed && errorReportingState.enabled
}

// Asks on first launch and after each update until the user agrees. Sentry
// can only start before the app is ready, so a "yes" relaunches BladeVault
// once, before the window or embedded server starts.
async function askForErrorReportingConsent() {
  const userDataDir = app.getPath('userData')
  const version = app.getVersion()
  const record = errorReporting.readConsentRecord(userDataDir)
  if (
    !errorReporting.shouldAskForConsent(errorReportingState, record, version)
  ) {
    return false
  }

  if (errorReporting.isUsageDataUpgrade(record)) {
    await askAboutUsageData(userDataDir, version)
    return false
  }

  const { response } = await dialog.showMessageBox({
    type: 'question',
    title: 'BladeVault',
    message: 'Help improve BladeVault?',
    detail:
      'BladeVault can send crash reports and anonymous usage data to its developer through Sentry. Crash reports include the error, the app version, and basic system details. Usage data counts which shop websites product imports work or fail on, so broken imports get fixed sooner. Your knives, images, notes, and backups are never included.\n\nYou can change this anytime in Settings → About.',
    buttons: ['Send Reports', 'Don’t Send'],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  })
  const agreed = response === 0
  errorReporting.writeConsent(userDataDir, agreed, version)

  // Relaunch to start Sentry after a yes, or to stop an already running
  // session (an earlier yes) after a no.
  if (agreed || errorReportingState.enabled) {
    app.relaunch()
    app.exit(0)
    return true
  }
  return false
}

// Shown once per update, over the main window after it appears.
async function showWhatsNew(window) {
  if (!pendingWhatsNew || window.isDestroyed()) return
  try {
    whatsNew.writeLastSeenVersion(
      app.getPath('userData'),
      pendingWhatsNew.version,
    )
  } catch {
    // Still show it; it may appear again on the next launch.
  }
  const { response } = await dialog.showMessageBox(
    window,
    whatsNew.getDialogOptions(pendingWhatsNew),
  )
  if (response === 1) {
    void shell.openExternal(pendingWhatsNew.url)
  }
}

function showStartupError(error) {
  captureDesktopError(error, 'startup')
  dialog.showErrorBox(
    'BladeVault failed to start',
    error instanceof Error ? error.message : 'Unknown error',
  )
  app.quit()
}

function getCloudAuthUrl() {
  const fromEnv = process.env.NEXT_PUBLIC_BLADEVAULT_AUTH_URL?.trim()
  if (fromEnv) {
    let normalized = fromEnv
    if (!/^https?:\/\//i.test(normalized)) {
      normalized = `https://${normalized}`
    }
    return normalized.replace(/\/$/, '')
  }
  return FALLBACK_CLOUD_AUTH_URL
}

let mainWindow = null
let tray = null
let serverProcess = null
// Every embedded server still running, including one being stopped. The
// last-resort kill on exit covers them all.
const liveServerChildren = new Set()
// The embedded Next server gets this long to stop the price worker, release
// its vault lease and exit after SIGTERM; then it is killed.
const SERVER_STOP_GRACE_MS = 5000
const SERVER_KILL_WAIT_MS = 2000
let serverOrigin = null
let isQuitting = false
let isInstallingUpdate = false
let updateStatus = { status: 'idle' }
let updateDebugLogPath = null
let autoUpdaterConfigured = false

// AppImage builds update in place through electron-updater. A .deb install has
// no writable AppImage file, so it follows the manual download flow instead.
function usesLinuxAppImageUpdater() {
  return process.platform === 'linux' && Boolean(process.env.APPIMAGE)
}

function getUpdateDebugLogPath() {
  if (!UPDATE_DEBUG_ENABLED) {
    return null
  }

  if (updateDebugLogPath) {
    return updateDebugLogPath
  }

  try {
    const userDataPath = app.getPath('userData')
    fs.mkdirSync(userDataPath, { recursive: true })
    updateDebugLogPath = path.join(userDataPath, 'update-debug.log')
    return updateDebugLogPath
  } catch {
    return null
  }
}

function appendUpdateDebug(message, details) {
  const debugLogPath = getUpdateDebugLogPath()
  if (!debugLogPath) {
    return
  }

  const timestamp = new Date().toISOString()
  const serializedDetails = details ? ` ${JSON.stringify(details)}` : ''
  const line = `[${timestamp}] ${message}${serializedDetails}\n`

  try {
    fs.appendFileSync(debugLogPath, line, 'utf8')
  } catch {
    // Best effort only: update debugging should never break runtime behavior.
  }
}

function publishUpdateStatus(nextStatus) {
  updateStatus = { ...nextStatus, platform: process.platform }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('bladevault:update-status', updateStatus)
  }
}

function compareVersions(left, right) {
  const parse = (version) => version.replace(/^v/, '').split('.').map(Number)
  const leftParts = parse(left)
  const rightParts = parse(right)

  for (let index = 0; index < 3; index += 1) {
    const difference = (leftParts[index] || 0) - (rightParts[index] || 0)
    if (difference !== 0) return difference
  }

  return 0
}

function requestJson(url) {
  return new Promise((resolve, reject) => {
    const request = https.get(
      url,
      { headers: { 'User-Agent': 'BladeVault desktop updater' } },
      (response) => {
        if (
          response.statusCode &&
          response.statusCode >= 300 &&
          response.statusCode < 400 &&
          response.headers.location
        ) {
          response.resume()
          requestJson(response.headers.location).then(resolve, reject)
          return
        }

        let body = ''
        response.setEncoding('utf8')
        response.on('data', (chunk) => {
          body += chunk
        })
        response.on('end', () => {
          if (response.statusCode !== 200) {
            reject(new Error(`GitHub returned HTTP ${response.statusCode}.`))
            return
          }

          try {
            resolve(JSON.parse(body))
          } catch {
            reject(new Error('GitHub returned invalid release metadata.'))
          }
        })
      },
    )

    request.setTimeout(15000, () => {
      request.destroy(
        new Error('Timed out requesting GitHub release metadata.'),
      )
    })
    request.on('error', reject)
  })
}

function downloadFile(url, destination) {
  return new Promise((resolve, reject) => {
    let settled = false
    let finalizeTimer = null

    const clearFinalizeTimer = () => {
      if (finalizeTimer) {
        clearTimeout(finalizeTimer)
        finalizeTimer = null
      }
    }

    const armFinalizeTimer = () => {
      clearFinalizeTimer()
      finalizeTimer = setTimeout(() => {
        if (!settled) {
          settled = true
          reject(new Error('Timed out finalizing downloaded update file.'))
        }
      }, 15000)
    }

    const settleResolve = (value) => {
      if (settled) {
        return
      }
      settled = true
      clearFinalizeTimer()
      resolve(value)
    }

    const settleReject = (error) => {
      if (settled) {
        return
      }
      settled = true
      clearFinalizeTimer()
      reject(error)
    }

    const request = https.get(
      url,
      { headers: { 'User-Agent': 'BladeVault desktop updater' } },
      (response) => {
        if (
          response.statusCode &&
          response.statusCode >= 300 &&
          response.statusCode < 400 &&
          response.headers.location
        ) {
          response.resume()
          downloadFile(response.headers.location, destination).then(
            resolve,
            reject,
          )
          return
        }

        if (response.statusCode !== 200) {
          response.resume()
          reject(new Error(`Download failed with HTTP ${response.statusCode}.`))
          return
        }

        const file = fs.createWriteStream(destination)
        const hash = crypto.createHash('sha256')
        let transferred = 0
        let responseEnded = false
        const total = Number(response.headers['content-length'] || 0)

        armFinalizeTimer()

        response.on('data', (chunk) => {
          transferred += chunk.length
          hash.update(chunk)
          armFinalizeTimer()
          publishUpdateStatus({
            status: 'downloading',
            percent: total ? Math.round((transferred / total) * 100) : null,
          })
        })

        response.on('end', () => {
          responseEnded = true
          armFinalizeTimer()
        })

        response.on('aborted', () => {
          settleReject(
            new Error('Update download was aborted by the remote host.'),
          )
        })

        response.on('error', (error) => {
          settleReject(error)
        })

        response.pipe(file)

        file.on('finish', () => {
          armFinalizeTimer()
          file.close()
        })

        file.on('close', () => {
          if (!responseEnded) {
            return
          }

          try {
            settleResolve({ sha256: hash.digest('hex') })
          } catch (error) {
            settleReject(
              error instanceof Error ? error : new Error(String(error)),
            )
          }
        })

        file.on('error', (error) => {
          file.destroy()
          settleReject(error)
        })
      },
    )

    request.setTimeout(30000, () => {
      request.destroy(new Error('Timed out downloading update installer.'))
    })
    request.on('error', (error) => {
      settleReject(error)
    })
  })
}

function getManualUpdateAssetName() {
  if (process.platform === 'darwin') return 'BladeVault.dmg'
  if (process.platform === 'linux') return 'BladeVault.deb'
  return null
}

function configureAutoUpdater() {
  if (
    (process.platform !== 'win32' && !usesLinuxAppImageUpdater()) ||
    autoUpdaterConfigured
  ) {
    return
  }

  autoUpdaterConfigured = true
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.disableWebInstaller = true
  autoUpdater.allowPrerelease = false
  autoUpdater.logger = {
    debug: (message) =>
      appendUpdateDebug('electron_updater_debug', { message: String(message) }),
    info: (message) =>
      appendUpdateDebug('electron_updater_info', { message: String(message) }),
    warn: (message) =>
      appendUpdateDebug('electron_updater_warn', { message: String(message) }),
    error: (message) =>
      appendUpdateDebug('electron_updater_error', { message: String(message) }),
  }

  autoUpdater.on('checking-for-update', () => {
    appendUpdateDebug('updater_checking')
    publishUpdateStatus({ status: 'checking' })
  })

  autoUpdater.on('update-available', (info) => {
    appendUpdateDebug('updater_available', {
      latestVersion: info.version,
    })
    publishUpdateStatus({
      status: 'available',
      version: info.version,
      releaseUrl: `https://github.com/dedkola/bladevault/releases/tag/v${info.version}`,
    })
  })

  autoUpdater.on('update-not-available', (info) => {
    appendUpdateDebug('updater_not_available', {
      latestVersion: info.version,
      currentVersion: app.getVersion(),
    })
    publishUpdateStatus({
      status: 'not-available',
      currentVersion: app.getVersion(),
    })
  })

  autoUpdater.on('download-progress', (progress) => {
    publishUpdateStatus({
      status: 'downloading',
      percent: Math.round(progress.percent),
    })
  })

  autoUpdater.on('update-downloaded', (info) => {
    appendUpdateDebug('updater_downloaded', {
      latestVersion: info.version,
      downloadedFile: info.downloadedFile || null,
    })
    publishUpdateStatus({
      status: 'downloaded',
      version: info.version,
    })
  })

  autoUpdater.on('error', (error) => {
    const message = error instanceof Error ? error.message : String(error)
    appendUpdateDebug('updater_failed', {
      message,
      stack: error instanceof Error ? error.stack : null,
    })
    publishUpdateStatus({ status: 'error', message })
  })
}

async function checkWindowsUpdate() {
  configureAutoUpdater()

  if (!app.isPackaged) {
    appendUpdateDebug('windows_update_skipped_unpacked_app')
    publishUpdateStatus({
      status: 'not-available',
      currentVersion: app.getVersion(),
    })
    return updateStatus
  }

  await autoUpdater.checkForUpdates()
  return updateStatus
}

async function downloadWindowsUpdate() {
  configureAutoUpdater()
  publishUpdateStatus({ status: 'downloading', percent: 0 })
  await autoUpdater.downloadUpdate()
  return updateStatus
}

async function checkLinuxUpdate() {
  configureAutoUpdater()

  if (!app.isPackaged) {
    appendUpdateDebug('linux_update_skipped_unpacked_app')
    publishUpdateStatus({
      status: 'not-available',
      currentVersion: app.getVersion(),
    })
    return updateStatus
  }

  await autoUpdater.checkForUpdates()
  return updateStatus
}

async function downloadLinuxUpdate() {
  configureAutoUpdater()
  publishUpdateStatus({ status: 'downloading', percent: 0 })
  await autoUpdater.downloadUpdate()
  return updateStatus
}

async function checkManualUpdate() {
  appendUpdateDebug('manual_update_started', {
    currentVersion: app.getVersion(),
  })

  const release = await requestJson(
    'https://api.github.com/repos/dedkola/bladevault/releases/latest',
  )
  const version = String(release.tag_name || '').replace(/^v/, '')

  appendUpdateDebug('manual_update_release', {
    latestVersion: version || null,
    releaseUrl: release.html_url || null,
  })

  const versionComparison = version
    ? compareVersions(version, app.getVersion())
    : 0
  const shouldTreatAsAvailable = Boolean(version) && versionComparison > 0

  if (!shouldTreatAsAvailable) {
    appendUpdateDebug('manual_update_not_available', {
      latestVersion: version || null,
      currentVersion: app.getVersion(),
      versionComparison,
    })
    publishUpdateStatus({
      status: 'not-available',
      currentVersion: app.getVersion(),
    })
    return updateStatus
  }

  const assetName = getManualUpdateAssetName()
  const asset = Array.isArray(release.assets)
    ? release.assets.find((candidate) => candidate.name === assetName)
    : null
  if (!asset?.browser_download_url) {
    // A release goes public before every platform build finishes uploading,
    // and a failed build can leave it without this platform's installer.
    // Until the file exists there is nothing to install, so stay up to date.
    appendUpdateDebug('manual_update_missing_asset', {
      assetName,
      latestVersion: version,
    })
    publishUpdateStatus({
      status: 'not-available',
      currentVersion: app.getVersion(),
    })
    return updateStatus
  }

  appendUpdateDebug('manual_update_available', {
    latestVersion: version,
    downloadUrl: asset.browser_download_url,
    versionComparison,
  })

  publishUpdateStatus({
    status: 'available',
    version,
    releaseUrl: release.html_url,
    downloadUrl: asset.browser_download_url,
  })
  return updateStatus
}

async function downloadManualUpdate() {
  appendUpdateDebug('manual_update_started', {
    currentVersion: app.getVersion(),
  })

  const release = await requestJson(
    'https://api.github.com/repos/dedkola/bladevault/releases/latest',
  )
  const version = String(release.tag_name || '').replace(/^v/, '')
  const assetName = getManualUpdateAssetName()
  const asset = Array.isArray(release.assets)
    ? release.assets.find((candidate) => candidate.name === assetName)
    : null
  if (!asset?.browser_download_url || !version) {
    appendUpdateDebug('manual_update_missing_asset', {
      assetName,
      latestVersion: version || null,
    })
    throw new Error(`The latest release does not contain ${assetName}.`)
  }

  const destination = path.join(
    os.tmpdir(),
    `BladeVault-${version}-${Date.now()}-${process.pid}${path.extname(assetName)}`,
  )
  const result = await downloadFile(asset.browser_download_url, destination)
  const expectedDigest = String(asset.digest || '')
    .replace(/^sha256:/, '')
    .toLowerCase()
  if (expectedDigest && expectedDigest !== result.sha256.toLowerCase()) {
    fs.rmSync(destination, { force: true })
    throw new Error('The downloaded update failed its SHA-256 integrity check.')
  }
  publishUpdateStatus({
    status: 'downloaded',
    version,
    path: destination,
    sha256: result.sha256,
  })

  appendUpdateDebug('manual_update_completed', {
    latestVersion: version,
    destination,
    sha256: result.sha256,
  })

  const openError = await shell.openPath(destination)
  if (openError) {
    if (process.platform === 'linux') {
      // A .deb may have no default handler; reveal it so it can be installed.
      shell.showItemInFolder(destination)
    } else {
      throw new Error(`Failed to open downloaded update: ${openError}`)
    }
  }
  return updateStatus
}

async function installDownloadedUpdate() {
  appendUpdateDebug('install_downloaded_update_called', {
    pid: process.pid,
    status: updateStatus.status,
  })

  if (isInstallingUpdate) {
    appendUpdateDebug('install_already_in_progress')
    return updateStatus
  }

  if (updateStatus.status !== 'downloaded') {
    appendUpdateDebug('install_aborted_no_downloaded_update')
    throw new Error('No downloaded update is ready to install yet.')
  }

  if (process.platform !== 'win32' && !usesLinuxAppImageUpdater()) {
    appendUpdateDebug('install_aborted_unsupported_platform', {
      platform: process.platform,
    })
    return updateStatus
  }

  isInstallingUpdate = true
  isQuitting = true
  publishUpdateStatus({ status: 'installing' })

  // The embedded Next server runs as a child BladeVault.exe on Windows. Wait
  // for it to release the installation files before starting NSIS.
  appendUpdateDebug('install_stopping_embedded_server')
  await stopEmbeddedServerAndWait()

  // A renderer beforeunload handler can delay app.quit(), allowing NSIS to
  // race the still-running app. The user already chose Install & Restart, so
  // destroy the windows before the updater performs its final app.quit().
  if (process.platform === 'win32') {
    const windows = BrowserWindow.getAllWindows()
    for (const window of windows) {
      window.destroy()
    }
    appendUpdateDebug('install_windows_destroyed', { count: windows.length })
  }

  appendUpdateDebug('calling_electron_updater_quit_and_install')
  autoUpdater.quitAndInstall(true, true)
  return updateStatus
}

async function checkForUpdates() {
  appendUpdateDebug('check_for_updates_called', {
    currentVersion: app.getVersion(),
    platform: process.platform,
  })

  try {
    publishUpdateStatus({ status: 'checking' })
    if (process.platform === 'win32') return await checkWindowsUpdate()
    if (process.platform === 'darwin') return await checkManualUpdate()
    if (usesLinuxAppImageUpdater()) return await checkLinuxUpdate()
    if (process.platform === 'linux') return await checkManualUpdate()
    publishUpdateStatus({
      status: 'not-available',
      currentVersion: app.getVersion(),
    })
    return updateStatus
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    appendUpdateDebug('check_for_updates_failed', { message })
    publishUpdateStatus({ status: 'error', message })
    return updateStatus
  }
}

async function downloadUpdate() {
  appendUpdateDebug('download_update_called', {
    platform: process.platform,
    status: updateStatus.status,
  })

  try {
    if (process.platform === 'win32') return await downloadWindowsUpdate()
    if (process.platform === 'darwin') return await downloadManualUpdate()
    if (usesLinuxAppImageUpdater()) return await downloadLinuxUpdate()
    if (process.platform === 'linux') return await downloadManualUpdate()
    return updateStatus
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    appendUpdateDebug('download_update_failed', { message })
    publishUpdateStatus({ status: 'error', message })
    return updateStatus
  }
}

async function runUpdateAutoTest() {
  appendUpdateDebug('autotest_started', {
    autoInstall: UPDATE_AUTO_TEST_INSTALL,
    currentVersion: app.getVersion(),
  })

  const checked = await checkForUpdates()
  appendUpdateDebug('autotest_after_check', {
    status: checked.status,
  })

  if (checked.status === 'available') {
    const downloaded = await downloadUpdate()
    appendUpdateDebug('autotest_after_download', {
      status: downloaded.status,
      path: downloaded.path || null,
    })
  }

  if (
    UPDATE_AUTO_TEST_INSTALL &&
    (process.platform === 'win32' || usesLinuxAppImageUpdater()) &&
    updateStatus.status === 'downloaded'
  ) {
    appendUpdateDebug('autotest_before_install', {
      status: updateStatus.status,
    })
    await installDownloadedUpdate()
    return
  }

  appendUpdateDebug('autotest_finished', {
    status: updateStatus.status,
  })
}

function isUsingEmbeddedServer() {
  return app.isPackaged || FORCE_PRODUCTION_SERVER
}

function getStandaloneDir() {
  if (app.isPackaged) {
    const unpackedStandaloneDir = path.join(
      process.resourcesPath,
      'app.asar.unpacked',
      '.next',
      'standalone',
    )

    if (fs.existsSync(unpackedStandaloneDir)) {
      return unpackedStandaloneDir
    }
  }

  return path.join(app.getAppPath(), '.next', 'standalone')
}

function getServerEntry() {
  return path.join(getStandaloneDir(), 'server.js')
}

function getServerWorkingDir() {
  return getStandaloneDir()
}

function getNodeExecPath() {
  if (app.isPackaged && process.platform === 'darwin') {
    const helperName = `${app.getName()} Helper`
    const helperExecPath = path.join(
      process.resourcesPath,
      '..',
      'Frameworks',
      `${helperName}.app`,
      'Contents',
      'MacOS',
      helperName,
    )

    if (fs.existsSync(helperExecPath)) {
      return helperExecPath
    }
  }

  return process.execPath
}

// The embedded server writes its MCP URL and token here; the stdio bridge
// (mcp-stdio.cjs) reads it to reach the running app.
function getMcpDiscoveryFile() {
  return (
    process.env.BLADEVAULT_MCP_DISCOVERY_FILE?.trim() ||
    path.join(app.getPath('userData'), 'mcp-endpoint.json')
  )
}

function getMcpStdioBridgePath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'mcp-stdio.cjs')
    : path.join(__dirname, 'mcp-stdio.cjs')
}

function removeMcpDiscoveryFile(serverPid) {
  const file = getMcpDiscoveryFile()
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (serverPid && data.pid !== serverPid) return
    fs.rmSync(file, { force: true })
  } catch {
    // Missing or unreadable: nothing to clean up.
  }
}

function connectClaudeDesktop() {
  if (
    app.isPackaged &&
    process.platform === 'darwin' &&
    !app.isInApplicationsFolder()
  ) {
    return {
      ok: false,
      error:
        'Move BladeVault to the Applications folder and open it from there, then try again.',
    }
  }

  const bridgePath = getMcpStdioBridgePath()
  if (!fs.existsSync(bridgePath)) {
    return {
      ok: false,
      error: `The MCP bridge is missing from this build (${bridgePath}).`,
    }
  }

  try {
    const result = claudeDesktopConfig.installClaudeDesktopServer({
      configPath: claudeDesktopConfig.getClaudeDesktopConfigPath(),
      entry: claudeDesktopConfig.buildBladeVaultServerEntry({
        command: getNodeExecPath(),
        bridgePath,
        discoveryFile: getMcpDiscoveryFile(),
      }),
    })
    return { ok: true, ...result }
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Could not update Claude Desktop's config file.",
    }
  }
}

function getPreloadPath() {
  return path.join(__dirname, 'preload.cjs')
}

// The shell resolves the dock icon from the desktop entry, but taskbars and
// alt-tab previews read the window icon, so packaged Linux builds ship one.
function getWindowIconPath() {
  if (process.platform !== 'linux') {
    return undefined
  }

  const iconPath = path.join(process.resourcesPath, 'icon.png')
  return fs.existsSync(iconPath) ? iconPath : undefined
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function isLocalAppUrl(url) {
  if (!serverOrigin) {
    try {
      return new URL(url).origin === DEV_SERVER_ORIGIN
    } catch {
      return false
    }
  }

  try {
    return new URL(url).origin === serverOrigin
  } catch {
    return false
  }
}

function isAllowedPopupUrl(url) {
  if (url === 'about:blank') {
    return true
  }

  try {
    const parsed = new URL(url)
    const allowedOrigin = new URL(getCloudAuthUrl()).origin
    return (
      parsed.protocol === 'https:' &&
      parsed.origin === allowedOrigin &&
      parsed.pathname.startsWith('/auth/')
    )
  } catch {
    return false
  }
}

function reservePort(port) {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.on('error', reject)
    server.listen(port, '127.0.0.1', () => {
      const address = server.address()
      if (!address || typeof address === 'string') {
        server.close(() => reject(new Error('Failed to reserve a local port.')))
        return
      }

      const { port } = address
      server.close((error) => {
        if (error) {
          reject(error)
          return
        }
        resolve(port)
      })
    })
  })
}

async function getPreferredPort() {
  if (Number.isInteger(PREFERRED_DESKTOP_PORT) && PREFERRED_DESKTOP_PORT > 0) {
    try {
      return await reservePort(PREFERRED_DESKTOP_PORT)
    } catch (error) {
      const canFallbackToRandomPort =
        error &&
        typeof error === 'object' &&
        'code' in error &&
        (error.code === 'EADDRINUSE' ||
          error.code === 'EACCES' ||
          error.code === 'EPERM')

      appendUpdateDebug('preferred_port_unavailable', {
        preferredPort: PREFERRED_DESKTOP_PORT,
        errorCode:
          error && typeof error === 'object' && 'code' in error
            ? error.code
            : null,
        message: error instanceof Error ? error.message : String(error),
        canFallbackToRandomPort,
      })

      if (!canFallbackToRandomPort) {
        throw error
      }
    }
  }

  return reservePort(0)
}

// Waits for the server this launch started. `child` is that server's own
// process: the shared serverProcess is cleared the moment it exits, so
// checking it here would miss a server that died while starting.
async function waitForServer(
  url,
  { child = null, onEarlyExit = null, logPath = null, timeoutMs = 45000 } = {},
) {
  const deadline = Date.now() + timeoutMs

  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { cache: 'no-store' })
      if (response.ok) {
        return
      }
    } catch {
      // Server is still starting up.
    }

    if (child && childHasExited(child)) {
      throw onEarlyExit
        ? onEarlyExit(child)
        : new Error(
            `Embedded server exited early with code ${child.exitCode ?? 'none'}.`,
          )
    }

    await delay(400)
  }

  throw new Error(
    `Timed out waiting for BladeVault to start at ${url}.${logPath ? `\n\nServer log: ${logPath}` : ''}`,
  )
}

async function startEmbeddedServer() {
  const serverEntry = getServerEntry()
  if (!fs.existsSync(serverEntry)) {
    throw new Error(
      `Missing desktop server build at ${serverEntry}. Run "npm run build:desktop" first.`,
    )
  }

  const port = await getPreferredPort()
  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    BLADEVAULT_DESKTOP_RUNTIME: '1',
    BLADEVAULT_MCP_NODE_COMMAND: getNodeExecPath(),
    BLADEVAULT_MCP_ENTRY: path.join(getStandaloneDir(), 'bladevault-mcp.mjs'),
    BLADEVAULT_MCP_DISCOVERY_FILE: getMcpDiscoveryFile(),
    // The server shuts itself down when this process is gone (a crash or a
    // force quit sends it no signal), so it cannot outlive the app.
    BLADEVAULT_PARENT_PID: String(process.pid),
    HOSTNAME: '127.0.0.1',
    NEXT_TELEMETRY_DISABLED: '1',
    NODE_ENV: 'production',
    PORT: String(port),
    // The embedded server reports only when the user opted in; otherwise
    // SENTRY_DSN is empty, so it never inherits one from the environment.
    ...errorReporting.getEmbeddedServerEnv(errorReportingState),
  }

  // A packaged Windows app has no console: keep what the server prints, so
  // a server that dies while starting can say why.
  const log = serverLog.createServerLog(app.getPath('userData'), {
    header: `${app.getVersion()}, port ${port}`,
  })
  let started = false

  const child = spawn(getNodeExecPath(), [serverEntry], {
    cwd: getServerWorkingDir(),
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  serverProcess = child
  liveServerChildren.add(child)

  child.stdout.on('data', (chunk) => {
    log.write('stdout', chunk)
    process.stdout.write(`[bladevault-server] ${chunk}`)
  })

  child.stderr.on('data', (chunk) => {
    log.write('stderr', chunk)
    process.stderr.write(`[bladevault-server] ${chunk}`)
  })

  child.once('error', (error) => {
    log.note(`could not run the server: ${error.message}`)
  })

  child.once('exit', (code, signal) => {
    log.note(
      `server exited (code ${code ?? 'none'}, signal ${signal ?? 'none'})`,
    )
    liveServerChildren.delete(child)
    const wasCurrentServer = serverProcess === child
    if (wasCurrentServer) {
      serverProcess = null
      serverOrigin = null
    }

    if (wasCurrentServer && !isQuitting) {
      captureDesktopError(
        new Error(
          `Embedded server exited unexpectedly (code ${code ?? 'none'}, signal ${signal ?? 'none'}).`,
        ),
        'embedded-server-exit',
        { serverOutput: log.tail(), startupCompleted: started },
      )
    }

    if (
      wasCurrentServer &&
      !isQuitting &&
      mainWindow &&
      !mainWindow.isDestroyed()
    ) {
      dialog.showErrorBox(
        'BladeVault server stopped',
        `The embedded BladeVault server exited with code ${code ?? 'unknown'}.\n\nIts log: ${log.path}`,
      )
      // A hidden window would leave nothing to recover with: close it for
      // real, so the tray's Open BladeVault starts a fresh server.
      if (backgroundModeEnabled) {
        mainWindow.destroy()
      } else {
        mainWindow.close()
      }
    }
  })

  const url = `http://127.0.0.1:${port}`
  await waitForServer(url, {
    child,
    logPath: log.path,
    onEarlyExit: (exited) =>
      new Error(
        serverLog.describeEarlyExit({
          code: exited.exitCode,
          signal: exited.signalCode,
          tail: log.tail(),
          logPath: log.path,
        }),
      ),
  })
  started = true
  serverOrigin = new URL(url).origin
  return url
}

function childHasExited(child) {
  return child.exitCode !== null || child.signalCode !== null
}

function waitForChildExit(child, timeoutMs) {
  if (childHasExited(child)) {
    return Promise.resolve(true)
  }

  return new Promise((resolve) => {
    let timeout = null
    const finish = (didExit) => {
      child.removeListener('exit', handleExit)
      if (timeout) clearTimeout(timeout)
      resolve(didExit)
    }
    const handleExit = () => finish(true)

    child.once('exit', handleExit)
    timeout = setTimeout(() => finish(false), timeoutMs)
  })
}

// SIGTERM lets the server stop its price worker and release the vault's
// worker lease (lib/server-shutdown). Next alone can wait forever on open
// keep-alive or MCP connections, so after the grace period it is killed.
// Quitting must wait for this: a server left behind keeps running an
// outdated build's price worker against the vault.
async function stopEmbeddedServerAndWait(timeoutMs = SERVER_STOP_GRACE_MS) {
  const child = serverProcess
  serverProcess = null
  serverOrigin = null

  if (!child || childHasExited(child)) {
    appendUpdateDebug('embedded_server_already_stopped')
    return
  }

  const pid = child.pid ?? null
  removeMcpDiscoveryFile(pid)
  const exitPromise = waitForChildExit(child, timeoutMs)
  const killRequested = child.kill('SIGTERM')
  let didExit = await exitPromise
  let forced = false
  if (!didExit) {
    forced = true
    const killedPromise = waitForChildExit(child, SERVER_KILL_WAIT_MS)
    child.kill('SIGKILL')
    didExit = await killedPromise
  }

  appendUpdateDebug('embedded_server_stop_completed', {
    pid,
    killRequested,
    forced,
    didExit,
    exitCode: child.exitCode,
    signal: child.signalCode,
  })
}

function getEditableContextMenuTemplate(editFlags) {
  return [
    {
      role: 'undo',
      enabled: editFlags.canUndo,
    },
    {
      role: 'redo',
      enabled: editFlags.canRedo,
    },
    {
      type: 'separator',
    },
    {
      role: 'cut',
      enabled: editFlags.canCut,
    },
    {
      role: 'copy',
      enabled: editFlags.canCopy,
    },
    {
      role: 'paste',
      enabled: editFlags.canPaste,
    },
    {
      role: 'delete',
      enabled: editFlags.canDelete,
    },
    {
      type: 'separator',
    },
    {
      role: 'selectAll',
      enabled: editFlags.canSelectAll,
    },
  ]
}

function buildAppContextMenu(window, params) {
  const hasSelection = params.selectionText.trim().length > 0
  const canCopySelection = params.isEditable
    ? params.editFlags.canCopy
    : hasSelection
  const template = [
    ...getEditableContextMenuTemplate({
      ...params.editFlags,
      canCopy: canCopySelection,
    }),
    {
      type: 'separator',
    },
    {
      label: 'Open Link in Browser',
      enabled: Boolean(params.linkURL),
      click: () => {
        if (!params.linkURL) {
          return
        }

        void shell.openExternal(params.linkURL)
      },
    },
    {
      label: 'Copy Link Address',
      enabled: Boolean(params.linkURL),
      click: () => {
        if (!params.linkURL) {
          return
        }

        void clipboard.writeText(params.linkURL).catch((error) => {
          console.error('Failed to copy link address:', error)
        })
      },
    },
    {
      type: 'separator',
    },
    {
      label: 'Back',
      enabled: window.webContents.canGoBack(),
      click: () => {
        if (!window.webContents.canGoBack()) {
          return
        }

        window.webContents.goBack()
      },
    },
    {
      label: 'Forward',
      enabled: window.webContents.canGoForward(),
      click: () => {
        if (!window.webContents.canGoForward()) {
          return
        }

        window.webContents.goForward()
      },
    },
    {
      label: 'Reload',
      accelerator: 'CmdOrCtrl+R',
      click: () => {
        window.webContents.reload()
      },
    },
  ]

  return Menu.buildFromTemplate(template)
}

function wireAppContextMenu(window) {
  window.webContents.on('context-menu', (_event, params) => {
    const menu = buildAppContextMenu(window, params)
    menu.popup({
      window,
      x: params.x,
      y: params.y,
      frame: params.frame ?? undefined,
    })
  })
}

function wireMainWindowSecurity(window) {
  window.webContents.on('will-navigate', (event, url) => {
    if (isLocalAppUrl(url)) {
      return
    }

    event.preventDefault()
    void shell.openExternal(url)
  })

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedPopupUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          height: 720,
          parent: window,
          title: 'BladeVault Sign In',
          width: 520,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        },
      }
    }

    void shell.openExternal(url)
    return { action: 'deny' }
  })
}

// The tray icon exists only while background mode is on. macOS gets a
// template image that follows the menu bar's appearance; the representations
// are read with fs, which also works inside the packaged asar archive.
function getTrayImage() {
  const baseName = process.platform === 'darwin' ? 'trayTemplate' : 'tray'
  const image = nativeImage.createEmpty()
  for (const [scaleFactor, suffix] of [
    [1, ''],
    [2, '@2x'],
  ]) {
    image.addRepresentation({
      scaleFactor,
      buffer: fs.readFileSync(
        path.join(__dirname, 'tray', `${baseName}${suffix}.png`),
      ),
    })
  }
  if (process.platform === 'darwin') {
    image.setTemplateImage(true)
  }
  return image
}

// One window at a time, even when the tray, the dock and a second launch ask
// for it while the server is still starting.
let mainWindowCreation = null
function ensureMainWindow(pathname) {
  if (!mainWindowCreation) {
    mainWindowCreation = createMainWindow(pathname).finally(() => {
      mainWindowCreation = null
    })
  }
  return mainWindowCreation
}

// `exact` also compares the query, e.g. a knife page's ?tab=market.
async function showMainWindow(pathname, { exact = false } = {}) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    await ensureMainWindow(pathname)
    return
  }

  if (mainWindow.isMinimized()) {
    mainWindow.restore()
  }
  mainWindow.show()
  mainWindow.focus()
  if (pathname && serverOrigin) {
    const target = new URL(pathname, serverOrigin)
    const current = mainWindow.webContents.getURL()
    const key = (url) => (exact ? url.pathname + url.search : url.pathname)
    if (!current || key(new URL(current)) !== key(target)) {
      await mainWindow.loadURL(target.toString()).catch(() => {
        // The page may refuse to leave, e.g. to keep unsaved edits.
      })
    }
  }
}

function showTrayError(title, error) {
  const detail = error instanceof Error ? error.message : String(error)
  const options = { type: 'warning', message: title, detail }
  if (mainWindow && !mainWindow.isDestroyed()) {
    void dialog.showMessageBox(mainWindow, options)
  } else {
    void dialog.showMessageBox(options)
  }
}

async function getAppUnlockCookieHeader(window) {
  const cookies = await window.webContents.session.cookies.get({
    url: serverOrigin,
    name: 'bladevault_unlock',
  })
  return cookies.map(({ name, value }) => `${name}=${value}`).join('; ')
}

// Opens Price Drops and queues every eligible source through the same route
// as the page's Check all now button. The paced queue still decides when
// each store is actually checked.
async function checkPricesNow() {
  try {
    await showMainWindow('/price-drops')
    if (!serverOrigin || !mainWindow || mainWindow.isDestroyed()) {
      throw new Error('BladeVault local server is not ready.')
    }
    const response = await fetch(new URL('/api/prices/check', serverOrigin), {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Cookie: await getAppUnlockCookieHeader(mainWindow),
      },
      body: JSON.stringify({ scope: 'all' }),
    })
    if (!response.ok) {
      let message = ''
      try {
        const data = await response.json()
        message = typeof data?.error === 'string' ? data.error : ''
      } catch {
        // Use the status below.
      }
      throw new Error(
        message || `Price check failed with HTTP ${response.status}.`,
      )
    }
  } catch (error) {
    showTrayError('Could not start price checks', error)
  }
}

// ------------------------------------------- price drop notifications

// Only changes after this moment notify; null while the window is in use.
let priceNotifyCursor = null
// Shown notifications stay referenced so their click handlers survive GC.
const shownPriceNotifications = new Set()
let priceNotifyRunning = false

function isMainWindowAway() {
  return (
    !mainWindow ||
    mainWindow.isDestroyed() ||
    !mainWindow.isVisible() ||
    mainWindow.isMinimized()
  )
}

function startPriceNotifyWindow() {
  if (!priceNotifyCursor) priceNotifyCursor = new Date().toISOString()
}

function showPriceNotification({ title, body, pathname }) {
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.bladevault.desktop')
  }
  const notification = new Notification({ title, body })
  shownPriceNotifications.add(notification)
  const forget = () => shownPriceNotifications.delete(notification)
  notification.on('click', () => {
    forget()
    void showMainWindow(pathname, { exact: true }).catch((error) =>
      showTrayError('Could not open BladeVault', error),
    )
  })
  notification.on('close', forget)
  notification.on('failed', (_event, error) => {
    forget()
    captureDesktopError(new Error(String(error)), 'price-notification')
  })
  notification.show()
}

// Asks the embedded server for drops and restocks since the window went
// away. A locked app or a stopped server answers nothing; the next poll
// tries again with the same cursor.
async function pollPriceNotifications() {
  if (priceNotifyRunning) return
  if (!isMainWindowAway()) {
    priceNotifyCursor = null
    return
  }
  if (
    !priceNotificationsEnabled ||
    !serverOrigin ||
    !Notification.isSupported()
  ) {
    return
  }
  startPriceNotifyWindow()
  priceNotifyRunning = true
  try {
    const cookies = await session.defaultSession.cookies.get({
      url: serverOrigin,
      name: 'bladevault_unlock',
    })
    const url = new URL('/api/price-notifications/desktop', serverOrigin)
    url.searchParams.set('since', priceNotifyCursor)
    const response = await fetch(url, {
      cache: 'no-store',
      headers: {
        Cookie: cookies.map(({ name, value }) => `${name}=${value}`).join('; '),
      },
    })
    if (!response.ok) return
    const data = await response.json()
    const alerts = Array.isArray(data?.alerts) ? data.alerts : []
    // The window may have come back while the request ran.
    if (!isMainWindowAway() || !priceNotificationsEnabled) return
    priceNotifyCursor = priceNotifier.nextCursor(priceNotifyCursor, alerts)
    for (const item of priceNotifier.planDesktopNotifications(alerts)) {
      showPriceNotification(item)
    }
  } catch (error) {
    captureDesktopError(error, 'price-notification-poll')
  } finally {
    priceNotifyRunning = false
  }
}

// ------------------------------------------------- sleep and wake

// Tells the embedded server when the computer sleeps and wakes, so price
// checks and AI calls in flight are not counted as failures and restart
// after a short warmup. Best effort: a locked app or a stopped server
// answers nothing, and the server then notices sleep from the clock jump.
async function notifyServerPower(state) {
  if (!serverOrigin) return
  try {
    const cookies = await session.defaultSession.cookies.get({
      url: serverOrigin,
      name: 'bladevault_unlock',
    })
    await fetch(new URL('/api/prices/power', serverOrigin), {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookies.map(({ name, value }) => `${name}=${value}`).join('; '),
      },
      body: JSON.stringify({ state }),
      // Suspend leaves little time before the system sleeps.
      signal: AbortSignal.timeout(state === 'suspend' ? 2000 : 10000),
    })
  } catch {
    // The server's own clock-jump check covers a missed notice.
  }
}

function watchPowerState() {
  powerMonitor.on('suspend', () => {
    void notifyServerPower('suspend')
  })
  powerMonitor.on('resume', () => {
    void notifyServerPower('resume')
  })
}

function buildTrayMenu() {
  return Menu.buildFromTemplate([
    {
      label: 'Open BladeVault',
      click: () => {
        void showMainWindow().catch((error) =>
          showTrayError('Could not open BladeVault', error),
        )
      },
    },
    {
      label: 'Check prices now',
      click: () => {
        void checkPricesNow()
      },
    },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ])
}

function syncTray() {
  if (backgroundModeEnabled && !tray) {
    try {
      tray = new Tray(getTrayImage())
      tray.setToolTip('BladeVault')
      tray.setContextMenu(buildTrayMenu())
      // macOS opens the menu on click; Windows and Linux open the window.
      if (process.platform !== 'darwin') {
        tray.on('click', () => {
          void showMainWindow().catch((error) =>
            showTrayError('Could not open BladeVault', error),
          )
        })
      }
    } catch (error) {
      tray = null
      captureDesktopError(error, 'tray-create')
    }
    if (!SMOKE_TEST_MODE && !app.hasSingleInstanceLock()) {
      app.requestSingleInstanceLock()
    }
  } else if (!backgroundModeEnabled && tray) {
    tray.destroy()
    tray = null
    if (app.hasSingleInstanceLock()) {
      app.releaseSingleInstanceLock()
    }
  }
}

// Closing hides the window only while the tray can bring it back.
function keepsRunningInBackground() {
  return backgroundModeEnabled && tray !== null && !isQuitting
}

ipcMain.handle('bladevault:connect-claude-desktop', () =>
  connectClaudeDesktop(),
)

ipcMain.handle('bladevault:select-directory', async () => {
  const result = await dialog.showOpenDialog(mainWindow ?? undefined, {
    buttonLabel: 'Use Folder',
    properties: ['createDirectory', 'openDirectory'],
    title: 'Choose BladeVault Data Folder',
  })

  if (result.canceled) {
    return null
  }

  return result.filePaths[0] ?? null
})

ipcMain.handle('bladevault:save-backup-file', async (_event, defaultName) => {
  const safeDefaultName =
    typeof defaultName === 'string' &&
    defaultName.toLowerCase().endsWith('.zip')
      ? path.basename(defaultName)
      : 'bladevault-backup.zip'

  const result = await dialog.showSaveDialog(mainWindow ?? undefined, {
    buttonLabel: 'Save Backup',
    defaultPath: safeDefaultName,
    filters: [{ name: 'ZIP archive', extensions: ['zip'] }],
    title: 'Save BladeVault Backup',
  })

  if (result.canceled || !result.filePath) {
    return false
  }

  if (!serverOrigin || !mainWindow || mainWindow.isDestroyed()) {
    throw new Error('BladeVault local server is not ready.')
  }

  const response = await fetch(
    new URL('/api/local-backup/archive', serverOrigin),
    {
      cache: 'no-store',
      headers: { Cookie: await getAppUnlockCookieHeader(mainWindow) },
    },
  )
  if (!response.ok || !response.body) {
    let details = ''
    try {
      details = await response.text()
    } catch {
      // Ignore response parsing errors and use the status below.
    }
    throw new Error(
      details || `Backup download failed with HTTP ${response.status}.`,
    )
  }

  try {
    await pipeline(
      Readable.fromWeb(response.body),
      fs.createWriteStream(result.filePath, { mode: 0o600 }),
    )
  } catch (error) {
    await fs.promises.rm(result.filePath, { force: true })
    throw error
  }
  return true
})

registerScrapeBrowser(ipcMain, () => mainWindow)

ipcMain.handle('bladevault:get-update-status', () => updateStatus)
ipcMain.handle('bladevault:check-for-updates', () => checkForUpdates())
ipcMain.handle('bladevault:download-update', () => downloadUpdate())
ipcMain.handle('bladevault:install-update', () => installDownloadedUpdate())
ipcMain.handle('bladevault:get-error-reporting', () =>
  getErrorReportingStatus(),
)
ipcMain.handle(
  'bladevault:set-error-reporting',
  (_event, enabled, usageMetrics) => {
    if (typeof enabled !== 'boolean') {
      throw new Error('Error reporting choice must be true or false.')
    }
    if (usageMetrics !== undefined && typeof usageMetrics !== 'boolean') {
      throw new Error('Usage data choice must be true or false.')
    }
    if (!errorReportingState.available) {
      throw new Error('Error reporting is not available in this build.')
    }
    errorReporting.writeConsent(
      app.getPath('userData'),
      enabled,
      app.getVersion(),
      { usageMetrics: usageMetrics !== false },
    )
    return getErrorReportingStatus()
  },
)
// Footer "Reload data": drop the HTTP cache and reload the window that asked,
// keeping cookies and storage so App Lock and preferences survive.
ipcMain.handle('bladevault:reload-window', async (event) => {
  const contents = event.sender
  if (contents.isDestroyed()) return
  await contents.session.clearCache()
  contents.reloadIgnoringCache()
})
ipcMain.handle('bladevault:get-background-mode', () => backgroundModeEnabled)
ipcMain.handle('bladevault:set-background-mode', (_event, enabled) => {
  if (typeof enabled !== 'boolean') {
    throw new Error('Background mode choice must be true or false.')
  }
  if (!SMOKE_TEST_MODE) {
    backgroundMode.writeBackgroundMode(app.getPath('userData'), enabled)
  }
  backgroundModeEnabled = enabled
  syncTray()
  return backgroundModeEnabled
})
ipcMain.handle('bladevault:get-price-notifications', () => ({
  enabled: priceNotificationsEnabled,
  supported: Notification.isSupported(),
}))
ipcMain.handle('bladevault:set-price-notifications', (_event, enabled) => {
  if (typeof enabled !== 'boolean') {
    throw new Error('Price notification choice must be true or false.')
  }
  if (!SMOKE_TEST_MODE) {
    priceNotifier.writePriceNotifications(app.getPath('userData'), enabled)
  }
  priceNotificationsEnabled = enabled
  return {
    enabled: priceNotificationsEnabled,
    supported: Notification.isSupported(),
  }
})
ipcMain.handle('bladevault:restart-app', () => {
  app.relaunch()
  app.quit()
})
async function createMainWindow(pathname) {
  let startUrl = DEV_SERVER_URL
  if (isUsingEmbeddedServer()) {
    startUrl =
      serverProcess && serverProcess.exitCode === null && serverOrigin
        ? serverOrigin
        : await startEmbeddedServer()
  }

  if (!serverOrigin) {
    serverOrigin = new URL(startUrl).origin
  }

  mainWindow = new BrowserWindow({
    autoHideMenuBar: true,
    backgroundColor: '#121510',
    height: 960,
    icon: getWindowIconPath(),
    minHeight: 760,
    minWidth: 760,
    show: false,
    title: 'BladeVault',
    width: 1440,
    webPreferences: {
      backgroundThrottling: false,
      contextIsolation: true,
      nodeIntegration: false,
      preload: getPreloadPath(),
      sandbox: true,
    },
  })

  wireMainWindowSecurity(mainWindow)
  mainWindow.on('closed', closeScrapeBrowser)
  const window = mainWindow
  window.on('close', (event) => {
    if (!keepsRunningInBackground()) {
      return
    }
    event.preventDefault()
    closeScrapeBrowser()
    window.hide()
  })
  // Price notifications cover changes from the moment the window goes away.
  window.on('hide', startPriceNotifyWindow)
  window.on('minimize', startPriceNotifyWindow)
  window.on('closed', startPriceNotifyWindow)

  mainWindow.once('ready-to-show', () => {
    mainWindow.show()
    mainWindow.webContents.send('bladevault:update-status', updateStatus)
    void showWhatsNew(mainWindow).catch(() => {})
  })

  if (SMOKE_TEST_MODE) {
    const timeout = setTimeout(() => {
      process.exitCode = 1
      app.quit()
    }, 60000)

    mainWindow.webContents.once('did-finish-load', () => {
      clearTimeout(timeout)
      setTimeout(() => app.quit(), 1200)
    })
  }

  await mainWindow.loadURL(
    pathname ? new URL(pathname, startUrl).toString() : startUrl,
  )
}

let serverStopBeforeQuit = null
app.on('before-quit', (event) => {
  isQuitting = true
  if (![...liveServerChildren].some((child) => !childHasExited(child))) {
    return
  }
  // Hold the quit until the embedded server is gone, then quit again.
  event.preventDefault()
  if (serverStopBeforeQuit) return
  serverStopBeforeQuit = Promise.all([
    stopEmbeddedServerAndWait(),
    ...[...liveServerChildren].map((child) =>
      waitForChildExit(child, SERVER_STOP_GRACE_MS + SERVER_KILL_WAIT_MS),
    ),
  ])
    .catch(() => {})
    .finally(() => {
      for (const child of liveServerChildren) {
        if (!childHasExited(child)) child.kill('SIGKILL')
      }
      liveServerChildren.clear()
      serverStopBeforeQuit = null
      app.quit()
    })
})

// Last resort (app.exit, an uncaught error): never leave a server behind.
process.on('exit', () => {
  for (const child of liveServerChildren) {
    if (!childHasExited(child)) child.kill('SIGKILL')
  }
})

app.on('browser-window-created', (_event, window) => {
  wireAppContextMenu(window)
})

app.on('window-all-closed', () => {
  if (isInstallingUpdate || keepsRunningInBackground()) {
    return
  }

  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('second-instance', () => {
  void showMainWindow().catch((error) => showStartupError(error))
})

app.on('activate', async () => {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
    mainWindow.show()
    return
  }
  if (BrowserWindow.getAllWindows().length === 0) {
    try {
      await ensureMainWindow()
    } catch (error) {
      showStartupError(error)
    }
  }
})

app
  .whenReady()
  .then(async () => {
    appendUpdateDebug('app_ready', {
      pid: process.pid,
      version: app.getVersion(),
      updateDebugEnabled: UPDATE_DEBUG_ENABLED,
      startUrl: DEV_SERVER_URL,
      forceProductionServer: FORCE_PRODUCTION_SERVER,
      smokeTestMode: SMOKE_TEST_MODE,
    })

    if (isSecondInstance) {
      return
    }

    if (await askForErrorReportingConsent()) {
      return
    }

    syncTray()
    watchPowerState()
    if (!SMOKE_TEST_MODE) {
      setInterval(() => {
        void pollPriceNotifications()
      }, priceNotifier.PRICE_NOTIFY_POLL_MS)
    }

    const runInitialUpdateFlow = () => {
      if (SKIP_UPDATE_CHECK) {
        appendUpdateDebug('initial_update_check_skipped')
        return
      }

      if (UPDATE_AUTO_TEST) {
        void runUpdateAutoTest().catch((error) => {
          const message = error instanceof Error ? error.message : String(error)
          appendUpdateDebug('autotest_failed', { message })
          publishUpdateStatus({ status: 'error', message })
        })
        return
      }

      void checkForUpdates().catch((error) => {
        const message = error instanceof Error ? error.message : String(error)
        appendUpdateDebug('initial_check_for_updates_failed', { message })
        publishUpdateStatus({ status: 'error', message })
      })
    }

    runInitialUpdateFlow()

    try {
      await ensureMainWindow()
    } catch (error) {
      showStartupError(error)
    }
  })
  .catch((error) => {
    showStartupError(error)
  })
