import { saveScreenshotDraft } from '@/lib/webpage-screenshot-store'
import { getComparisons, mutateComparison } from '@/lib/comparison-storage'
import { createWriteStream } from 'fs'
import fs from 'fs/promises'
import os from 'os'
import path from 'path'
import * as unzipper from 'unzipper'
import { ZipFile } from 'yazl'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as activityRoute from '@/app/api/activity/route'
import * as localBackupRoute from '@/app/api/local-backup/archive/route'
import * as logsRoute from '@/app/api/logs/route'
import {
  closeLocalDb,
  getLocalDb,
  LOCAL_DB_SCHEMA_VERSION,
} from '@/lib/local-db'
import { validateLocalDatabase } from '@/lib/local-data-restore'
import { getSettings, saveSettings } from '@/lib/settings'
import { LocalStorage } from '@/lib/storage/local'
import type { CreateKnifeInput } from '@/lib/storage/types'
import {
  containsLegacyCloudSecret,
  seedLegacyCloudSettings,
} from '@/tests/helpers/legacy-settings'
import { createTempVault, type TempVault } from '@/tests/helpers/temp-vault'

let vault: TempVault | null = null

const input: CreateKnifeInput = {
  name: 'Portable Backup Knife',
  brand: 'Maker',
  bladeStyle: 'Drop Point',
  handleMaterial: 'G10',
  imageUrls: ['data:image/png;base64,aGVsbG8='],
  specs: {
    weight: '',
    overallLength: '',
    bladeLength: '',
    country: 'USA',
  },
  customFields: { condition: 'Used' },
  description: '',
  sourceUrl: '',
  pinned: false,
  sold: false,
}

async function removeSafetyBackups(dataDir: string) {
  const parentDir = path.dirname(dataDir)
  const prefix = `${path.basename(dataDir)}.before-restore-`
  const entries = await fs.readdir(parentDir)
  await Promise.all(
    entries
      .filter((entry) => entry.startsWith(prefix) && entry.endsWith('.bak'))
      .map((entry) =>
        fs.rm(path.join(parentDir, entry), { recursive: true, force: true }),
      ),
  )
}

async function createZip(
  entries: Array<{
    data?: Buffer | string
    name: string
    type?: 'directory' | 'file'
  }>,
): Promise<Buffer> {
  const tempRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), 'bladevault-test-zip-'),
  )
  const zipPath = path.join(tempRoot, 'backup.zip')

  try {
    await new Promise<void>((resolve, reject) => {
      const output = createWriteStream(zipPath)
      const archive = new ZipFile()
      output.on('close', resolve)
      output.on('error', reject)
      archive.outputStream.on('error', reject)
      archive.outputStream.pipe(output)

      for (const entry of entries) {
        if (entry.type === 'directory') {
          archive.addEmptyDirectory(entry.name)
        } else {
          archive.addBuffer(Buffer.from(entry.data ?? ''), entry.name)
        }
      }
      archive.end()
    })

    return await fs.readFile(zipPath)
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true })
  }
}

afterEach(async () => {
  if (!vault) return
  const dataDir = vault.dataDir
  await vault.cleanup()
  await removeSafetyBackups(dataDir)
  vault = null
})

describe('local backup archive route', () => {
  it('restores screenshot metadata and original bytes while excluding temporary previews', async () => {
    vault = await createTempVault('bladevault-screenshot-backup-')
    const storage = new LocalStorage()
    const preview = await saveScreenshotDraft(
      Buffer.from('original-page-bytes'),
      {
        sourceUrl: 'https://example.com/item',
        capturedAt: new Date().toISOString(),
        width: 1366,
        height: 6400,
      },
    )
    const knife = await storage.createKnife({
      ...input,
      imageUrls: [...input.imageUrls, preview],
    })
    const exported = await localBackupRoute.GET(
      new Request('http://localhost/api/local-backup/archive'),
    )
    const archive = Buffer.from(await exported.arrayBuffer())
    const entries = await unzipper.Open.buffer(archive)
    expect(
      entries.files.some((file) => file.path.includes('__webpage_drafts')),
    ).toBe(false)
    await storage.deleteKnife(knife.id)
    const restored = await localBackupRoute.PUT(
      new Request('http://localhost/api/local-backup/archive', {
        method: 'PUT',
        body: archive,
      }),
    )
    expect(restored.status).toBe(200)
    const result = await new LocalStorage().getKnifeById(knife.id)
    expect(result?.webpageScreenshot).toEqual(knife.webpageScreenshot)
    expect(
      await fs.readFile(
        path.join(vault.dataDir, 'images', result!.webpageScreenshot!.path),
        'utf8',
      ),
    ).toBe('original-page-bytes')
  })

  it('exports, inspects, and restores the full portable vault', async () => {
    vault = await createTempVault('bladevault-local-backup-')
    let storage = new LocalStorage()
    const knife = await storage.createKnife({
      ...input,
      specs: { ...input.specs, price: '$79', pricePaid: '$59.25' },
      sold: true,
    })
    await storage.addToCompare(knife.id)
    mutateComparison({
      action: 'create',
      name: 'Travel comparison',
      ids: [knife.id],
    })
    await storage.addMaintenanceEvent(knife.id, {
      type: 'sharpening',
      occurredAt: '2026-08-20T12:00:00.000Z',
      notes: 'KME 600 grit',
      sharpeningDetails: { grit: '600', system: 'KME' },
    })
    saveSettings({ theme: 'dark', timeFormat: '24h' })

    const exported = await localBackupRoute.GET(
      new Request('http://localhost/api/local-backup/archive'),
    )
    expect(exported.status).toBe(200)
    expect(exported.headers.get('content-type')).toBe('application/zip')
    expect(exported.headers.get('content-disposition')).toMatch(
      /bladevault-backup-\d{4}-\d{2}-\d{2}\.zip/,
    )
    const archive = Buffer.from(await exported.arrayBuffer())
    const directory = await unzipper.Open.buffer(archive)
    const paths = directory.files.map((entry) => entry.path)
    expect(
      directory.files.every((entry) => entry.compressionMethod === 0),
    ).toBe(true)
    expect(paths).toEqual(
      expect.arrayContaining([
        'manifest.json',
        'metadata.json',
        'database.sqlite',
        'images/',
        'images/portable-backup-knife/image-01.png',
      ]),
    )

    const manifestEntry = directory.files.find(
      (entry) => entry.path === 'manifest.json',
    )
    const manifest = JSON.parse(
      (await manifestEntry!.buffer()).toString('utf8'),
    ) as Record<string, unknown>
    expect(manifest).toMatchObject({
      formatVersion: 1,
      knifeCount: 1,
      imageCount: 1,
      schemaVersion: LOCAL_DB_SCHEMA_VERSION,
    })

    const inspected = await localBackupRoute.POST(
      new Request('http://localhost/api/local-backup/archive', {
        method: 'POST',
        body: archive,
      }),
    )
    expect(inspected.status).toBe(200)
    await expect(inspected.json()).resolves.toMatchObject({
      manifest: {
        formatVersion: 1,
        knifeCount: 1,
        imageCount: 1,
      },
    })
    expect(await storage.getKnifeById(knife.id)).not.toBeNull()

    await storage.deleteKnife(knife.id)
    saveSettings({ theme: 'light', timeFormat: '12h' })
    const restored = await localBackupRoute.PUT(
      new Request('http://localhost/api/local-backup/archive', {
        method: 'PUT',
        body: archive,
      }),
    )
    expect(restored.status).toBe(200)
    await expect(restored.json()).resolves.toMatchObject({
      manifest: { knifeCount: 1, imageCount: 1 },
    })
    const { dataDir } = vault
    await vi.waitFor(async () =>
      expect(
        (await fs.readdir(dataDir)).filter((entry) =>
          /^\._bladevault-(before-restore|restore-stage)-/.test(entry),
        ),
      ).toEqual([]),
    )

    storage = new LocalStorage()
    const restoredKnife = await storage.getKnifeById(knife.id)
    expect(restoredKnife).toMatchObject({
      customFields: { condition: 'Used' },
      images: ['portable-backup-knife/image-01.png'],
      name: 'Portable Backup Knife',
      sold: true,
      specs: { price: '$79', pricePaid: '$59.25' },
    })
    expect(
      getLocalDb()
        .prepare('SELECT sold FROM knives WHERE id = ?')
        .get(knife.id),
    ).toEqual({ sold: 1 })
    expect(await storage.getCompareList()).toEqual([knife.id])
    expect(getComparisons()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Travel comparison', ids: [knife.id] }),
      ]),
    )
    expect(getSettings().theme).toBe('dark')
    expect(getSettings().timeFormat).toBe('24h')
    await expect(storage.getMaintenanceEvents(knife.id)).resolves.toEqual([
      expect.objectContaining({
        knifeId: knife.id,
        type: 'sharpening',
        notes: 'KME 600 grit',
        sharpeningDetails: { grit: '600', system: 'KME' },
      }),
    ])
    const activityPayload = (await (
      await activityRoute.GET(new Request('http://localhost/api/activity'))
    ).json()) as {
      activity: Array<{ knifeId: string; type: string }>
    }
    expect(activityPayload.activity).toContainEqual(
      expect.objectContaining({ knifeId: knife.id, type: 'maintained' }),
    )
    const logsPayload = (await (
      await logsRoute.GET(new Request('http://localhost/api/logs'))
    ).json()) as {
      events: Array<{
        knifeId: string | null
        source: string
        summary: string
      }>
    }
    expect(logsPayload.events).toContainEqual(
      expect.objectContaining({
        knifeId: knife.id,
        source: 'Maintenance',
        summary: 'Sharpening was logged.',
      }),
    )
    await expect(
      storage.getImage(restoredKnife?.images[0] ?? ''),
    ).resolves.toMatchObject({ contentType: 'image/png' })
  })

  it('leaves old Cloudflare credential rows out of the exported archive', async () => {
    vault = await createTempVault('bladevault-local-backup-')
    saveSettings({ theme: 'dark' })
    seedLegacyCloudSettings(vault.dataDir)

    const exported = await localBackupRoute.GET(
      new Request('http://localhost/api/local-backup/archive'),
    )
    expect(exported.status).toBe(200)
    // Entries are stored uncompressed, so the raw bytes show any leftover.
    const archive = Buffer.from(await exported.arrayBuffer())
    expect(containsLegacyCloudSecret(archive)).toBe(false)
    const directory = await unzipper.Open.buffer(archive)
    const databaseEntry = directory.files.find(
      (entry) => entry.path === 'database.sqlite',
    )
    expect(containsLegacyCloudSecret(await databaseEntry!.buffer())).toBe(false)
    expect(getSettings().theme).toBe('dark')
  })

  it('rejects non-ZIP and incomplete archives without replacing the vault', async () => {
    vault = await createTempVault()
    const storage = new LocalStorage()
    const knife = await storage.createKnife(input)

    const plain = await localBackupRoute.PUT(
      new Request('http://localhost/api/local-backup/archive', {
        method: 'PUT',
        body: Buffer.from('not a zip'),
      }),
    )
    expect(plain.status).toBe(400)

    const incompleteArchive = await createZip([
      { name: 'metadata.json', data: '{}' },
      { name: 'images/', type: 'directory' },
    ])
    const incomplete = await localBackupRoute.POST(
      new Request('http://localhost/api/local-backup/archive', {
        method: 'POST',
        body: Uint8Array.from(incompleteArchive),
      }),
    )
    expect(incomplete.status).toBe(400)
    await expect(incomplete.json()).resolves.toMatchObject({
      error: expect.stringContaining('missing manifest.json'),
    })

    const exported = Buffer.from(
      await (
        await localBackupRoute.GET(
          new Request('http://localhost/api/local-backup/archive'),
        )
      ).arrayBuffer(),
    )
    const directory = await unzipper.Open.buffer(exported)
    const imageEntry = directory.files.find(
      (entry) => entry.path === 'images/portable-backup-knife/image-01.png',
    )
    expect(imageEntry).toBeDefined()
    const localHeaderOffset = imageEntry!.offsetToLocalFileHeader
    const fileNameLength = exported.readUInt16LE(localHeaderOffset + 26)
    const extraFieldLength = exported.readUInt16LE(localHeaderOffset + 28)
    const imageDataOffset =
      localHeaderOffset + 30 + fileNameLength + extraFieldLength
    const corruptedArchive = Buffer.from(exported)
    corruptedArchive[
      imageDataOffset + Math.floor(imageEntry!.compressedSize / 2)
    ] ^= 0x01

    const corrupt = await localBackupRoute.PUT(
      new Request('http://localhost/api/local-backup/archive', {
        method: 'PUT',
        body: Uint8Array.from(corruptedArchive),
      }),
    )
    expect(corrupt.status).toBe(400)
    expect(await storage.getKnifeById(knife.id)).not.toBeNull()
  })

  it('rejects a current-schema database missing maintenance storage', async () => {
    vault = await createTempVault('bladevault-invalid-maintenance-schema-')
    await new LocalStorage().createKnife(input)
    getLocalDb().exec('DROP TABLE maintenance_events')
    closeLocalDb()

    expect(() =>
      validateLocalDatabase(path.join(vault!.dataDir, 'bladevault.sqlite')),
    ).toThrow('missing the maintenance_events table')
  })

  it('rejects an incompatible manifest before changing local data', async () => {
    vault = await createTempVault()
    const storage = new LocalStorage()
    const knife = await storage.createKnife(input)
    const exported = Buffer.from(
      await (
        await localBackupRoute.GET(
          new Request('http://localhost/api/local-backup/archive'),
        )
      ).arrayBuffer(),
    )
    const directory = await unzipper.Open.buffer(exported)
    const entries = await Promise.all(
      directory.files.map(async (entry) => {
        if (entry.type === 'Directory') {
          return { name: entry.path, type: 'directory' as const }
        }
        if (entry.path === 'manifest.json') {
          const manifest = JSON.parse(
            (await entry.buffer()).toString('utf8'),
          ) as Record<string, unknown>
          manifest.formatVersion = 99
          return {
            name: entry.path,
            type: 'file' as const,
            data: JSON.stringify(manifest),
          }
        }
        return {
          name: entry.path,
          type: 'file' as const,
          data: await entry.buffer(),
        }
      }),
    )
    const incompatibleArchive = await createZip(entries)

    const response = await localBackupRoute.PUT(
      new Request('http://localhost/api/local-backup/archive', {
        method: 'PUT',
        body: Uint8Array.from(incompatibleArchive),
      }),
    )
    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toMatchObject({
      error: expect.stringContaining('Backup format 99'),
    })
    expect(await storage.getKnifeById(knife.id)).not.toBeNull()
  })

  it('reports an interrupted upload when fewer bytes arrive than declared', async () => {
    vault = await createTempVault()
    const request = new Request('http://localhost/api/local-backup/archive', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/zip',
        'Content-Length': '4096',
      },
      body: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x01, 0x02]),
    })

    const response = await localBackupRoute.POST(request)

    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toEqual({
      error:
        'Backup upload was interrupted before it finished. Try the restore again.',
    })
  })
})
