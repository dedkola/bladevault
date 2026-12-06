import { requireAppUnlock } from '@/lib/app-lock'
import {
  connectedElsewhereMessage,
  getOtherConnectedCloudProvider,
} from '@/lib/cloud-backup-providers'
import {
  beginDropboxConnect,
  completeDropboxConnect,
  disconnectDropbox,
  getDropboxBackupStatus,
} from '@/lib/dropbox-backup'
import { reportServerError } from '@/lib/server-error-log'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'no-store' }

function parseOrigin(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return url.origin
  } catch {
    return null
  }
}

// Step 1 returns the Dropbox sign-in address on the BladeVault sign-in
// service; step 2 trades the code the popup returns for Dropbox access, which
// never reaches the browser.
export async function POST(request: Request) {
  const locked = requireAppUnlock(request)
  if (locked) return locked

  let body: {
    action?: unknown
    clientOrigin?: unknown
    state?: unknown
    code?: unknown
  }
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: 'Invalid JSON body.' }, { status: 400 })
  }

  if (body?.action !== 'begin' && body?.action !== 'complete') {
    return Response.json({ error: 'Unknown action.' }, { status: 400 })
  }

  // Backups go to one cloud at a time.
  const other = await getOtherConnectedCloudProvider('dropbox')
  if (other) {
    return Response.json(
      { error: connectedElsewhereMessage(other, 'dropbox') },
      { status: 409, headers: noStore },
    )
  }

  if (body.action === 'begin') {
    const clientOrigin = parseOrigin(body.clientOrigin)
    if (!clientOrigin) {
      return Response.json(
        { error: 'clientOrigin is required.' },
        { status: 400 },
      )
    }
    return Response.json(beginDropboxConnect(clientOrigin), {
      headers: noStore,
    })
  }

  const state = typeof body.state === 'string' ? body.state : ''
  const code = typeof body.code === 'string' ? body.code : ''
  if (!state || !code || state.length > 512 || code.length > 4096) {
    return Response.json(
      { error: 'state and code are required.' },
      { status: 400 },
    )
  }
  try {
    await completeDropboxConnect(state, code)
  } catch (error) {
    // These messages are written for the user and never include tokens.
    return Response.json(
      {
        error:
          error instanceof Error ? error.message : 'Dropbox sign-in failed.',
      },
      { status: 400, headers: noStore },
    )
  }
  return Response.json(await getDropboxBackupStatus(), { headers: noStore })
}

export async function DELETE(request: Request) {
  const locked = requireAppUnlock(request)
  if (locked) return locked
  try {
    await disconnectDropbox()
    return Response.json(await getDropboxBackupStatus(), { headers: noStore })
  } catch (error) {
    reportServerError(error, '/api/dropbox-backup/connect')
    return Response.json(
      { error: 'Could not disconnect Dropbox.' },
      { status: 500 },
    )
  }
}
