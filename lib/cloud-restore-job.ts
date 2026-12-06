import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { prepareCloudRestoreArchive } from '@/lib/cloud-restore-archive'
import type { CloudBackupProvider } from '@/lib/cloud-backup-providers'
import { CLOUD_BACKUP_PROVIDERS } from '@/lib/cloud-backup-shared'
import {
  IDLE_CLOUD_RESTORE_JOB,
  type CloudRestoreJobState,
} from '@/lib/cloud-restore-shared'
import { replaceLocalDataFromDirectory } from '@/lib/local-data-restore'
import { getLocalDataDirPath } from '@/lib/local-db'
import { getSettings } from '@/lib/settings'
import {
  reportSystemMessage,
  resolveSystemMessages,
} from '@/lib/system-message-store'
import {
  acquireVaultRestore,
  assertVaultGeneration,
  getVaultAccessState,
  getVaultControlDir,
  type VaultRestoreLease,
  withVaultControlTransaction,
} from '@/lib/vault-access'
import {
  tryBeginVaultOperation,
  VaultOperationBusyError,
} from '@/lib/vault-operation'

const JOBS = Symbol.for('bladevault.cloud-restore-jobs')
type SavedJob = CloudRestoreJobState & { ownerPid: number }
function jobs(): Map<string, CloudRestoreJobState> {
  const runtime = globalThis as typeof globalThis & {
    [JOBS]?: Map<string, CloudRestoreJobState>
  }
  return (runtime[JOBS] ??= new Map())
}

function saveJob(job: CloudRestoreJobState, dataDir: string, starting = false) {
  const filePath = path.join(getVaultControlDir(dataDir), 'last-restore.json')
  const temporaryPath = `${filePath}.${randomUUID()}.tmp`
  withVaultControlTransaction(dataDir, () => {
    if (!starting) {
      try {
        const saved = JSON.parse(fs.readFileSync(filePath, 'utf8')) as SavedJob
        // A completed job may still be cleaning temporary files when another
        // process starts a restore. Never overwrite that newer public status.
        if (saved.id !== job.id) return
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
    }
    try {
      fs.writeFileSync(
        temporaryPath,
        JSON.stringify({ ...job, ownerPid: process.pid }),
        { mode: 0o600 },
      )
      fs.renameSync(temporaryPath, filePath)
    } finally {
      fs.rmSync(temporaryPath, { force: true })
    }
  })
}

export function getCloudRestoreJobState(): CloudRestoreJobState {
  const dataDir = getLocalDataDirPath()
  // This also completes interrupted filesystem recovery before exposing status.
  const state = getVaultAccessState(dataDir)
  const current = jobs().get(dataDir)
  try {
    const { ownerPid, ...saved } = JSON.parse(
      fs.readFileSync(
        path.join(getVaultControlDir(dataDir), 'last-restore.json'),
        'utf8',
      ),
    ) as SavedJob
    if (current?.id === saved.id) return { ...current }
    if (saved.status === 'running' && state.phase === 'idle') {
      saved.status = 'error'
      saved.phase = null
      saved.message =
        'Restore was interrupted. Your vault is available; you can retry the restore.'
    }
    // Only public status is stored. Credentials never enter the status record.
    void ownerPid
    if (
      saved.provider !== undefined &&
      !CLOUD_BACKUP_PROVIDERS.some((id) => id === saved.provider)
    )
      saved.provider = null
    return saved
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    return current ? { ...current } : { ...IDLE_CLOUD_RESTORE_JOB }
  }
}

/**
 * Notes a finished restore in the restored vault's Inbox. The choice is read
 * before the restore, since the backup brings its own settings with it.
 */
async function recordRestoreSuccess(
  dataDir: string,
  provider: CloudBackupProvider,
) {
  if (getLocalDataDirPath() !== dataDir) return
  try {
    await resolveSystemMessages('restore-success')
    await reportSystemMessage({
      kind: 'restore-success',
      title: `Restored from ${provider.label}`,
      detail: `Your collection and photos were replaced with the ${provider.label} backup.`,
    })
  } catch {
    // The Inbox is a convenience; the job state still reports the result.
  }
}

async function runJob(
  job: CloudRestoreJobState,
  provider: CloudBackupProvider,
  dataDir: string,
  lease: VaultRestoreLease,
  notifyOnSuccess: boolean,
) {
  let tempRoot: string | null = null
  try {
    await lease.waitForWriters()
    tempRoot = await fsp.mkdtemp(
      path.join(os.tmpdir(), 'bladevault-cloud-restore-'),
    )
    const archivePath = path.join(tempRoot, 'backup.tar.gz')
    await provider.download(archivePath, dataDir)
    job.phase = 'validating'
    saveJob(job, dataDir)
    const sourceDir = await prepareCloudRestoreArchive(
      archivePath,
      path.join(tempRoot, 'extract'),
    )
    if (getLocalDataDirPath() !== dataDir)
      throw new Error('The local data folder changed during restore.')
    const result = await replaceLocalDataFromDirectory(sourceDir, {
      lease,
      onApplying: () => {
        job.phase = 'applying'
        saveJob(job, dataDir)
      },
    })
    Object.assign(job, {
      status: 'success',
      phase: null,
      restoredAt: result.restoredAt,
      generation: result.generation,
      message: null,
    })
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : `${provider.label} restore failed.`
    Object.assign(job, { status: 'error', phase: null, message })
  } finally {
    lease.release()
    // Vault writes wait for the restore lease, so the note goes in after it.
    if (job.status === 'success' && notifyOnSuccess)
      await recordRestoreSuccess(dataDir, provider)
    if (tempRoot)
      await fsp.rm(tempRoot, { recursive: true, force: true }).catch(() => {})
    try {
      saveJob(job, dataDir)
    } catch {
      /* Public status remains in memory if the disk is unavailable. */
    }
  }
}

export function startCloudRestoreJob(
  provider: CloudBackupProvider,
  expectedGeneration?: string,
): {
  job: CloudRestoreJobState
  started: boolean
} {
  const dataDir = getLocalDataDirPath()
  const current = getCloudRestoreJobState()
  if (expectedGeneration) assertVaultGeneration(expectedGeneration)
  if (current.status === 'running') return { job: current, started: false }
  const releaseOperation = tryBeginVaultOperation()
  if (!releaseOperation) throw new VaultOperationBusyError()
  let notifyOnSuccess = false
  try {
    notifyOnSuccess = getSettings().backupNotifications.restore
  } catch {
    // An unreadable vault is being replaced; skip the optional note.
  }
  let lease: VaultRestoreLease | null = null
  try {
    lease = acquireVaultRestore()
    if (expectedGeneration) assertVaultGeneration(expectedGeneration)
  } catch (error) {
    lease?.release()
    releaseOperation()
    throw error
  }
  const job: CloudRestoreJobState = {
    ...IDLE_CLOUD_RESTORE_JOB,
    id: randomUUID(),
    status: 'running',
    phase: 'downloading',
    provider: provider.id,
  }
  try {
    saveJob(job, dataDir, true)
    jobs().set(dataDir, job)
  } catch (error) {
    lease.release()
    releaseOperation()
    throw error
  }
  // The Node process owns the job. The initiating request and Settings component
  // can disappear without stopping an accepted restore.
  setImmediate(() => {
    void runJob(job, provider, dataDir, lease, notifyOnSuccess)
      .finally(releaseOperation)
      .catch(() => {})
  })
  return { job: { ...job }, started: true }
}
