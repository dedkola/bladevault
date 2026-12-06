import { createHash, randomBytes } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import fs from 'node:fs/promises'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import {
  MAX_CLOUD_ARCHIVE_BYTES,
  type CloudBackupFile,
  type CloudBackupStatus,
} from '@/lib/cloud-backup-shared'
import {
  readCloudCredentials,
  removeCloudCredentials,
  writeCloudCredentials,
} from '@/lib/cloud-credentials'
import { DROPBOX_BACKUP_PATH } from '@/lib/dropbox-backup-shared'
import { getLocalDataDirPath } from '@/lib/local-db'
import { RestoreSizeLimitStream } from '@/lib/restore-size-limit-stream'

const AUTHORIZE_URL = 'https://www.dropbox.com/oauth2/authorize'
const TOKEN_URL = 'https://api.dropboxapi.com/oauth2/token'
const API = 'https://api.dropboxapi.com/2'
const CONTENT_API = 'https://content.dropboxapi.com/2'
// Read and write files in the app's own folder; nothing else in Dropbox.
const REQUIRED_SCOPES = [
  'files.metadata.read',
  'files.content.read',
  'files.content.write',
]
const CREDENTIALS_FILE = 'dropbox-credentials.json'
const PENDING_CONNECT_TTL_MS = 10 * 60 * 1000
// Dropbox accepts at most 150 MB per request and works best with chunks that
// are a multiple of 4 MB.
const UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024
const CONTENT_HASH_BLOCK_BYTES = 4 * 1024 * 1024

type PendingConnect = { verifier: string; dataDir: string; createdAt: number }
type CachedAccessToken = { token: string; expiresAt: number }
type DropboxRuntime = {
  pending: Map<string, PendingConnect>
  accessTokens: Map<string, CachedAccessToken>
}

const RUNTIME_SYMBOL = Symbol.for('bladevault.dropbox-backup')

function runtime(): DropboxRuntime {
  const scope = globalThis as typeof globalThis & {
    [RUNTIME_SYMBOL]?: DropboxRuntime
  }
  return (scope[RUNTIME_SYMBOL] ??= {
    pending: new Map(),
    accessTokens: new Map(),
  })
}

export class DropboxNotConnectedError extends Error {
  // True when Dropbox stopped accepting a sign-in that this device still held.
  readonly revoked: boolean
  constructor(revoked = false) {
    super(
      revoked
        ? 'Dropbox access is no longer valid. Connect Dropbox again.'
        : 'Connect Dropbox before using it for backups.',
    )
    this.name = 'DropboxNotConnectedError'
    this.revoked = revoked
  }
}

// A Dropbox app key is public: PKCE replaces the app secret, so the local
// server signs in and refreshes access directly with Dropbox, without the
// BladeVault sign-in service.
export function getDropboxAppKey(): string | null {
  return process.env.BLADEVAULT_DROPBOX_APP_KEY?.trim() || null
}

function requireAppKey(): string {
  const key = getDropboxAppKey()
  if (!key) {
    throw new Error(
      'Dropbox backup is not set up on this server. Set BLADEVAULT_DROPBOX_APP_KEY.',
    )
  }
  return key
}

const readCredentials = (dataDir: string) =>
  readCloudCredentials(dataDir, CREDENTIALS_FILE)

async function removeCredentials(dataDir: string) {
  runtime().accessTokens.delete(dataDir)
  await removeCloudCredentials(dataDir, CREDENTIALS_FILE)
}

// Without an app key the server cannot use a stored sign-in, so Dropbox counts
// as not connected: it must not block Google Drive or trigger backups that
// can only fail. The sign-in file stays and works again once the key returns.
export async function isDropboxConnected(
  dataDir = getLocalDataDirPath(),
): Promise<boolean> {
  return (
    getDropboxAppKey() !== null && (await readCredentials(dataDir)) !== null
  )
}

async function postTokenRequest(
  body: Record<string, string>,
): Promise<{ status: number; data: Record<string, unknown> }> {
  let response: Response
  try {
    response = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(60_000),
    })
  } catch {
    throw new Error('Could not reach Dropbox.')
  }
  let data: Record<string, unknown> = {}
  try {
    data = (await response.json()) as Record<string, unknown>
  } catch {
    // The status code alone decides the outcome when no JSON body is returned.
  }
  return { status: response.status, data }
}

/**
 * Starts Dropbox sign-in. Without a redirect address Dropbox shows the user a
 * code to paste back into Settings, which works for any origin the app is
 * served from (desktop, localhost, or a server on the LAN).
 */
export function beginDropboxConnect(): { authorizeUrl: string; state: string } {
  const appKey = requireAppKey()
  const pending = runtime().pending
  const now = Date.now()
  for (const [key, entry] of pending) {
    if (now - entry.createdAt > PENDING_CONNECT_TTL_MS) pending.delete(key)
  }
  const verifier = randomBytes(48).toString('base64url')
  const state = randomBytes(24).toString('base64url')
  pending.set(state, {
    verifier,
    dataDir: getLocalDataDirPath(),
    createdAt: now,
  })

  const url = new URL(AUTHORIZE_URL)
  url.searchParams.set('client_id', appKey)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('token_access_type', 'offline')
  url.searchParams.set('scope', REQUIRED_SCOPES.join(' '))
  url.searchParams.set('code_challenge_method', 'S256')
  url.searchParams.set(
    'code_challenge',
    createHash('sha256').update(verifier).digest('base64url'),
  )
  return { authorizeUrl: url.toString(), state }
}

export async function completeDropboxConnect(state: string, code: string) {
  const appKey = requireAppKey()
  const pending = runtime().pending
  const entry = pending.get(state)
  pending.delete(state)
  if (!entry || Date.now() - entry.createdAt > PENDING_CONNECT_TTL_MS) {
    throw new Error('Dropbox sign-in expired. Please try again.')
  }
  if (entry.dataDir !== getLocalDataDirPath()) {
    throw new Error('The local data folder changed during Dropbox sign-in.')
  }

  const { status, data } = await postTokenRequest({
    grant_type: 'authorization_code',
    code: code.trim(),
    code_verifier: entry.verifier,
    client_id: appKey,
  })
  if (status !== 200) {
    throw new Error(
      status === 400
        ? 'Dropbox did not accept that code. Start again and paste the new code.'
        : `Dropbox sign-in failed (${status}).`,
    )
  }
  const scope = typeof data.scope === 'string' ? data.scope.split(' ') : []
  if (!REQUIRED_SCOPES.every((required) => scope.includes(required))) {
    throw new Error(
      'Dropbox access was not granted. Connect again and allow BladeVault to read and write its files.',
    )
  }
  if (typeof data.refresh_token !== 'string' || !data.refresh_token) {
    throw new Error('Dropbox did not return long-term access. Try again.')
  }

  await writeCloudCredentials(entry.dataDir, CREDENTIALS_FILE, {
    refreshToken: data.refresh_token,
    connectedAt: new Date().toISOString(),
  })
  if (typeof data.access_token === 'string' && data.access_token) {
    cacheAccessToken(entry.dataDir, data.access_token, data.expires_in)
  }
}

function cacheAccessToken(dataDir: string, token: string, expiresIn: unknown) {
  const seconds = typeof expiresIn === 'number' ? expiresIn : 0
  // Leave a margin so a token is never used in its final minute.
  if (seconds > 120) {
    runtime().accessTokens.set(dataDir, {
      token,
      expiresAt: Date.now() + (seconds - 60) * 1000,
    })
  }
}

async function getDropboxAccessToken(
  dataDir: string,
  forceRefresh = false,
): Promise<string> {
  const cached = runtime().accessTokens.get(dataDir)
  if (!forceRefresh && cached && cached.expiresAt > Date.now())
    return cached.token

  const credentials = await readCredentials(dataDir)
  if (!credentials) throw new DropboxNotConnectedError()
  const { status, data } = await postTokenRequest({
    grant_type: 'refresh_token',
    refresh_token: credentials.refreshToken,
    client_id: requireAppKey(),
  })
  if (status === 401 || (status === 400 && data.error === 'invalid_grant')) {
    // Dropbox no longer accepts this sign-in: it was revoked or has expired.
    // A reconnect may have saved a new sign-in meanwhile; keep that one.
    const current = await readCredentials(dataDir)
    if (current?.refreshToken === credentials.refreshToken)
      await removeCredentials(dataDir)
    throw new DropboxNotConnectedError(true)
  }
  if (
    status !== 200 ||
    typeof data.access_token !== 'string' ||
    !data.access_token
  ) {
    throw new Error(`Dropbox sign-in could not be refreshed (${status}).`)
  }
  cacheAccessToken(dataDir, data.access_token, data.expires_in)
  return data.access_token
}

export async function disconnectDropbox(dataDir = getLocalDataDirPath()) {
  const credentials = await readCredentials(dataDir)
  if (!credentials) {
    await removeCredentials(dataDir)
    return
  }
  // Dropbox revokes with an access token; revoking it also ends the refresh
  // token it came from.
  let token: string | null = null
  try {
    token = await getDropboxAccessToken(dataDir)
  } catch {
    // The local sign-in is removed either way.
  }
  await removeCredentials(dataDir)
  if (!token) return
  try {
    const response = await fetch(`${API}/auth/token/revoke`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(30_000),
    })
    await response.body?.cancel()
  } catch {
    // Access can still be removed from the Dropbox account's connected apps.
  }
}

// Dropbox-API-Arg is an HTTP header, so non-ASCII characters must be escaped.
function apiArg(value: unknown): string {
  return JSON.stringify(value).replace(
    /[\u007f-￿]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
  )
}

type DropboxCall = {
  url: string
  json?: unknown
  arg?: unknown
  body?: Buffer
  signal?: AbortSignal
}

// Sends one Dropbox request, refreshing access once if the token expired
// during a long transfer. Request bodies are buffers, so a retry is safe.
async function dropboxFetch(
  dataDir: string,
  call: DropboxCall,
): Promise<Response> {
  const send = async (token: string) => {
    const headers = new Headers({ Authorization: `Bearer ${token}` })
    let body: BodyInit | undefined
    if (call.json !== undefined) {
      headers.set('Content-Type', 'application/json')
      body = JSON.stringify(call.json)
    } else if (call.arg !== undefined) {
      headers.set('Dropbox-API-Arg', apiArg(call.arg))
      if (call.body) {
        headers.set('Content-Type', 'application/octet-stream')
        body = new Uint8Array(call.body)
      }
    }
    return fetch(call.url, {
      method: 'POST',
      headers,
      body,
      cache: 'no-store',
      signal: call.signal ?? AbortSignal.timeout(5 * 60_000),
    })
  }
  const response = await send(await getDropboxAccessToken(dataDir))
  if (response.status !== 401) return response
  await response.body?.cancel()
  return send(await getDropboxAccessToken(dataDir, true))
}

async function readDropboxError(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { error_summary?: unknown }
    return typeof data.error_summary === 'string' ? data.error_summary : ''
  } catch {
    return ''
  }
}

// Only Dropbox's error tag is used; the rest of a reply can echo account data.
async function dropboxFailure(response: Response, action: string) {
  const summary = await readDropboxError(response)
  if (summary.includes('insufficient_space')) {
    return new Error('Dropbox refused the backup. Your Dropbox may be full.')
  }
  return new Error(`Dropbox ${action} failed (${response.status}).`)
}

type DropboxFileMetadata = {
  size?: number
  server_modified?: string
  content_hash?: string
}

async function getBackupMetadata(
  dataDir: string,
): Promise<DropboxFileMetadata | null> {
  const response = await dropboxFetch(dataDir, {
    url: `${API}/files/get_metadata`,
    json: { path: DROPBOX_BACKUP_PATH },
  })
  if (response.status === 409) {
    const summary = await readDropboxError(response)
    if (summary.startsWith('path/not_found')) return null
    throw new Error('Dropbox lookup failed (409).')
  }
  if (!response.ok) throw await dropboxFailure(response, 'lookup')
  return (await response.json()) as DropboxFileMetadata
}

function toBackupFile(
  metadata: DropboxFileMetadata | null,
): CloudBackupFile | null {
  if (!metadata?.server_modified) return null
  return { modifiedTime: metadata.server_modified, size: metadata.size ?? 0 }
}

export async function getDropboxBackupStatus(
  dataDir = getLocalDataDirPath(),
): Promise<CloudBackupStatus> {
  if (!getDropboxAppKey()) {
    return { available: false, connected: false, file: null, message: null }
  }
  if (!(await isDropboxConnected(dataDir))) {
    return { available: true, connected: false, file: null, message: null }
  }
  try {
    return {
      available: true,
      connected: true,
      file: toBackupFile(await getBackupMetadata(dataDir)),
      message: null,
    }
  } catch (error) {
    if (error instanceof DropboxNotConnectedError) {
      return {
        available: true,
        connected: false,
        file: null,
        message: error.revoked ? error.message : null,
      }
    }
    return {
      available: true,
      connected: true,
      file: null,
      message:
        error instanceof Error ? error.message : 'Could not read Dropbox.',
    }
  }
}

/**
 * Dropbox's content hash: SHA-256 of the concatenated SHA-256 digests of each
 * 4 MB block. Comparing it confirms the stored file matches the archive.
 */
export class DropboxContentHasher {
  private readonly overall = createHash('sha256')
  private block = createHash('sha256')
  private blockBytes = 0

  update(data: Buffer) {
    let offset = 0
    while (offset < data.length) {
      const take = Math.min(
        CONTENT_HASH_BLOCK_BYTES - this.blockBytes,
        data.length - offset,
      )
      this.block.update(data.subarray(offset, offset + take))
      this.blockBytes += take
      offset += take
      if (this.blockBytes === CONTENT_HASH_BLOCK_BYTES) {
        this.overall.update(this.block.digest())
        this.block = createHash('sha256')
        this.blockBytes = 0
      }
    }
  }

  digest(): string {
    if (this.blockBytes > 0) this.overall.update(this.block.digest())
    return this.overall.digest('hex')
  }
}

export async function uploadDropboxBackup(
  archivePath: string,
  dataDir = getLocalDataDirPath(),
) {
  // Fail early with a clear message if the sign-in was revoked.
  await getDropboxAccessToken(dataDir, true)
  const signal = AbortSignal.timeout(24 * 60 * 60 * 1000)
  const file = await fs.open(archivePath, 'r')
  try {
    const { size } = await file.stat()
    const hasher = new DropboxContentHasher()
    const buffer = Buffer.alloc(UPLOAD_CHUNK_BYTES)

    const started = await dropboxFetch(dataDir, {
      url: `${CONTENT_API}/files/upload_session/start`,
      arg: { close: false },
      body: Buffer.alloc(0),
      signal,
    })
    if (!started.ok) throw await dropboxFailure(started, 'upload')
    const { session_id: sessionId } = (await started.json()) as {
      session_id?: string
    }
    if (!sessionId) throw new Error('Dropbox upload could not start.')

    let offset = 0
    while (offset < size) {
      const { bytesRead } = await file.read(
        buffer,
        0,
        Math.min(UPLOAD_CHUNK_BYTES, size - offset),
        offset,
      )
      if (bytesRead === 0) throw new Error('Backup archive ended early.')
      const chunk = Buffer.from(buffer.subarray(0, bytesRead))
      hasher.update(chunk)
      const appended = await dropboxFetch(dataDir, {
        url: `${CONTENT_API}/files/upload_session/append_v2`,
        arg: { cursor: { session_id: sessionId, offset }, close: false },
        body: chunk,
        signal,
      })
      if (!appended.ok) throw await dropboxFailure(appended, 'upload')
      await appended.body?.cancel()
      offset += bytesRead
    }

    // Finishing commits the whole file at once and replaces the previous
    // backup; Dropbox keeps earlier versions in the file's version history.
    const finished = await dropboxFetch(dataDir, {
      url: `${CONTENT_API}/files/upload_session/finish`,
      arg: {
        cursor: { session_id: sessionId, offset },
        commit: {
          path: DROPBOX_BACKUP_PATH,
          mode: 'overwrite',
          autorename: false,
          mute: true,
        },
      },
      body: Buffer.alloc(0),
      signal,
    })
    if (!finished.ok) throw await dropboxFailure(finished, 'upload')
    const saved = (await finished.json()) as DropboxFileMetadata
    if (saved.size !== size || saved.content_hash !== hasher.digest()) {
      throw new Error('Dropbox stored an incomplete backup. Try again.')
    }
  } finally {
    await file.close()
  }
}

export async function downloadDropboxBackup(
  archivePath: string,
  dataDir = getLocalDataDirPath(),
) {
  const metadata = await getBackupMetadata(dataDir)
  if (!metadata) throw new Error('There is no Dropbox backup to restore.')
  if ((metadata.size ?? 0) > MAX_CLOUD_ARCHIVE_BYTES) {
    throw new Error('Backup archive exceeds the supported restore size.')
  }
  const signal = AbortSignal.timeout(12 * 60 * 60 * 1000)
  const response = await dropboxFetch(dataDir, {
    url: `${CONTENT_API}/files/download`,
    arg: { path: DROPBOX_BACKUP_PATH },
    signal,
  })
  if (!response.ok) throw await dropboxFailure(response, 'download')
  if (!response.body)
    throw new Error('Dropbox returned an empty response body.')
  await pipeline(
    Readable.fromWeb(response.body as import('node:stream/web').ReadableStream),
    new RestoreSizeLimitStream(MAX_CLOUD_ARCHIVE_BYTES),
    createWriteStream(archivePath, { mode: 0o600 }),
    { signal },
  )
}
