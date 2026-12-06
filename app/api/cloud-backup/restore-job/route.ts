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
import { getConnectedCloudProviders } from '@/lib/cloud-backup-providers'
import {
  CLOUD_BACKUP_PROVIDERS,
  getCloudBackupProviderLabel,
} from '@/lib/cloud-backup-shared'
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
  const connected = await getConnectedCloudProviders()
  if (connected.length === 0)
    return Response.json(
      { error: 'Connect Google Drive or Dropbox before restoring a backup.' },
      { status: 400 },
    )
  // A restore comes from the cloud the user confirmed. Without one, it can
  // only come from the single connected cloud.
  const expected = await readExpectedProvider(request)
  const provider = expected
    ? connected.find(({ id }) => id === expected)
    : connected.length === 1
      ? connected[0]
      : undefined
  if (!provider)
    return Response.json(
      {
        error: expected
          ? `${getCloudBackupProviderLabel(expected)} is no longer connected. Reload Settings and try again.`
          : 'Choose Google Drive or Dropbox to restore from.',
      },
      { status: expected ? 409 : 400 },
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
