import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as jobRoute from '@/app/api/cloud-backup/job/route'
import * as connectionRoute from '@/app/api/cloud-backup/connection/route'
import * as restoreRoute from '@/app/api/cloud-backup/restore-job/route'
import * as driveConnectRoute from '@/app/api/drive-backup/connect/route'
import * as connectRoute from '@/app/api/dropbox-backup/connect/route'
import * as statusRoute from '@/app/api/dropbox-backup/status/route'
import { getCloudBackupJobState } from '@/lib/cloud-backup-job'
import type { CloudBackupStatus } from '@/lib/cloud-backup-shared'
import { getCloudRestoreJobState } from '@/lib/cloud-restore-job'
import { DropboxContentHasher } from '@/lib/dropbox-backup'
import { LocalStorage } from '@/lib/storage/local'
import type { CreateKnifeInput } from '@/lib/storage/types'
import { getVaultControlDir } from '@/lib/vault-access'
import { tryBeginVaultOperation } from '@/lib/vault-operation'
import { createTempVault, type TempVault } from '@/tests/helpers/temp-vault'

const appKey = 'test-dropbox-app-key'
const refreshToken = 'test-dropbox-refresh-secret'
const accessToken = 'test-dropbox-access-secret'
const authCode = 'test-dropbox-auth-code'
const scopes = 'files.metadata.read files.content.read files.content.write'
const input: CreateKnifeInput = {
  name: 'Dropbox Knife',
  brand: 'Maker',
  bladeStyle: 'Drop Point',
  handleMaterial: 'G10',
  imageUrls: ['data:image/png;base64,aGVsbG8='],
  specs: { weight: '', overallLength: '', bladeLength: '', country: '' },
  customFields: {},
  description: '',
  sourceUrl: '',
  pinned: false,
  sold: false,
}

type FakeDropbox = {
  file: { bytes: Buffer; modified: string } | null
  sessions: Map<string, Buffer[]>
  refreshStatus: number
  grantedScope: string
  finishes: number
  revoked: number
  codeChallenge: string
}

let vault: TempVault
let dropbox: FakeDropbox

function contentHash(bytes: Buffer) {
  const hasher = new DropboxContentHasher()
  hasher.update(bytes)
  return hasher.digest()
}

function metadata() {
  return {
    '.tag': 'file',
    name: 'bladevault-data.tar.gz',
    path_lower: '/bladevault-data.tar.gz',
    size: dropbox.file!.bytes.length,
    server_modified: dropbox.file!.modified,
    content_hash: contentHash(dropbox.file!.bytes),
  }
}

async function readBody(init: RequestInit | undefined): Promise<Buffer> {
  if (!init?.body) return Buffer.alloc(0)
  return Buffer.from(await new Response(init.body).arrayBuffer())
}

function installFakeDropbox() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input))
      const headers = new Headers(init?.headers)

      if (url.href === 'https://api.dropboxapi.com/oauth2/token') {
        const body = new URLSearchParams(String(init?.body))
        expect(body.get('client_id')).toBe(appKey)
        // A public client: no app secret is ever sent.
        expect(body.has('client_secret')).toBe(false)
        if (body.get('grant_type') === 'authorization_code') {
          const challenge = createHash('sha256')
            .update(body.get('code_verifier') ?? '')
            .digest('base64url')
          if (
            body.get('code') !== authCode ||
            challenge !== dropbox.codeChallenge
          )
            return Response.json({ error: 'invalid_grant' }, { status: 400 })
          return Response.json({
            access_token: accessToken,
            refresh_token: refreshToken,
            expires_in: 14400,
            scope: dropbox.grantedScope,
          })
        }
        if (body.get('grant_type') === 'refresh_token') {
          if (
            dropbox.refreshStatus !== 200 ||
            body.get('refresh_token') !== refreshToken
          )
            return Response.json({ error: 'invalid_grant' }, { status: 400 })
          return Response.json({ access_token: accessToken, expires_in: 14400 })
        }
      }

      expect(headers.get('authorization')).toBe(`Bearer ${accessToken}`)
      const arg = headers.has('dropbox-api-arg')
        ? (JSON.parse(headers.get('dropbox-api-arg')!) as Record<
            string,
            unknown
          >)
        : {}

      switch (url.href) {
        case 'https://api.dropboxapi.com/2/auth/token/revoke':
          dropbox.revoked += 1
          return Response.json(null)
        case 'https://api.dropboxapi.com/2/files/get_metadata': {
          const body = JSON.parse(String(init?.body)) as { path: string }
          expect(body.path).toBe('/bladevault-data.tar.gz')
          if (!dropbox.file)
            return Response.json(
              { error_summary: 'path/not_found/..' },
              { status: 409 },
            )
          return Response.json(metadata())
        }
        case 'https://content.dropboxapi.com/2/files/upload_session/start': {
          const id = `session-${dropbox.sessions.size + 1}`
          dropbox.sessions.set(id, [await readBody(init)])
          return Response.json({ session_id: id })
        }
        case 'https://content.dropboxapi.com/2/files/upload_session/append_v2': {
          const cursor = arg.cursor as { session_id: string; offset: number }
          const parts = dropbox.sessions.get(cursor.session_id)!
          expect(cursor.offset).toBe(Buffer.concat(parts).length)
          parts.push(await readBody(init))
          return Response.json(null)
        }
        case 'https://content.dropboxapi.com/2/files/upload_session/finish': {
          const cursor = arg.cursor as { session_id: string; offset: number }
          const commit = arg.commit as { path: string; mode: string }
          // The one backup file is replaced, never duplicated.
          expect(commit).toMatchObject({
            path: '/bladevault-data.tar.gz',
            mode: 'overwrite',
            autorename: false,
          })
          const parts = dropbox.sessions.get(cursor.session_id)!
          parts.push(await readBody(init))
          const bytes = Buffer.concat(parts)
          expect(cursor.offset).toBe(bytes.length)
          dropbox.finishes += 1
          dropbox.file = { bytes, modified: new Date().toISOString() }
          return Response.json(metadata())
        }
        case 'https://content.dropboxapi.com/2/files/download':
          expect(arg).toEqual({ path: '/bladevault-data.tar.gz' })
          return new Response(new Uint8Array(dropbox.file!.bytes), {
            headers: { 'Dropbox-API-Result': JSON.stringify(metadata()) },
          })
      }
      throw new Error(`Unexpected request to ${url.href}`)
    }),
  )
}

function post(url: string, body: unknown) {
  return new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

async function begin() {
  const response = await connectRoute.POST(
    post('http://localhost/api/dropbox-backup/connect', { action: 'begin' }),
  )
  const started = (await response.json()) as {
    authorizeUrl: string
    state: string
    error?: string
  }
  if (response.ok) {
    const authorizeUrl = new URL(started.authorizeUrl)
    dropbox.codeChallenge =
      authorizeUrl.searchParams.get('code_challenge') ?? ''
  }
  return { response, started }
}

function complete(state: string, code = authCode) {
  return connectRoute.POST(
    post('http://localhost/api/dropbox-backup/connect', {
      action: 'complete',
      state,
      code,
    }),
  )
}

async function connect() {
  const { started } = await begin()
  const response = await complete(started.state)
  expect(response.status).toBe(200)
}

async function readStatus(): Promise<CloudBackupStatus> {
  const response = await statusRoute.GET(
    new Request('http://localhost/api/dropbox-backup/status'),
  )
  return (await response.json()) as CloudBackupStatus
}

const credentialsFile = () =>
  path.join(getVaultControlDir(vault.dataDir), 'dropbox-credentials.json')

beforeEach(async () => {
  vault = await createTempVault('bladevault-dropbox-')
  vi.stubEnv('BLADEVAULT_DROPBOX_APP_KEY', appKey)
  dropbox = {
    file: null,
    sessions: new Map(),
    refreshStatus: 200,
    grantedScope: scopes,
    finishes: 0,
    revoked: 0,
    codeChallenge: '',
  }
  installFakeDropbox()
})

afterEach(async () => {
  await vault.cleanup()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('Dropbox backup', () => {
  it('is unavailable until the server has a Dropbox app key', async () => {
    vi.stubEnv('BLADEVAULT_DROPBOX_APP_KEY', '')
    expect(await readStatus()).toEqual({
      available: false,
      connected: false,
      file: null,
      message: null,
    })
    const { response } = await begin()
    expect(response.status).toBe(400)
  })

  it('signs in with a pasted code and keeps Dropbox access out of the browser', async () => {
    expect(await readStatus()).toMatchObject({
      available: true,
      connected: false,
    })
    const { started } = await begin()
    const authorizeUrl = new URL(started.authorizeUrl)
    expect(authorizeUrl.origin + authorizeUrl.pathname).toBe(
      'https://www.dropbox.com/oauth2/authorize',
    )
    expect(authorizeUrl.searchParams.get('client_id')).toBe(appKey)
    expect(authorizeUrl.searchParams.get('token_access_type')).toBe('offline')
    expect(authorizeUrl.searchParams.get('code_challenge_method')).toBe('S256')
    // No redirect: Dropbox shows the code, which works from any origin.
    expect(authorizeUrl.searchParams.has('redirect_uri')).toBe(false)

    const response = await complete(started.state, `  ${authCode}\n`)
    const text = await response.text()
    expect(response.status).toBe(200)
    expect(JSON.parse(text)).toMatchObject({ connected: true, file: null })
    expect(text).not.toContain(refreshToken)
    expect(text).not.toContain(accessToken)
    expect((await fs.stat(credentialsFile())).mode & 0o777).toBe(0o600)

    // A sign-in can be completed only once.
    expect((await complete(started.state)).status).toBe(400)

    const connection = await connectionRoute.GET(
      new Request('http://localhost/api/cloud-backup/connection'),
    )
    expect(await connection.json()).toEqual({
      connected: true,
      provider: 'dropbox',
    })
  })

  it('rejects a wrong code and missing file access', async () => {
    const first = await begin()
    expect((await complete('unknown-state')).status).toBe(400)
    expect((await complete(first.started.state, 'stolen-code')).status).toBe(
      400,
    )

    dropbox.grantedScope = 'files.metadata.read'
    const second = await begin()
    const response = await complete(second.started.state)
    expect(response.status).toBe(400)
    expect((await response.json()).error).toMatch(/access was not granted/)
    expect((await readStatus()).connected).toBe(false)
  })

  it('backs up in chunks to one file, replaces it, and restores it', async () => {
    const storage = new LocalStorage()
    const knife = await storage.createKnife(input)
    await connect()

    const first = await jobRoute.POST(
      post('http://localhost/api/cloud-backup/job', {}),
    )
    expect(first.status).toBe(202)
    expect((await first.json()).job).toMatchObject({
      status: 'running',
      provider: 'dropbox',
    })
    await vi.waitFor(() =>
      expect(getCloudBackupJobState().status).toBe('success'),
    )
    expect(dropbox.finishes).toBe(1)
    expect(await readStatus()).toMatchObject({
      connected: true,
      file: {
        modifiedTime: dropbox.file!.modified,
        size: dropbox.file!.bytes.length,
      },
    })
    // The archive never carries the Dropbox sign-in.
    expect(dropbox.file!.bytes.includes(Buffer.from(refreshToken))).toBe(false)

    await jobRoute.POST(post('http://localhost/api/cloud-backup/job', {}))
    await vi.waitFor(() => expect(dropbox.finishes).toBe(2))
    await vi.waitFor(() =>
      expect(getCloudBackupJobState().status).toBe('success'),
    )

    await storage.deleteKnife(knife.id)
    expect(await new LocalStorage().getAllKnives()).toHaveLength(0)

    const restore = await restoreRoute.POST(
      post('http://localhost/api/cloud-backup/restore-job', {}),
    )
    expect(restore.status).toBe(202)
    expect((await restore.json()).job).toMatchObject({ provider: 'dropbox' })
    await vi.waitFor(() =>
      expect(getCloudRestoreJobState().status).toBe('success'),
    )
    const restored = await new LocalStorage().getAllKnives()
    expect(restored.map((item) => item.name)).toEqual(['Dropbox Knife'])
    expect((await readStatus()).connected).toBe(true)
    await vi.waitFor(() => {
      const release = tryBeginVaultOperation()
      expect(release).toEqual(expect.any(Function))
      release!()
    })
  })

  it('keeps one cloud connected at a time', async () => {
    await connect()
    const drive = await driveConnectRoute.POST(
      post('http://localhost/api/drive-backup/connect', {
        action: 'begin',
        clientOrigin: 'http://localhost:3000',
      }),
    )
    expect(drive.status).toBe(409)
    expect((await drive.json()).error).toMatch(/Disconnect Dropbox/)
  })

  it('ignores a saved Dropbox sign-in while the app key is missing', async () => {
    await connect()
    vi.stubEnv('BLADEVAULT_DROPBOX_APP_KEY', '')
    const connection = await connectionRoute.GET(
      new Request('http://localhost/api/cloud-backup/connection'),
    )
    expect(await connection.json()).toEqual({
      connected: false,
      provider: null,
    })
    // Google Drive can still be connected instead.
    const drive = await driveConnectRoute.POST(
      post('http://localhost/api/drive-backup/connect', {
        action: 'begin',
        clientOrigin: 'http://localhost:3000',
      }),
    )
    expect(drive.status).toBe(200)
    // No automatic backup can start against an unusable sign-in.
    const backup = await jobRoute.POST(
      post('http://localhost/api/cloud-backup/job', {}),
    )
    expect(backup.status).toBe(400)
  })

  it('refuses a restore confirmed for another cloud', async () => {
    await connect()
    const restore = await restoreRoute.POST(
      post('http://localhost/api/cloud-backup/restore-job', {
        provider: 'google-drive',
      }),
    )
    expect(restore.status).toBe(409)
    expect(getCloudRestoreJobState().status).toBe('idle')
  })

  it('revokes access on disconnect and drops a sign-in Dropbox rejects', async () => {
    await connect()
    const disconnect = await connectRoute.DELETE(
      new Request('http://localhost/api/dropbox-backup/connect', {
        method: 'DELETE',
      }),
    )
    expect((await disconnect.json()).connected).toBe(false)
    expect(dropbox.revoked).toBe(1)
    await expect(fs.stat(credentialsFile())).rejects.toMatchObject({
      code: 'ENOENT',
    })

    await connect()
    dropbox.refreshStatus = 400
    const backup = await jobRoute.POST(
      post('http://localhost/api/cloud-backup/job', {}),
    )
    expect(backup.status).toBe(202)
    await vi.waitFor(() =>
      expect(getCloudBackupJobState().status).toBe('error'),
    )
    expect(getCloudBackupJobState().message).toBe(
      'Dropbox access is no longer valid. Connect Dropbox again.',
    )
    expect(await readStatus()).toMatchObject({ connected: false })
    expect(dropbox.finishes).toBe(0)
  })
})

describe('Dropbox content hash', () => {
  it('hashes each 4 MB block, then the joined block hashes', () => {
    const block = 4 * 1024 * 1024
    const bytes = Buffer.alloc(block + 10, 7)
    const expected = createHash('sha256')
      .update(createHash('sha256').update(bytes.subarray(0, block)).digest())
      .update(createHash('sha256').update(bytes.subarray(block)).digest())
      .digest('hex')
    // Uneven updates must give the same result as whole blocks.
    const hasher = new DropboxContentHasher()
    hasher.update(bytes.subarray(0, 3))
    hasher.update(bytes.subarray(3, block + 5))
    hasher.update(bytes.subarray(block + 5))
    expect(hasher.digest()).toBe(expected)
  })
})
