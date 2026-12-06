import { NextResponse } from 'next/server'
import { requireAppUnlock } from '@/lib/app-lock'
import { VaultOperationBusyError } from '@/lib/vault-operation'
import {
  getCloudBackupJobState,
  startCloudBackupJob,
} from '@/lib/cloud-backup-job'
import { getConnectedCloudProviders } from '@/lib/cloud-backup-providers'
import { CLOUD_BACKUP_PROVIDERS } from '@/lib/cloud-backup-shared'
import { reportServerError } from '@/lib/server-error-log'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const locked = requireAppUnlock(request)
  if (locked) return locked
  return NextResponse.json(
    { job: getCloudBackupJobState() },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

export async function POST(request: Request) {
  const locked = requireAppUnlock(request)
  if (locked) return locked

  // A backup goes to every connected cloud in turn, or to the one cloud a
  // Settings section asked for.
  const connected = await getConnectedCloudProviders()
  if (connected.length === 0) {
    return NextResponse.json(
      { error: 'Connect Google Drive or Dropbox before starting a backup.' },
      { status: 400 },
    )
  }
  let body: { provider?: unknown } = {}
  try {
    body = ((await request.json()) as { provider?: unknown }) ?? {}
  } catch {
    // An empty body backs up to every connected cloud.
  }
  let targets = connected
  if (body.provider !== undefined && body.provider !== null) {
    const id = CLOUD_BACKUP_PROVIDERS.find((value) => value === body.provider)
    if (!id) {
      return NextResponse.json({ error: 'Unknown cloud.' }, { status: 400 })
    }
    const provider = connected.find((item) => item.id === id)
    if (!provider) {
      return NextResponse.json(
        { error: 'That cloud is no longer connected. Reload Settings.' },
        { status: 409 },
      )
    }
    targets = [provider]
  }

  try {
    const started = getCloudBackupJobState().status !== 'running'
    return NextResponse.json(
      { job: startCloudBackupJob(targets), started },
      { status: 202, headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (error) {
    if (error instanceof VaultOperationBusyError) {
      return NextResponse.json({ error: error.message }, { status: 409 })
    }
    reportServerError(error, '/api/cloud-backup/job')
    return NextResponse.json(
      { error: 'Could not start background backup. Please try again.' },
      { status: 500 },
    )
  }
}
