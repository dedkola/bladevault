import { randomUUID } from 'node:crypto'
import { constants, createReadStream, createWriteStream } from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import Database from 'better-sqlite3'
import * as tar from 'tar'
import type { CloudBackupProvider } from '@/lib/cloud-backup-providers'
import {
  CLOUD_BACKUP_PROVIDERS,
  getCloudBackupProviderLabel,
  IDLE_CLOUD_BACKUP_JOB,
  joinCloudBackupProviderLabels,
  type CloudBackupJobState,
  type CloudBackupProviderId,
  type CloudBackupProviderResult,
} from '@/lib/cloud-backup-shared'
import { getLocalDataDirPath, getLocalDb } from '@/lib/local-db'
import { resolveLocalImagePath } from '@/lib/local-image-path'
import { getSettings } from '@/lib/settings'
import {
  getSystemMessages,
  refreshSystemMessage,
  reportSystemMessage,
  resolveSystemMessages,
} from '@/lib/system-message-store'
import { getVaultGeneration } from '@/lib/vault-access'
import {
  tryBeginVaultOperation,
  VaultOperationBusyError,
} from '@/lib/vault-operation'

const JOBS_SYMBOL = Symbol.for('bladevault.cloud-backup-jobs')
type JobRegistry = Map<string, CloudBackupJobState>

function getJobs(): JobRegistry {
  const runtime = globalThis as typeof globalThis & {
    [JOBS_SYMBOL]?: JobRegistry
  }
  return (runtime[JOBS_SYMBOL] ??= new Map())
}

function shouldIgnoreEntry(name: string) {
  return (
    name === '__webpage_drafts' ||
    name === '.DS_Store' ||
    name === '__MACOSX' ||
    name.startsWith('._')
  )
}

const CLONE_FALLBACK_CODES = new Set([
  'EXDEV',
  'ENOTSUP',
  'EOPNOTSUPP',
  'ENOSYS',
  'EINVAL',
])

async function stageBackupFiles(
  sourceDir: string,
  destinationDir: string,
  liveDatabasePath: string,
) {
  const entries = await fs.readdir(sourceDir, { withFileTypes: true })
  for (const entry of entries) {
    if (shouldIgnoreEntry(entry.name)) continue
    const sourcePath = path.join(sourceDir, entry.name)
    const destinationPath = path.join(destinationDir, entry.name)
    if (
      sourcePath === liveDatabasePath ||
      sourcePath === `${liveDatabasePath}-wal` ||
      sourcePath === `${liveDatabasePath}-shm`
    )
      continue

    if (entry.isDirectory()) {
      await fs.mkdir(destinationPath, { recursive: true })
      await stageBackupFiles(sourcePath, destinationPath, liveDatabasePath)
    } else if (entry.isFile()) {
      try {
        await fs.copyFile(
          sourcePath,
          destinationPath,
          constants.COPYFILE_FICLONE_FORCE,
        )
      } catch (error) {
        if (
          !error ||
          typeof error !== 'object' ||
          !('code' in error) ||
          !CLONE_FALLBACK_CODES.has(String(error.code))
        ) {
          throw error
        }
        // Stream fallback copies with backpressure when clones are unsupported.
        await pipeline(
          createReadStream(sourcePath, { highWaterMark: 64 * 1024 }),
          createWriteStream(destinationPath, { mode: 0o600 }),
        )
      }
    } else if (entry.isSymbolicLink()) {
      // Retain the full-folder archive's treatment of ancillary symlinks.
      // Referenced collection images must be regular files during validation.
      await fs.cp(sourcePath, destinationPath, { dereference: false })
    } else {
      throw new Error(
        'The local data folder contains an unsupported backup file.',
      )
    }
  }
}

async function createSnapshotArchive(
  database: Database.Database,
  dataDir: string,
  tempRoot: string,
  archivePath: string,
) {
  const topDir = path.basename(dataDir)
  const stagingRoot = path.join(tempRoot, 'staging')
  const snapshotDir = path.join(stagingRoot, topDir)
  const snapshotPath = path.join(snapshotDir, 'bladevault.sqlite')
  const liveDatabasePath = path.join(dataDir, 'bladevault.sqlite')
  // Copy-on-write clones protect the archive from subsequent image replacements
  // and deletion. Unsupported filesystems use a stream copy with backpressure.
  // A mutation between the database snapshot and staging may remove a referenced
  // file; retry a fresh snapshot rather than upload an incomplete backup.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await fs.rm(snapshotDir, { recursive: true, force: true })
    await fs.mkdir(snapshotDir, { recursive: true })
    try {
      // Include edits during the SQLite snapshot in the revision check; a file
      // path reused immediately after it completes must trigger a fresh snapshot.
      const revision = getDatabaseRevision(database)
      // SQLite's online backup yields between bounded batches and keeps the live
      // connection open, so collection reads and edits remain available.
      await database.backup(snapshotPath, { progress: () => 100 })
      await stageBackupFiles(dataDir, snapshotDir, liveDatabasePath)
      await validateSnapshotImages(snapshotPath, snapshotDir, dataDir)
      if (getDatabaseRevision(database) !== revision) {
        throw Object.assign(
          new Error('Collection changed while staging backup.'),
          {
            code: 'BACKUP_SOURCE_CHANGED',
          },
        )
      }
      break
    } catch (error) {
      if (
        attempt === 2 ||
        !error ||
        typeof error !== 'object' ||
        !('code' in error) ||
        (error.code !== 'ENOENT' && error.code !== 'BACKUP_SOURCE_CHANGED')
      ) {
        throw error
      }
    }
  }

  await tar.create(
    {
      cwd: stagingRoot,
      file: archivePath,
      mode: 0o600,
      gzip: { level: 1 },
      portable: true,
      strict: true,
      jobs: 1,
      maxReadSize: 64 * 1024,
    },
    [topDir],
  )
}

function getDatabaseRevision(database: Database.Database): string {
  const { changes } = database
    .prepare('SELECT total_changes() AS changes')
    .get() as { changes: number }
  const dataVersion = database.pragma('data_version', { simple: true })
  return `${changes}:${dataVersion}`
}

async function validateSnapshotImages(
  snapshotPath: string,
  snapshotDir: string,
  dataDir: string,
) {
  if (getLocalDataDirPath() !== dataDir) {
    throw new Error(
      'Local data changed during backup. Back up this vault again.',
    )
  }
  const snapshot = new Database(snapshotPath, {
    readonly: true,
    fileMustExist: true,
  })
  try {
    const rows = snapshot.prepare('SELECT images FROM knives').all() as Array<{
      images: string
    }>
    for (const { images } of rows) {
      for (const image of JSON.parse(images) as string[]) {
        if (image.startsWith('http://') || image.startsWith('https://'))
          continue
        const livePath = resolveLocalImagePath(image)
        if (image.split('/').some(shouldIgnoreEntry)) {
          throw new Error(
            'A collection image points to an excluded backup directory.',
          )
        }
        const stagedPath = path.join(
          snapshotDir,
          path.relative(dataDir, livePath),
        )
        const stat = await fs.lstat(stagedPath)
        if (!stat.isFile()) {
          throw new Error('A collection image is not a regular file.')
        }
      }
    }
  } finally {
    snapshot.close()
  }
}

type JobOutcome = Pick<
  CloudBackupJobState,
  'status' | 'message' | 'provider' | 'results'
>

// Sums up the uploads: the job succeeds only when every cloud got the backup.
function summarizeBackup(
  providers: CloudBackupProvider[],
  results: CloudBackupProviderResult[],
  failure: string | null,
): JobOutcome {
  const single = providers.length === 1 ? providers[0].id : null
  if (failure) {
    return { status: 'error', message: failure, provider: single, results }
  }
  const failed = results.filter((result) => result.status === 'error')
  if (failed.length === 0) {
    return { status: 'success', message: null, provider: single, results }
  }
  if (failed.length === 1) {
    return {
      status: 'error',
      message: failed[0].message,
      provider: failed[0].provider,
      results,
    }
  }
  return {
    status: 'error',
    message: failed
      .map(
        ({ provider, message }) =>
          `${getCloudBackupProviderLabel(provider)}: ${(message ?? 'backup failed').replace(/\.$/, '')}`,
      )
      .join('. ')
      .concat('.'),
    provider: null,
    results,
  }
}

async function runCloudBackupJob(
  job: CloudBackupJobState,
  providers: CloudBackupProvider[],
  dataDir: string,
  database: Database.Database,
) {
  let tempRoot: string | null = null
  const results: CloudBackupProviderResult[] = []
  // A restore from another process replaces the vault without this process's
  // lock; the archive then must not reach any further cloud.
  const generation = getVaultGeneration(dataDir)
  const assertSameVault = () => {
    if (
      !database.open ||
      getLocalDataDirPath() !== dataDir ||
      getVaultGeneration(dataDir) !== generation
    ) {
      throw new Error(
        'Local data changed during backup. Back up this vault again.',
      )
    }
  }
  // Set when the archive itself could not be made or cleaned up.
  let failure: string | null = null
  try {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'bladevault-cloud-job-'))
    const archivePath = path.join(tempRoot, 'bladevault-data.tar.gz')
    await createSnapshotArchive(database, dataDir, tempRoot, archivePath)
    assertSameVault()
    job.phase = 'uploading'
    // One archive goes to each cloud in turn, never in parallel. A failed
    // upload is noted and the next cloud still gets the backup.
    for (const provider of providers) {
      assertSameVault()
      job.provider = provider.id
      try {
        await provider.upload(archivePath, dataDir)
        results.push({
          provider: provider.id,
          status: 'success',
          message: null,
        })
      } catch (error) {
        results.push({
          provider: provider.id,
          status: 'error',
          message:
            error instanceof Error
              ? error.message
              : `${provider.label} backup failed.`,
        })
      }
      job.results = [...results]
    }
  } catch (error) {
    failure =
      error instanceof Error
        ? error.message
        : `${providers.length === 1 ? providers[0].label : 'Cloud'} backup failed.`
  } finally {
    if (tempRoot) {
      try {
        await fs.rm(tempRoot, { recursive: true, force: true })
      } catch {
        failure = 'Could not remove temporary backup files.'
      }
    }
    const outcome = summarizeBackup(providers, results, failure)
    await recordBackupResult(outcome, providers, dataDir, database)
    Object.assign(job, outcome)
    job.phase = null
  }
}

// The one open "backup failed" note names the clouds whose last backup
// failed: "Google Drive backup failed", "Dropbox backup failed", or "Cloud
// backup failed" for both. Its title is the record of which clouds those are.
function failureTitle(failing: readonly CloudBackupProviderId[]): string {
  return `${failing.length === 1 ? getCloudBackupProviderLabel(failing[0]) : 'Cloud'} backup failed`
}

function cloudsInFailureTitle(title: string): CloudBackupProviderId[] {
  if (title.startsWith('Cloud ')) return [...CLOUD_BACKUP_PROVIDERS]
  return CLOUD_BACKUP_PROVIDERS.filter((id) =>
    title.startsWith(`${getCloudBackupProviderLabel(id)} `),
  )
}

/**
 * A cloud stays in the failure note until a backup to that cloud works, so a
 * backup to another cloud, for example after the failing one lost its
 * sign-in, never clears it.
 */
async function recordFailingClouds(
  outcome: JobOutcome,
  providers: CloudBackupProvider[],
) {
  const succeeded = outcome.results
    .filter((result) => result.status === 'success')
    .map((result) => result.provider)
  const failedNow = providers
    .map(({ id }) => id)
    .filter((id) => outcome.status === 'error' && !succeeded.includes(id))
  const open = (await getSystemMessages()).find(
    (row) => row.kind === 'backup-failed' && !row.resolvedAt,
  )
  const previous = open ? cloudsInFailureTitle(open.title) : []
  const failing = CLOUD_BACKUP_PROVIDERS.filter(
    (id) =>
      failedNow.includes(id) ||
      (previous.includes(id) && !succeeded.includes(id)),
  )
  if (failing.length === 0) {
    if (open) await resolveSystemMessages('backup-failed')
    return
  }
  if (failedNow.length > 0) {
    await reportSystemMessage({
      kind: 'backup-failed',
      title: failureTitle(failing),
      detail: outcome.message || failureTitle(failedNow) + '.',
    })
    return
  }
  // Another cloud now works; the note keeps only the one still failing.
  if (open && failing.length !== previous.length) {
    await refreshSystemMessage('backup-failed', {
      title: failureTitle(failing),
      detail: `The last backup to ${joinCloudBackupProviderLabels(failing)} failed. Back up again from Settings.`,
    })
  }
}

/**
 * Keeps a failed backup in the Inbox until a later backup works, and, when
 * turned on in Settings → Notifications, notes each finished backup. Runs
 * before the job reports its result, so the Inbox already has it when the app
 * asks.
 */
async function recordBackupResult(
  outcome: JobOutcome,
  providers: CloudBackupProvider[],
  dataDir: string,
  database: Database.Database,
) {
  // A restore or vault switch during the backup leaves this vault alone.
  if (!database.open || getLocalDataDirPath() !== dataDir) return
  try {
    await recordFailingClouds(outcome, providers)
    if (
      outcome.status === 'success' &&
      getSettings().backupNotifications.backup
    ) {
      const saved = joinCloudBackupProviderLabels(providers.map(({ id }) => id))
      // Each finished backup replaces the last note instead of counting up.
      await resolveSystemMessages('backup-success')
      await reportSystemMessage({
        kind: 'backup-success',
        title: `${providers.length === 1 ? providers[0].label : 'Cloud'} backup finished`,
        detail: `Your collection and photos are saved in ${saved}.`,
      })
    }
  } catch {
    // The Inbox is a convenience; the job state still reports the result.
  }
}

export function getCloudBackupJobState(): CloudBackupJobState {
  const job = getJobs().get(getLocalDataDirPath())
  return job ? { ...job } : { ...IDLE_CLOUD_BACKUP_JOB }
}

// The route picks the clouds, in upload order; the job starts without
// yielding so the running-job check and the vault operation are taken
// together.
export function startCloudBackupJob(
  providers: CloudBackupProvider[],
): CloudBackupJobState {
  if (providers.length === 0) throw new Error('No cloud to back up to.')
  const dataDir = getLocalDataDirPath()
  const jobs = getJobs()
  const current = jobs.get(dataDir)
  if (current?.status === 'running') return { ...current }
  const release = tryBeginVaultOperation()
  if (!release) throw new VaultOperationBusyError()
  let database: Database.Database
  try {
    database = getLocalDb()
  } catch (error) {
    release()
    throw error
  }
  const job: CloudBackupJobState = {
    id: randomUUID(),
    status: 'running',
    phase: 'preparing',
    provider: providers[0].id,
    providers: providers.map(({ id }) => id),
    results: [],
    message: null,
  }
  jobs.set(dataDir, job)
  // The local Node process owns this work. Neither the POST request's signal nor
  // the lifetime of the Settings page is used by the backup job.
  setImmediate(() => {
    void runCloudBackupJob(job, providers, dataDir, database).finally(release)
  })
  return { ...job }
}
