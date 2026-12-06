import { requireAppUnlock } from '@/lib/app-lock'
import { getDropboxBackupStatus } from '@/lib/dropbox-backup'
import { reportServerError } from '@/lib/server-error-log'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const locked = requireAppUnlock(request)
  if (locked) return locked
  try {
    return Response.json(await getDropboxBackupStatus(), {
      headers: { 'Cache-Control': 'no-store' },
    })
  } catch (error) {
    reportServerError(error, '/api/dropbox-backup/status')
    return Response.json(
      { error: 'Could not read Dropbox backup status.' },
      { status: 500 },
    )
  }
}
