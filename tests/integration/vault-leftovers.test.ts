import { randomUUID } from 'node:crypto'
import fsSync from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { replaceLocalDataFromDirectory } from '@/lib/local-data-restore'
import { getLocalDb } from '@/lib/local-db'
import {
  getLocalRestoreJournalPath,
  type LocalRestoreJournal,
} from '@/lib/local-restore-recovery'
import { LocalStorage } from '@/lib/storage/local'
import {
  acquireVaultRestore,
  getVaultAccessState,
  getVaultControlDir,
} from '@/lib/vault-access'
import {
  removeLeftoversAtStartup,
  removeStaleTempFolders,
  removeVaultLeftovers,
} from '@/lib/vault-leftovers'
import { createTempVault, type TempVault } from '@/tests/helpers/temp-vault'

let vault: TempVault
// Holds the vault, so its parent folder belongs to this test alone.
let root: string
let dataDir: string
let temp: string
const DAY_MS = 24 * 60 * 60 * 1000
// True on macOS and Windows, where `Images` and `images` are one folder.
const ignoresCase = fsSync.existsSync(process.cwd().toUpperCase())

beforeEach(async () => {
  vault = await createTempVault('bladevault-leftovers-')
  root = vault.dataDir
  dataDir = path.join(root, 'data')
  await fs.mkdir(dataDir)
  // createTempVault() restores the original value during cleanup.
  process.env.BLADEVAULT_DATA_DIR = dataDir
  // Startup cleanup must never reach this computer's own temp folder.
  temp = path.join(root, 'temp')
  await fs.mkdir(temp)
  vi.spyOn(os, 'tmpdir').mockReturnValue(temp)
})

afterEach(async () => {
  vi.restoreAllMocks()
  await vault.cleanup()
})

async function folderWithPhoto(...segments: string[]) {
  const folder = path.join(...segments)
  await fs.mkdir(path.join(folder, 'images'), { recursive: true })
  await fs.writeFile(path.join(folder, 'images', 'photo.jpg'), 'photo')
  return folder
}

const previousVault = (timestamp = 1791964272520) =>
  folderWithPhoto(
    dataDir,
    `._bladevault-before-restore-${timestamp}-${randomUUID()}.bak`,
  )
async function age(folder: string, ageMs: number) {
  const at = new Date(Date.now() - ageMs)
  await fs.utimes(folder, at, at)
  return folder
}

const restoreStage = async (ageMs = 2 * DAY_MS) =>
  age(
    await folderWithPhoto(
      dataDir,
      `._bladevault-restore-stage-${randomUUID()}`,
    ),
    ageMs,
  )
const legacyCopy = () =>
  folderWithPhoto(root, 'data.before-restore-1790584074716.bak')

async function exists(target: string) {
  return fs.access(target).then(
    () => true,
    () => false,
  )
}

/** The restore reports success first and deletes the old copy afterwards. */
async function expectGone(...folders: string[]) {
  await vi.waitFor(
    async () => {
      for (const folder of folders) expect(await exists(folder)).toBe(false)
    },
    { timeout: 5000 },
  )
}

async function copiesInDataDir() {
  return (await fs.readdir(dataDir)).filter((name) =>
    /^\._bladevault-(before-restore|restore-stage)-/.test(name),
  )
}

async function addKnife(brand = 'Current brand') {
  return new LocalStorage().createKnife({
    name: 'Kept knife',
    brand,
    bladeStyle: 'Drop Point',
    handleMaterial: 'G10',
    specs: { weight: '', overallLength: '', bladeLength: '', country: '' },
    description: '',
    sourceUrl: '',
    pinned: false,
    sold: false,
    imageUrls: ['data:image/png;base64,YmFja3VwIGltYWdl'],
  })
}

/** A backup of the current vault, ready to install. */
async function restoreSource() {
  const source = path.join(root, 'source')
  await fs.mkdir(source)
  await getLocalDb().backup(path.join(source, 'bladevault.sqlite'))
  await fs.cp(path.join(dataDir, 'images'), path.join(source, 'images'), {
    recursive: true,
  })
  return source
}

async function writeJournal(
  state: LocalRestoreJournal['state'],
  safetyBackupDir: string,
  stagingDir: string,
) {
  getVaultAccessState()
  const journal: LocalRestoreJournal = {
    ownerPid: 2147483647,
    state,
    stagingDir,
    safetyBackupDir,
    oldEntries: ['images'],
    newEntries: ['images'],
  }
  await fs.writeFile(
    getLocalRestoreJournalPath(dataDir),
    JSON.stringify(journal),
  )
}

describe('leftovers after a restore', () => {
  it('leaves no copy of the replaced vault and clears older copies', async () => {
    const knife = await addKnife('Backup brand')
    const source = await restoreSource()
    await new LocalStorage().updateKnife(knife.id, { brand: 'Current brand' })
    const older = [
      await previousVault(),
      await previousVault(1798465340951),
      await restoreStage(),
      await legacyCopy(),
    ]

    await expect(replaceLocalDataFromDirectory(source)).resolves.toMatchObject({
      ok: true,
    })

    await expectGone(...older)
    await vi.waitFor(async () => expect(await copiesInDataDir()).toEqual([]))
    const restored = await new LocalStorage().getKnifeById(knife.id)
    expect(restored).toMatchObject({ brand: 'Backup brand' })
    await expect(
      new LocalStorage().getImage(restored!.images[0]),
    ).resolves.toMatchObject({ contentType: 'image/png' })
  })

  it('still succeeds when the old copy cannot be deleted, and the next start removes it', async () => {
    const knife = await addKnife('Backup brand')
    const source = await restoreSource()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const rm = fs.rm.bind(fs)
    const locked = vi
      .spyOn(fs, 'rm')
      .mockImplementation(async (target, opts) => {
        if (String(target).includes('._bladevault-before-restore-'))
          throw Object.assign(new Error('resource busy or locked'), {
            code: 'EBUSY',
          })
        return rm(target, opts)
      })

    await expect(replaceLocalDataFromDirectory(source)).resolves.toMatchObject({
      ok: true,
    })
    expect(getVaultAccessState()).toMatchObject({
      phase: 'idle',
      readOnly: false,
    })
    await expect(
      new LocalStorage().updateKnife(knife.id, { brand: 'Writable' }),
    ).resolves.toMatchObject({ brand: 'Writable' })

    await vi.waitFor(
      () =>
        expect(warn).toHaveBeenCalledWith(
          expect.stringContaining(
            'Could not remove ._bladevault-before-restore-',
          ),
          expect.objectContaining({ code: 'EBUSY' }),
        ),
      { timeout: 5000 },
    )
    expect(await copiesInDataDir()).toHaveLength(1)

    locked.mockRestore()
    await removeLeftoversAtStartup()
    expect(await copiesInDataDir()).toEqual([])
  })

  it('leaves everything that is not part of the vault in place', async () => {
    await addKnife('Backup brand')
    const source = await restoreSource()
    await fs.writeFile(path.join(source, 'notes.txt'), 'notes from the backup')
    await fs.writeFile(path.join(source, 'extra.txt'), 'only in the backup')
    await fs.writeFile(path.join(dataDir, 'notes.txt'), 'my current notes')
    // Someone chose the parent of another vault as the data folder.
    const nested = path.join(dataDir, 'data')
    await folderWithPhoto(nested)
    await fs.writeFile(path.join(nested, 'bladevault.sqlite'), 'other vault')
    await fs.writeFile(path.join(dataDir, 'images', 'stale.png'), 'replaced')

    await replaceLocalDataFromDirectory(source)
    await vi.waitFor(async () => expect(await copiesInDataDir()).toEqual([]))

    const read = (...segments: string[]) =>
      fs.readFile(path.join(dataDir, ...segments), 'utf8')
    expect(await read('notes.txt')).toBe('my current notes')
    expect(await read('extra.txt')).toBe('only in the backup')
    expect(await read('data', 'bladevault.sqlite')).toBe('other vault')
    expect(await read('data', 'images', 'photo.jpg')).toBe('photo')
    expect(await exists(path.join(dataDir, 'images', 'stale.png'))).toBe(false)
  })

  it.runIf(ignoresCase)(
    'installs the photos when their folder is listed in another case',
    async () => {
      await fs.mkdir(path.join(dataDir, 'Images'))
      const knife = await addKnife('Backup brand')
      const source = path.join(root, 'source')
      await fs.mkdir(source)
      await getLocalDb().backup(path.join(source, 'bladevault.sqlite'))
      await fs.cp(path.join(dataDir, 'Images'), path.join(source, 'Images'), {
        recursive: true,
      })
      expect(await fs.readdir(source)).toContain('Images')

      await replaceLocalDataFromDirectory(source)
      await vi.waitFor(async () => expect(await copiesInDataDir()).toEqual([]))

      const restored = await new LocalStorage().getKnifeById(knife.id)
      await expect(
        new LocalStorage().getImage(restored!.images[0]),
      ).resolves.toMatchObject({ contentType: 'image/png' })
    },
  )

  it('does not move the current vault aside when the prepared backup is gone', async () => {
    const knife = await addKnife()
    const source = await restoreSource()
    await expect(
      replaceLocalDataFromDirectory(source, {
        // Another process wrongly takes this restore for a dead one.
        onApplying: () => {
          for (const name of fsSync.readdirSync(dataDir))
            if (name.startsWith('._bladevault-restore-stage-'))
              fsSync.rmSync(path.join(dataDir, name), { recursive: true })
        },
      }),
    ).rejects.toThrow('The prepared backup is missing.')
    await expect(
      new LocalStorage().getKnifeById(knife.id),
    ).resolves.toMatchObject({ brand: 'Current brand' })
    expect(getVaultAccessState()).toMatchObject({
      phase: 'idle',
      readOnly: false,
    })
  })
})

describe('removeVaultLeftovers', () => {
  it('only deletes folders whose names match exactly', async () => {
    await addKnife()
    const removed = [
      await previousVault(),
      await restoreStage(),
      await legacyCopy(),
    ]
    const uuid = randomUUID()
    const kept = [
      await folderWithPhoto(dataDir, '._bladevault-before-restore-mine.bak'),
      await folderWithPhoto(
        dataDir,
        `._bladevault-before-restore-1791964272520-${uuid}.bak copy`,
      ),
      await folderWithPhoto(dataDir, `bladevault-restore-stage-${uuid}`),
      await folderWithPhoto(root, 'data.before-restore-1790584074716'),
      await folderWithPhoto(root, 'data.before-restore-old.bak'),
      await folderWithPhoto(root, 'data2.before-restore-1790584074716.bak'),
      await folderWithPhoto(root, 'my data.before-restore-1790584074716.bak'),
      path.join(dataDir, 'images'),
      path.join(dataDir, 'bladevault.sqlite'),
    ]
    const file = path.join(
      dataDir,
      `._bladevault-before-restore-1791964272521-${uuid}.bak`,
    )
    await fs.writeFile(file, 'a file, not a folder')

    await removeVaultLeftovers(dataDir)

    for (const folder of removed) expect(await exists(folder)).toBe(false)
    for (const target of [...kept, file])
      expect(await exists(target)).toBe(true)
  })

  it('keeps files of the user that ended up in a copy', async () => {
    await addKnife()
    const copy = await previousVault()
    await fs.writeFile(path.join(copy, 'bladevault.sqlite'), 'old database')
    await fs.writeFile(path.join(copy, 'bladevault.sqlite-wal'), 'old wal')
    await fs.writeFile(path.join(copy, '.fuse_hidden00008d19000001e2'), 'junk')
    await fs.writeFile(path.join(copy, '.gitkeep'), '')
    await fs.writeFile(path.join(copy, 'notes.txt'), 'my notes')
    await folderWithPhoto(copy, 'data')
    const legacy = await legacyCopy()
    await fs.writeFile(path.join(legacy, 'receipt.pdf'), 'receipt')
    const warn = vi.spyOn(console, 'warn')

    await removeVaultLeftovers(dataDir)
    await removeVaultLeftovers(dataDir)

    expect((await fs.readdir(copy)).sort()).toEqual(['data', 'notes.txt'])
    expect(await exists(path.join(copy, 'data', 'images', 'photo.jpg'))).toBe(
      true,
    )
    expect(await fs.readdir(legacy)).toEqual(['receipt.pdf'])
    expect(warn).not.toHaveBeenCalled()
  })

  it('keeps a copy that is used as a vault of its own', async () => {
    await addKnife()
    const legacy = await legacyCopy()
    await fs.mkdir(path.join(legacy, '._bladevault-control'))
    await removeVaultLeftovers(dataDir)
    expect(await exists(path.join(legacy, 'images', 'photo.jpg'))).toBe(true)
  })

  it('keeps a stage folder another process may still be filling', async () => {
    await addKnife()
    const recent = await restoreStage(DAY_MS - 60_000)
    await removeVaultLeftovers(dataDir)
    expect(await exists(recent)).toBe(true)
  })

  it('does not follow a link that carries a matching name', async () => {
    await addKnife()
    const target = await folderWithPhoto(root, 'elsewhere')
    const link = path.join(
      dataDir,
      `._bladevault-before-restore-1791964272520-${randomUUID()}.bak`,
    )
    await fs.symlink(target, link, 'junction')
    await removeVaultLeftovers(dataDir)
    expect(await exists(path.join(target, 'images', 'photo.jpg'))).toBe(true)
  })

  it('touches nothing while a restore is running', async () => {
    await addKnife()
    const folders = [await previousVault(), await restoreStage()]
    const lease = acquireVaultRestore()
    try {
      await removeVaultLeftovers(dataDir)
      for (const folder of folders) expect(await exists(folder)).toBe(true)
    } finally {
      lease.release()
    }
    await removeVaultLeftovers(dataDir)
    for (const folder of folders) expect(await exists(folder)).toBe(false)
  })

  it('keeps the safety copy while recovery is still required', async () => {
    await addKnife()
    const copy = await previousVault()
    const stage = await restoreStage()
    acquireVaultRestore().abandon()
    await removeVaultLeftovers(dataDir)
    expect(await exists(copy)).toBe(true)
    expect(await exists(stage)).toBe(true)
  })

  it('keeps every copy while a journal describes an unfinished replacement', async () => {
    await addKnife()
    const copy = await previousVault()
    const older = await previousVault(1790000000000)
    const stage = await restoreStage()
    await writeJournal('switching', copy, stage)
    await removeVaultLeftovers(dataDir)
    for (const folder of [copy, older, stage])
      expect(await exists(folder)).toBe(true)
    expect(await exists(getLocalRestoreJournalPath(dataDir))).toBe(true)
  })

  it('keeps every copy when the journal cannot be read', async () => {
    await addKnife()
    const copy = await previousVault()
    getVaultAccessState()
    await fs.writeFile(getLocalRestoreJournalPath(dataDir), '{"state":')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await removeVaultLeftovers(dataDir)
    expect(await exists(copy)).toBe(true)
    expect(warn).toHaveBeenCalledOnce()
  })

  it('rolls an interrupted replacement back before cleaning up', async () => {
    await addKnife()
    const copy = await previousVault()
    const stage = path.join(
      dataDir,
      `._bladevault-restore-stage-${randomUUID()}`,
    )
    await fs.mkdir(stage)
    await writeJournal('switching', copy, stage)
    await fs.writeFile(
      path.join(getVaultControlDir(), 'restore.json'),
      JSON.stringify({
        pid: 2147483647,
        token: 'interrupted-install',
        phase: 'switching',
      }),
    )
    await removeVaultLeftovers(dataDir)
    // The previous photos are back in the vault; only the empty folder went.
    expect(
      await fs.readFile(path.join(dataDir, 'images', 'photo.jpg'), 'utf8'),
    ).toBe('photo')
    expect(await exists(copy)).toBe(false)
    expect(await exists(stage)).toBe(false)
  })

  it('finishes a completed restore whose journal stayed behind', async () => {
    await addKnife()
    const copy = await previousVault()
    await writeJournal('committed', copy, await restoreStage())
    await removeVaultLeftovers(dataDir)
    expect(await exists(copy)).toBe(false)
    expect(await exists(getLocalRestoreJournalPath(dataDir))).toBe(false)
  })
})

describe('removeLeftoversAtStartup', () => {
  it('clears copies collected by earlier versions', async () => {
    await addKnife()
    const folders = [
      await previousVault(),
      await previousVault(1798465340951),
      await legacyCopy(),
    ]
    await removeLeftoversAtStartup()
    for (const folder of folders) expect(await exists(folder)).toBe(false)
  })

  it('keeps the copies when the current vault has no knives', async () => {
    getLocalDb()
    const copy = await previousVault()
    const legacy = await legacyCopy()
    await removeLeftoversAtStartup()
    expect(await exists(copy)).toBe(true)
    expect(await exists(legacy)).toBe(true)
  })

  it('creates nothing when there is no vault yet', async () => {
    await fs.rm(dataDir, { recursive: true })
    await removeLeftoversAtStartup()
    expect(await exists(dataDir)).toBe(false)
  })
})

describe('removeStaleTempFolders', () => {
  it('removes only old BladeVault backup folders', async () => {
    const aged = async (name: string, ageMs: number) =>
      age(await folderWithPhoto(temp, name), ageMs)
    const stale = await Promise.all(
      [
        'bladevault-cloud-job-Ab12Cd',
        'bladevault-cloud-restore-Ab12Cd',
        'bladevault-local-backup-export-Ab12Cd',
        'bladevault-local-backup-inspect-Ab12Cd',
        'bladevault-local-backup-restore-Ab12Cd',
        'bladevault-backup-import-Ab12Cd',
        'bladevault-backup-export-Ab12Cd',
        'bladevault-backup-upload-import-Ab12Cd',
      ].map((name) => aged(name, DAY_MS + 60_000)),
    )
    const kept = [
      await aged('bladevault-cloud-job-Recent', DAY_MS - 60_000),
      await aged('bladevault-mcp-Ab12Cd', 30 * DAY_MS),
      await aged('bladevault-cloud-job-notes', 30 * DAY_MS),
      await aged('other-app-Ab12Cd', 30 * DAY_MS),
    ]
    await removeStaleTempFolders()
    for (const folder of stale) expect(await exists(folder)).toBe(false)
    for (const folder of kept) expect(await exists(folder)).toBe(true)
  })
})
