import { withVaultOperation } from '@/lib/vault-operation'
import { requireAppUnlock } from '@/lib/app-lock'
import { guardUnproxiedVaultRequest } from '@/lib/vault-request-guard'
import { createWriteStream } from 'fs'
import fs from 'fs/promises'
import os from 'os'
import path from 'path'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import * as tar from 'tar'
import { NextResponse } from 'next/server'
import { verifyGzipFile } from '@/lib/archive-integrity'
import { clearStorageCache } from '@/lib/storage'
import { closeLocalDb, getLocalDataDirPath } from '@/lib/local-db'
import {
  replaceLocalDataFromDirectory,
  withLocalRestoreLease,
} from '@/lib/local-data-restore'
import type { VaultRestoreLease } from '@/lib/vault-access'
import { reportServerError } from '@/lib/server-error-log'

function shouldIgnoreBackupEntry(name: string): boolean {
  return (
    name === '__webpage_drafts' ||
    name === '.DS_Store' ||
    name === '__MACOSX' ||
    name.startsWith('._')
  )
}

async function writeUploadedCloudArchive(request: Request, outputPath: string) {
  if (!request.body) throw new Error('Backup archive is empty.')

  const declaredSize = Number(request.headers.get('content-length') || 0)
  await pipeline(
    Readable.fromWeb(request.body as any),
    createWriteStream(outputPath, { mode: 0o600 }),
  )

  const stat = await fs.stat(outputPath)
  if (declaredSize > 0 && stat.size !== declaredSize) {
    throw new Error(
      'Backup upload was interrupted before it finished. Try the restore again.',
    )
  }
  return stat.size
}

async function isTarGzipFile(filePath: string): Promise<boolean> {
  const handle = await fs.open(filePath, 'r')
  try {
    const magic = Buffer.alloc(2)
    await handle.read(magic, 0, magic.length, 0)
    return magic[0] === 0x1f && magic[1] === 0x8b
  } finally {
    await handle.close()
  }
}

function isSafeTarEntry(entryPath: string, expectedTopDir: string): boolean {
  // Reject absolute paths and any path component that escapes the archive root.
  const portablePath = entryPath.replace(/\\/g, '/')
  if (path.posix.isAbsolute(portablePath) || /^[a-z]:\//i.test(portablePath)) {
    return false
  }
  if (portablePath.split('/').includes('..')) return false
  const normalized = path.posix.normalize(portablePath)
  if (normalized === '..' || normalized.startsWith('../')) return false
  // All entries must live inside the expected top-level data directory.
  const topDir = normalized.split('/')[0]
  if (topDir !== expectedTopDir) return false
  return true
}

async function createArchive(sourceDir: string, outputPath: string) {
  let entryError: Error | null = null

  await tar.create(
    {
      cwd: path.dirname(sourceDir),
      file: outputPath,
      // Most vault bytes are already-compressed images, so favor low CPU cost.
      gzip: { level: 1 },
      portable: true,
      filter: (entryPath) => !shouldIgnoreBackupEntry(path.basename(entryPath)),
      // tar only warns when a file disappears and leaves it out of the archive.
      onwarn: (code, message) => {
        if (code === 'TAR_ENTRY_ERROR') entryError ??= new Error(message)
      },
    },
    [path.basename(sourceDir)],
  )

  if (entryError) throw entryError
}

async function extractArchive(
  archivePath: string,
  outputDir: string,
  expectedTopDir: string,
) {
  await tar.extract({
    cwd: outputDir,
    file: archivePath,
    filter: (entryPath) =>
      !shouldIgnoreBackupEntry(path.basename(entryPath)) &&
      isSafeTarEntry(entryPath, expectedTopDir),
    strict: true,
  })
}

async function validateArchive(archivePath: string): Promise<string> {
  let expectedTopDir = ''
  let unsafeEntry = ''

  await tar.list({
    file: archivePath,
    strict: true,
    onEntry: (entry) => {
      const entryPath = entry.path || String(entry.header?.path)
      const normalized = path.posix.normalize(entryPath.replace(/\\/g, '/'))
      const topDir = normalized.split('/')[0]
      if (!expectedTopDir) expectedTopDir = topDir
      if (!unsafeEntry && !isSafeTarEntry(entryPath, expectedTopDir)) {
        unsafeEntry = entryPath
      }
    },
  })

  if (unsafeEntry) {
    throw new Error(`Unsafe backup archive entry: ${unsafeEntry}`)
  }

  if (!expectedTopDir) {
    throw new Error('Backup archive does not contain a data directory.')
  }

  await verifyGzipFile(archivePath)

  return expectedTopDir
}

async function restoreArchiveFromPath(
  archivePath: string,
  lease: VaultRestoreLease,
) {
  const tempRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), 'bladevault-backup-import-'),
  )
  const extractRoot = path.join(tempRoot, 'extract')

  try {
    await fs.mkdir(extractRoot, { recursive: true })
    const archivedTopDir = await validateArchive(archivePath)
    await extractArchive(archivePath, extractRoot, archivedTopDir)

    const extractedDataDir = path.join(extractRoot, archivedTopDir)
    await fs.access(extractedDataDir)
    const result = await replaceLocalDataFromDirectory(extractedDataDir, {
      lease,
    })

    const stat = await fs.stat(archivePath)
    return {
      ...result,
      size: stat.size,
    }
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true })
  }
}

async function downloadCloudArchive(request = new Request('http://localhost')) {
  const locked = requireAppUnlock(request)
  if (locked) return locked

  const tempRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), 'bladevault-backup-export-'),
  )
  const archivePath = path.join(tempRoot, 'bladevault-data.tar.gz')

  try {
    const dataDir = getLocalDataDirPath()
    await fs.mkdir(dataDir, { recursive: true })

    closeLocalDb()
    clearStorageCache()

    await createArchive(dataDir, archivePath)
    const buffer = await fs.readFile(archivePath)

    return new NextResponse(buffer, {
      headers: {
        'Content-Type': 'application/gzip',
        'Content-Disposition': 'attachment; filename="bladevault-data.tar.gz"',
        'Cache-Control': 'no-store',
      },
    })
  } catch (error) {
    reportServerError(error, '/api/cloud-backup/archive')
    const message = error instanceof Error ? error.message : 'Unknown error'
    return NextResponse.json({ error: message }, { status: 500 })
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true })
  }
}

async function restoreUploadedCloudArchive(
  request: Request,
  lease: VaultRestoreLease,
) {
  const locked = requireAppUnlock(request)
  if (locked) return locked

  const tempRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), 'bladevault-backup-upload-import-'),
  )
  const archivePath = path.join(tempRoot, 'bladevault-data.tar.gz')

  try {
    const size = await writeUploadedCloudArchive(request, archivePath)

    if (size === 0) {
      return NextResponse.json(
        { error: 'Backup archive is empty' },
        { status: 400 },
      )
    }

    if (!(await isTarGzipFile(archivePath))) {
      return NextResponse.json(
        { error: 'Backup file is not a valid tar.gz archive' },
        { status: 400 },
      )
    }

    const result = await restoreArchiveFromPath(archivePath, lease)
    return NextResponse.json(result)
  } catch (error) {
    reportServerError(error, '/api/cloud-backup/archive')
    const message = error instanceof Error ? error.message : 'Unknown error'
    return NextResponse.json({ error: message }, { status: 500 })
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true })
  }
}

export async function GET(request: Request) {
  const blocked = guardUnproxiedVaultRequest(request)
  if (blocked) return blocked
  return withVaultOperation(() => downloadCloudArchive(request))
}

export async function PUT(request: Request) {
  const blocked = guardUnproxiedVaultRequest(request)
  if (blocked) return blocked
  return withVaultOperation(() =>
    withLocalRestoreLease(request, (lease) =>
      restoreUploadedCloudArchive(request, lease),
    ),
  )
}
