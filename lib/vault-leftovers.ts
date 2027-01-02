import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import {
  getExistingDbKnifeCount,
  getLocalDataDirPath,
  VAULT_ENTRY_NAMES,
} from '@/lib/local-db'
import { clearCommittedRestoreJournal } from '@/lib/local-restore-recovery'
import {
  getVaultAccessState,
  withVaultControlTransaction,
} from '@/lib/vault-access'

// A restore moves the previous vault aside so it can be rolled back while the
// new one is installed. Once the restore is over that folder is a full copy of
// the old vault which nothing reads, so it must not stay on disk. Names are
// matched exactly: anything else next to them belongs to the user.
const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}'
const PREVIOUS_VAULT = new RegExp(
  `^\\._bladevault-before-restore-\\d{13}-${UUID}\\.bak$`,
)
const RESTORE_STAGE = new RegExp(`^\\._bladevault-restore-stage-${UUID}$`)
// Versions before 1.4.4 kept the copy next to the data folder instead, as
// `<data folder>.before-restore-<timestamp>.bak`.
const LEGACY_SUFFIX = /^\.before-restore-\d{13}\.bak$/

// Backups and restores work in these system temp folders and remove them when
// they finish. Quitting the app midway leaves the folder behind, and Windows
// does not clear its temp folder. Keep in step with the mkdtemp() calls in
// lib/cloud-*-job.ts and app/api/*-backup/archive/route.ts.
const TEMP_FOLDER =
  /^bladevault-(?:cloud-job|cloud-restore|local-backup-export|local-backup-inspect|local-backup-restore|backup-import|backup-export|backup-upload-import)-[A-Za-z0-9]{6}$/
// Another running BladeVault may be working in a recent temp or stage folder.
const WORK_FOLDER_MAX_AGE_MS = 24 * 60 * 60 * 1000

// Earlier versions moved everything in the data folder into the copy. These
// files mean nothing on their own; any other file in a copy is kept.
const SYSTEM_FILE =
  /^(?:\.DS_Store|\.gitkeep|\._.*|\.fuse_hidden[0-9a-f]+|Thumbs\.db|desktop\.ini)$/

// Another program can hold a file open for a moment, mostly on Windows. Retry
// here: the maxRetries option of rm() multiplies with every folder level.
const RETRY_DELAYS_MS = [250, 1000]
const RETRY_CODES = ['EBUSY', 'EPERM', 'ENOTEMPTY', 'EMFILE', 'ENFILE']

/** Real folders only, never links; a folder we cannot list has none. */
function listFolders(
  directory: string,
  matches: (name: string) => boolean,
): string[] {
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(directory, { withFileTypes: true })
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? ''
    if (['ENOENT', 'EACCES', 'EPERM'].includes(code)) return []
    throw error
  }
  return entries
    .filter((entry) => entry.isDirectory() && matches(entry.name))
    .map((entry) => path.join(directory, entry.name))
}

function isOld(folder: string): boolean {
  const stat = fs.statSync(folder, { throwIfNoEntry: false })
  return Boolean(stat && Date.now() - stat.mtimeMs > WORK_FOLDER_MAX_AGE_MS)
}

type VaultLeftovers = { previousVaults: string[]; stages: string[] }

function listVaultLeftovers(dataDir: string): VaultLeftovers {
  const root = path.resolve(dataDir)
  const rootName = path.basename(root)
  return {
    previousVaults: [
      ...listFolders(root, (name) => PREVIOUS_VAULT.test(name)),
      ...listFolders(
        path.dirname(root),
        (name) =>
          name.startsWith(rootName) &&
          LEGACY_SUFFIX.test(name.slice(rootName.length)),
      ),
    ],
    stages: listFolders(root, (name) => RESTORE_STAGE.test(name)).filter(isOld),
  }
}

async function remove(target: string): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await fsp.rm(target, { recursive: true, force: true })
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? ''
      if (attempt >= RETRY_DELAYS_MS.length || !RETRY_CODES.includes(code))
        throw error
      await delay(RETRY_DELAYS_MS[attempt])
    }
  }
}

/** Deletes the vault in a copy, and the copy itself if nothing else is left. */
async function removePreviousVault(folder: string): Promise<void> {
  // A copy never contains the control folder, so one that does was opened as a
  // vault of its own and may be in use.
  if (fs.existsSync(path.join(folder, '._bladevault-control'))) return
  for (const name of VAULT_ENTRY_NAMES) await remove(path.join(folder, name))
  for (const entry of await fsp.readdir(folder, { withFileTypes: true }))
    if (entry.isFile() && SYSTEM_FILE.test(entry.name))
      await remove(path.join(folder, entry.name))
  try {
    await fsp.rmdir(folder)
  } catch (error) {
    // The user's own files stay where they are.
    const code = (error as NodeJS.ErrnoException).code ?? ''
    if (!['ENOTEMPTY', 'EEXIST'].includes(code)) throw error
  }
}

async function removeEach(
  folders: string[],
  removeFolder: (folder: string) => Promise<void>,
): Promise<void> {
  // One at a time, so the app keeps its share of the disk meanwhile.
  for (const folder of folders) {
    try {
      await removeFolder(folder)
    } catch (error) {
      // Another cleanup of the same vault got there first.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
      console.warn(
        `[bladevault-cleanup] Could not remove ${path.basename(folder)}; the next start tries again.`,
        error,
      )
    }
  }
}

/**
 * Deletes what finished or interrupted restores left behind. Does nothing
 * while a restore is running or still needs recovery. Never throws: the vault
 * is complete without this, and the next start tries again.
 *
 * `onlyIfVaultHasKnives` keeps the copies when the current vault is missing,
 * unreadable or empty, because one of them may then be the only collection.
 */
export async function removeVaultLeftovers(
  dataDir: string,
  { onlyIfVaultHasKnives = false } = {},
): Promise<void> {
  try {
    // List first. Restores create these folders only while they hold the
    // restore lease, so once the vault is idle every listed folder belongs to
    // a restore that is over, and one that starts later uses new names.
    const { previousVaults, stages } = listVaultLeftovers(dataDir)
    if (previousVaults.length + stages.length === 0) return
    const removable = withVaultControlTransaction(
      dataDir,
      () =>
        getVaultAccessState(dataDir).phase === 'idle' &&
        clearCommittedRestoreJournal(dataDir) &&
        (!onlyIfVaultHasKnives || getExistingDbKnifeCount(dataDir) > 0),
    )
    if (!removable) return
    await removeEach(previousVaults, removePreviousVault)
    await removeEach(stages, remove)
  } catch (error) {
    console.warn(
      '[bladevault-cleanup] Skipped removing old restore copies; the next start tries again.',
      error,
    )
  }
}

/** Deletes temp folders of backups and restores that never got to finish. */
export async function removeStaleTempFolders(): Promise<void> {
  try {
    const folders = listFolders(os.tmpdir(), (name) => TEMP_FOLDER.test(name))
    await removeEach(folders.filter(isOld), remove)
  } catch (error) {
    console.warn(
      '[bladevault-cleanup] Skipped removing old temporary files; the next start tries again.',
      error,
    )
  }
}

/** Runs once when the server starts (instrumentation.ts). */
export async function removeLeftoversAtStartup(): Promise<void> {
  await removeVaultLeftovers(getLocalDataDirPath(), {
    onlyIfVaultHasKnives: true,
  })
  await removeStaleTempFolders()
}
