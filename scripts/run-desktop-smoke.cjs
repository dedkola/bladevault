const assert = require('assert/strict')
const { spawn } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { _electron: electron } = require('playwright')

const projectRoot = process.cwd()
const electronPackageDir = path.dirname(
  require.resolve('electron/package.json'),
)
const electronInstallScript = require.resolve('electron/install.js')
const smokeWorkerFlag = '--smoke-worker'
const smokeWorkerTimeoutMs = 180000
const electronShutdownTimeoutMs = 15000
const forcedShutdownTimeoutMs = 10000
const windowLifecycleTimeoutMs = 30000

function logStage(message) {
  console.log(`[desktop-smoke ${new Date().toISOString()}] ${message}`)
}

function isProcessExited(child) {
  return child.exitCode !== null || child.signalCode !== null
}

function waitForProcessExit(child) {
  if (isProcessExited(child)) {
    return Promise.resolve()
  }

  return new Promise((resolve) => child.once('exit', resolve))
}

function withStageTimeout(promise, timeoutMs, stage) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      const error = new Error(`${stage} timed out after ${timeoutMs}ms.`)
      error.code = 'BLADEVAULT_SMOKE_STAGE_TIMEOUT'
      reject(error)
    }, timeoutMs)

    Promise.resolve(promise).then(
      (value) => {
        clearTimeout(timeout)
        resolve(value)
      },
      (error) => {
        clearTimeout(timeout)
        reject(error)
      },
    )
  })
}

async function waitForNoElectronWindows(electronApp, stage) {
  await withStageTimeout(
    electronApp.evaluate(async ({ BrowserWindow }) => {
      while (BrowserWindow.getAllWindows().length > 0) {
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
    }),
    windowLifecycleTimeoutMs,
    stage,
  )
}

function killProcessTree(child) {
  if (!child.pid || isProcessExited(child)) {
    return
  }

  if (process.platform !== 'win32') {
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {
      child.kill('SIGKILL')
    }
    return
  }

  const killer = spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], {
    stdio: 'ignore',
  })
  killer.once('error', () => child.kill('SIGKILL'))
  killer.once('exit', (code) => {
    if (code !== 0 && child.exitCode === null) {
      child.kill('SIGKILL')
    }
  })
}

function runSmokeWorker(attempt, attempts) {
  return new Promise((resolve, reject) => {
    console.log(
      `Starting desktop smoke worker (attempt ${attempt}/${attempts})...`,
    )
    const child = spawn(process.execPath, [__filename, smokeWorkerFlag], {
      cwd: projectRoot,
      detached: process.platform !== 'win32',
      env: process.env,
      stdio: 'inherit',
    })
    let timedOut = false
    const timeout = setTimeout(() => {
      timedOut = true
      console.error(
        `Desktop smoke worker timed out after ${smokeWorkerTimeoutMs}ms.`,
      )
      killProcessTree(child)
      setTimeout(() => {
        if (child.exitCode === null) {
          child.kill('SIGKILL')
          child.unref()
          reject(
            new Error(
              `Desktop smoke worker did not exit after its process tree was terminated.`,
            ),
          )
        }
      }, 10000).unref()
    }, smokeWorkerTimeoutMs)

    child.once('error', (error) => {
      clearTimeout(timeout)
      reject(error)
    })
    child.once('exit', (code, signal) => {
      clearTimeout(timeout)
      if (timedOut) {
        reject(
          new Error(
            `Desktop smoke worker was terminated after ${smokeWorkerTimeoutMs}ms.`,
          ),
        )
      } else if (code === 0) {
        resolve()
      } else {
        reject(new Error(`Desktop smoke worker exited with ${code ?? signal}.`))
      }
    })
  })
}

async function runSmokeWithRetries() {
  const attempts = process.platform === 'win32' ? 2 : 1
  let lastError

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      await runSmokeWorker(attempt, attempts)
      return
    } catch (error) {
      lastError = error
      if (attempt < attempts) {
        console.warn(
          `Desktop smoke worker attempt ${attempt} failed; retrying with a fresh process.`,
        )
      }
    }
  }

  throw lastError
}

function installElectronBinary(timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [electronInstallScript], {
      cwd: projectRoot,
      env: process.env,
      stdio: 'inherit',
    })
    let timedOut = false
    const timeout = setTimeout(() => {
      timedOut = true
      killProcessTree(child)
    }, timeoutMs)

    child.once('error', (error) => {
      clearTimeout(timeout)
      reject(error)
    })
    child.once('exit', (code, signal) => {
      clearTimeout(timeout)
      if (timedOut) {
        reject(
          new Error(
            `Electron binary installation timed out after ${timeoutMs}ms.`,
          ),
        )
      } else if (code === 0) {
        resolve()
      } else {
        reject(
          new Error(
            `Electron binary installation exited with ${code ?? signal}.`,
          ),
        )
      }
    })
  })
}

async function ensureElectronExecutable() {
  let lastError

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      console.log(`Preparing Electron binary (attempt ${attempt}/2)...`)
      await installElectronBinary()
      const relativeExecutablePath = fs
        .readFileSync(path.join(electronPackageDir, 'path.txt'), 'utf8')
        .trim()
      const executablePath = path.join(
        electronPackageDir,
        'dist',
        relativeExecutablePath,
      )
      if (!fs.existsSync(executablePath)) {
        throw new Error(`Electron executable is missing at ${executablePath}.`)
      }
      console.log('Electron binary is ready.')
      return executablePath
    } catch (error) {
      lastError = error
      if (attempt < 2) {
        console.warn(`Electron binary installation attempt ${attempt} failed.`)
      }
    }
  }

  throw lastError
}

async function main() {
  const dataDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'bladevault-electron-smoke-'),
  )
  // Settings such as background mode live in Electron's user-data folder, not
  // in the vault. Each run gets its own, so it starts from the defaults and
  // never reads or changes the developer's real one.
  const userDataDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'bladevault-electron-smoke-user-data-'),
  )
  const pageErrors = []
  let electronApp = null

  try {
    const executablePath = await ensureElectronExecutable()
    console.log('Launching Electron smoke application...')
    electronApp = await electron.launch({
      args: [
        '.',
        // Electron applies this before electron/main.cjs runs.
        `--user-data-dir=${userDataDir}`,
        ...(process.platform === 'win32'
          ? ['--disable-gpu', '--disable-software-rasterizer']
          : process.platform === 'linux'
            ? // CI containers have no setuid chrome-sandbox helper.
              ['--no-sandbox', '--disable-gpu', '--disable-software-rasterizer']
            : []),
      ],
      cwd: projectRoot,
      executablePath,
      env: {
        ...process.env,
        BLADEVAULT_DATA_DIR: dataDir,
        BLADEVAULT_DESKTOP_PORT: '0',
        BLADEVAULT_FORCE_PROD_SERVER: '1',
        BLADEVAULT_SKIP_UPDATE_CHECK: '1',
        NEXT_TELEMETRY_DISABLED: '1',
      },
      timeout: 120000,
    })
    assert.equal(
      fs.realpathSync.native(
        await electronApp.evaluate(({ app }) => app.getPath('userData')),
      ),
      fs.realpathSync.native(userDataDir),
    )
    let window = await electronApp.firstWindow({ timeout: 60000 })
    window.on('pageerror', (error) => pageErrors.push(error.message))
    await window.waitForLoadState('domcontentloaded')
    assert.equal(await window.title(), 'BladeVault | Knife Collection')
    await window.getByRole('heading', { name: 'Collection Insights' }).waitFor()

    const boundary = await window.evaluate(async () => ({
      bridgeKeys: Object.keys(window.bladevaultDesktop ?? {}).sort(),
      scrapeBrowserKeys: Object.keys(
        window.bladevaultDesktop?.scrapeBrowser ?? {},
      ).sort(),
      claudeDesktopKeys: Object.keys(
        window.bladevaultDesktop?.claudeDesktop ?? {},
      ).sort(),
      hasNodeProcess: typeof window.process !== 'undefined',
      hasRequire: typeof window.require !== 'undefined',
    }))
    assert.deepEqual(boundary.bridgeKeys, [
      'checkForUpdates',
      'claudeDesktop',
      'downloadUpdate',
      'getBackgroundMode',
      'getPriceNotifications',
      'getUpdateStatus',
      'installUpdate',
      'onUpdateStatus',
      'reloadWindow',
      'saveBackupFile',
      'scrapeBrowser',
      'selectDirectory',
      'setBackgroundMode',
      'setPriceNotifications',
    ])
    assert.deepEqual(boundary.scrapeBrowserKeys, [
      'cancel',
      'capture',
      'fetchImages',
      'open',
    ])
    assert.deepEqual(boundary.claudeDesktopKeys, ['connect'])
    assert.equal(boundary.hasNodeProcess, false)
    assert.equal(boundary.hasRequire, false)

    const initial = await window.evaluate(async () => {
      const response = await fetch('/api/knives', { cache: 'no-store' })
      return { body: await response.json(), status: response.status }
    })
    assert.equal(initial.status, 200)
    assert.deepEqual(initial.body.knives, [])

    const mcpStatus = await window.evaluate(async () => {
      const response = await fetch('/api/settings/mcp', { cache: 'no-store' })
      return { body: await response.json(), status: response.status }
    })
    assert.equal(mcpStatus.status, 200)
    assert.equal(mcpStatus.body.mcp.stdio.env.BLADEVAULT_DATA_DIR, dataDir)
    assert.equal(mcpStatus.body.mcp.stdio.env.ELECTRON_RUN_AS_NODE, '1')
    assert.equal(
      mcpStatus.body.mcp.stdio.args[0].endsWith('bladevault-mcp.mjs'),
      true,
    )

    const created = await window.evaluate(async () => {
      const response = await fetch('/api/knives', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Electron Smoke',
          brand: 'BladeVault',
        }),
      })
      return { body: await response.json(), status: response.status }
    })
    assert.equal(created.status, 200)
    assert.equal(created.body.knife.id, 'electron-smoke')

    const savedComparisons = await window.evaluate(async () => {
      const response = await fetch('/api/comparisons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          name: 'Desktop comparison',
          ids: ['electron-smoke'],
        }),
      })
      return { body: await response.json(), status: response.status }
    })
    assert.equal(savedComparisons.status, 200)
    assert.deepEqual(savedComparisons.body.lists[0].ids, ['electron-smoke'])

    await window.reload({ waitUntil: 'domcontentloaded' })
    await window.getByRole('heading', { name: 'Collection Insights' }).waitFor()
    const persisted = await window.evaluate(async () => {
      const response = await fetch('/api/knives', { cache: 'no-store' })
      return { body: await response.json(), status: response.status }
    })
    assert.equal(persisted.status, 200)
    assert.deepEqual(
      persisted.body.knives.map((knife) => knife.id),
      ['electron-smoke'],
    )

    const restoredOnly = await window.evaluate(async () => {
      const response = await fetch('/api/knives', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Restored Route Knife',
          brand: 'BladeVault',
        }),
      })
      return { body: await response.json(), status: response.status }
    })
    assert.equal(restoredOnly.status, 200)
    assert.equal(restoredOnly.body.knife.id, 'restored-route-knife')

    const origin = new URL(window.url()).origin
    const archiveResponse = await window
      .context()
      .request.get(`${origin}/api/cloud-backup/archive`)
    assert.equal(archiveResponse.status(), 200)
    const archive = await archiveResponse.body()

    const deleted = await window
      .context()
      .request.delete(`${origin}/api/knives/${restoredOnly.body.knife.id}`)
    assert.equal(deleted.status(), 200)

    await window.goto(`${origin}/collection/${created.body.knife.id}`, {
      waitUntil: 'domcontentloaded',
    })
    await window.getByRole('heading', { name: 'Electron Smoke' }).waitFor()

    const restored = await window
      .context()
      .request.put(`${origin}/api/cloud-backup/archive`, { data: archive })
    assert.equal(restored.status(), 200)

    await window.goto(`${origin}/collection/${restoredOnly.body.knife.id}`, {
      waitUntil: 'domcontentloaded',
    })
    await window
      .getByRole('heading', { name: 'Restored Route Knife' })
      .waitFor()

    if (process.platform === 'darwin') {
      const initialOrigin = new URL(window.url()).origin
      logStage('macOS window lifecycle: closing the initial window.')
      await withStageTimeout(
        window.close(),
        windowLifecycleTimeoutMs,
        'macOS window lifecycle: initial window close',
      )
      await waitForNoElectronWindows(
        electronApp,
        'macOS window lifecycle: waiting for all windows to close',
      )
      logStage('macOS window lifecycle: emitting app activation.')
      const reopenedWindow = withStageTimeout(
        electronApp.waitForEvent('window'),
        windowLifecycleTimeoutMs,
        'macOS window lifecycle: reopened window',
      )
      await electronApp.evaluate(({ app }) => app.emit('activate'))
      window = await reopenedWindow
      window.on('pageerror', (error) => pageErrors.push(error.message))
      await withStageTimeout(
        window.waitForLoadState('domcontentloaded'),
        windowLifecycleTimeoutMs,
        'macOS window lifecycle: reopened window load',
      )
      assert.equal(new URL(window.url()).origin, initialOrigin)
      logStage('macOS window lifecycle: reopened window is ready.')
    }

    const restoredComparisons = await window.evaluate(async () => {
      const response = await fetch('/api/comparisons', { cache: 'no-store' })
      return response.json()
    })
    assert.deepEqual(
      restoredComparisons.lists.map((list) => ({
        name: list.name,
        ids: list.ids,
      })),
      [{ name: 'Desktop comparison', ids: ['electron-smoke'] }],
    )

    // The temporary user-data folder has no saved choice, so this starts off.
    logStage('Price notifications: the choice round-trips through preload.')
    assert.equal(
      (
        await window.evaluate(() =>
          window.bladevaultDesktop.getPriceNotifications(),
        )
      ).enabled,
      false,
    )
    assert.equal(
      (
        await window.evaluate(() =>
          window.bladevaultDesktop.setPriceNotifications(true),
        )
      ).enabled,
      true,
    )
    await window.evaluate(() =>
      window.bladevaultDesktop.setPriceNotifications(false),
    )
    const desktopAlerts = await window.evaluate(async () => {
      const response = await fetch(
        '/api/price-notifications/desktop?since=2000-01-01T00:00:00.000Z',
      )
      return { status: response.status, body: await response.json() }
    })
    assert.equal(desktopAlerts.status, 200)
    assert.ok(Array.isArray(desktopAlerts.body.alerts))

    // Like price notifications, this starts off and is saved only in the
    // temporary user-data folder.
    logStage('Background mode: closing the window keeps BladeVault running.')
    assert.equal(
      await window.evaluate(() => window.bladevaultDesktop.getBackgroundMode()),
      false,
    )
    assert.equal(
      await window.evaluate(() =>
        window.bladevaultDesktop.setBackgroundMode(true),
      ),
      true,
    )
    await electronApp.evaluate(({ BrowserWindow }) => {
      for (const appWindow of BrowserWindow.getAllWindows()) appWindow.close()
    })
    await withStageTimeout(
      electronApp.evaluate(async ({ BrowserWindow }) => {
        while (BrowserWindow.getAllWindows().some((item) => item.isVisible())) {
          await new Promise((resolve) => setTimeout(resolve, 50))
        }
      }),
      windowLifecycleTimeoutMs,
      'Background mode: waiting for the window to hide',
    )
    assert.equal(
      await electronApp.evaluate(
        ({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
      ),
      1,
    )
    const backgroundServer = await window.evaluate(async () => {
      const response = await fetch('/api/knives', { cache: 'no-store' })
      return response.status
    })
    assert.equal(backgroundServer, 200)
    // Opening BladeVault again (tray, dock or a second launch) shows the
    // same window.
    await electronApp.evaluate(({ app }) => app.emit('second-instance'))
    await withStageTimeout(
      electronApp.evaluate(async ({ BrowserWindow }) => {
        while (
          !BrowserWindow.getAllWindows().some((item) => item.isVisible())
        ) {
          await new Promise((resolve) => setTimeout(resolve, 50))
        }
      }),
      windowLifecycleTimeoutMs,
      'Background mode: waiting for the window to show',
    )
    assert.equal(
      await window.evaluate(() =>
        window.bladevaultDesktop.setBackgroundMode(false),
      ),
      false,
    )
    logStage('Background mode: window hid and came back.')

    // App lock itself is covered by tests/integration/app-lock.test.ts; this
    // checks only the desktop-specific part: the preload backup bridge still
    // authenticates while a password is set.
    console.log('Checking authenticated desktop backup with App lock on...')
    const enableLock = await window.evaluate(async () => {
      const response = await fetch('/api/app-lock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'set-password',
          password: 'desktop-test',
          confirmPassword: 'desktop-test',
        }),
      })
      return response.status
    })
    assert.equal(enableLock, 200)

    const lockedBackupPath = path.join(dataDir, 'desktop-lock-backup.zip')
    await electronApp.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath })
    }, lockedBackupPath)
    assert.equal(
      await window.evaluate(() =>
        window.bladevaultDesktop.saveBackupFile('lock-backup.zip'),
      ),
      true,
    )
    assert.equal(fs.statSync(lockedBackupPath).size > 0, true)
    fs.unlinkSync(lockedBackupPath)

    assert.deepEqual(pageErrors, [])

    console.log(
      'Desktop smoke passed: API, comparisons, SQLite, restore, reload, background mode, authenticated backup, and preload boundary.',
    )
  } catch (error) {
    // Print the failure before cleanup: if cleanup stalls, the parent kills
    // this worker and the original error would otherwise never be shown.
    console.error(error instanceof Error ? error.stack : error)
    throw error
  } finally {
    if (electronApp) {
      const electronProcess = electronApp.process()
      await withStageTimeout(
        electronApp.evaluate(({ app }) => app.emit('before-quit')),
        electronShutdownTimeoutMs,
        'Final cleanup: before-quit',
      ).catch((error) => {
        logStage(
          `Final cleanup: before-quit did not settle (${error instanceof Error ? error.message : error}).`,
        )
      })
      if (!isProcessExited(electronProcess)) {
        const exited = waitForProcessExit(electronProcess)
        logStage('Final cleanup: force-terminating the Electron process tree.')
        killProcessTree(electronProcess)
        await withStageTimeout(
          exited,
          forcedShutdownTimeoutMs,
          'Final cleanup: Electron process exit',
        )
      }
    }
    for (const tempDir of [dataDir, userDataDir]) {
      fs.rmSync(tempDir, {
        recursive: true,
        force: true,
        maxRetries: 20,
        retryDelay: 100,
      })
    }
  }
}

const run = process.argv.includes(smokeWorkerFlag) ? main : runSmokeWithRetries

run().catch((error) => {
  console.error(error instanceof Error ? error.stack : error)
  process.exit(1)
})
