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

// Step 1 returns the Dropbox sign-in address; the user approves there and
// pastes the code Dropbox shows. Step 2 trades that code for Dropbox access,
// which never reaches the browser.
export async function POST(request: Request) {
  const locked = requireAppUnlock(request)
  if (locked) return locked

  let body: { action?: unknown; state?: unknown; code?: unknown }
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: 'Invalid JSON body.' }, { status: 400 })
  }

  if (body?.action !== 'begin' && body?.action !== 'complete') {
    return Response.json({ error: 'Unknown action.' }, { status: 400 })
  }

  const other = await getOtherConnectedCloudProvider('dropbox')
  if (other) {
    return Response.json(
      { error: connectedElsewhereMessage(other, 'dropbox') },
      { status: 409, headers: noStore },
    )
  }

  if (body.action === 'begin') {
    try {
      return Response.json(beginDropboxConnect(), { headers: noStore })
    } catch (error) {
      return Response.json(
        {
          error:
            error instanceof Error
              ? error.message
              : 'Could not start Dropbox sign-in.',
        },
        { status: 400, headers: noStore },
      )
    }
  }

  const state = typeof body.state === 'string' ? body.state : ''
  const code = typeof body.code === 'string' ? body.code.trim() : ''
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
