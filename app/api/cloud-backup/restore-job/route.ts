import { requireAppUnlock } from '@/lib/app-lock'
import {
  getCloudRestoreJobState,
  startCloudRestoreJob,
} from '@/lib/cloud-restore-job'
import {
  getVaultAccessState,
  vaultAccessErrorResponse,
  VAULT_GENERATION_HEADER,
} from '@/lib/vault-access'
import { VaultOperationBusyError } from '@/lib/vault-operation'
import { getConnectedCloudProvider } from '@/lib/cloud-backup-providers'
import { CLOUD_BACKUP_PROVIDERS } from '@/lib/cloud-backup-shared'
import { reportServerError } from '@/lib/server-error-log'

async function readExpectedProvider(request: Request) {
  try {
    const body = (await request.json()) as { provider?: unknown }
    return CLOUD_BACKUP_PROVIDERS.find((id) => id === body?.provider) ?? null
  } catch {
    return null
  }
}

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const locked = requireAppUnlock(request)
  if (locked) return locked
  return Response.json(
    { job: getCloudRestoreJobState() },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

export async function POST(request: Request) {
  const locked = requireAppUnlock(request)
  if (locked) return locked
  const generation =
    request.headers.get(VAULT_GENERATION_HEADER) ??
    getVaultAccessState().generation
  // Restores come from the one cloud the user connected.
  const provider = await getConnectedCloudProvider()
  if (!provider)
    return Response.json(
      { error: 'Connect Google Drive or Dropbox before restoring a backup.' },
      { status: 400 },
    )
  // A page that confirmed a restore from one cloud must not restore from
  // another that was connected meanwhile, for example in another window.
  const expected = await readExpectedProvider(request)
  if (expected && expected !== provider.id)
    return Response.json(
      {
        error: `${provider.label} is now the connected cloud. Reload Settings and confirm the restore again.`,
      },
      { status: 409 },
    )
  try {
    return Response.json(startCloudRestoreJob(provider, generation), {
      status: 202,
      headers: { 'Cache-Control': 'no-store' },
    })
  } catch (error) {
    const busy = vaultAccessErrorResponse(error)
    if (busy) return busy
    if (error instanceof VaultOperationBusyError)
      return Response.json({ error: error.message }, { status: 409 })
    reportServerError(error, '/api/cloud-backup/restore-job')
    return Response.json(
      { error: 'Could not start cloud restore. Please try again.' },
      { status: 500 },
    )
  }
}
