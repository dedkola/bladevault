import { NextResponse } from 'next/server'
import { requireAppUnlock } from '@/lib/app-lock'
import { VaultOperationBusyError } from '@/lib/vault-operation'
import {
  getCloudBackupJobState,
  startCloudBackupJob,
} from '@/lib/cloud-backup-job'
import { getConnectedCloudProvider } from '@/lib/cloud-backup-providers'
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

  // Backups go to the one cloud the user connected: Google Drive or Dropbox.
  const provider = await getConnectedCloudProvider()
  if (!provider) {
    return NextResponse.json(
      { error: 'Connect Google Drive or Dropbox before starting a backup.' },
      { status: 400 },
    )
  }

  try {
    const started = getCloudBackupJobState().status !== 'running'
    return NextResponse.json(
      { job: startCloudBackupJob(provider), started },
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
