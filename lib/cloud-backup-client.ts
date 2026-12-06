'use client'

import { parseApiError } from '@/lib/cloud-backup'
import { getApiErrorMessage, readJsonResponse } from '@/lib/api-response'
import {
  CLOUD_BACKUP_PROVIDERS,
  type CloudBackupJobState,
  type CloudBackupProviderId,
} from '@/lib/cloud-backup-shared'

export type CloudConnection = {
  connected: boolean
  // Every connected cloud, in upload order.
  providers: CloudBackupProviderId[]
}

// Reads only which clouds this device holds a sign-in for, without contacting
// a provider, so it is cheap enough to check on every app load.
export async function getCloudConnection(): Promise<CloudConnection> {
  const response = await fetch('/api/cloud-backup/connection', {
    cache: 'no-store',
  })
  // Targets without a local server have no cloud backup.
  if (response.status === 404) return { connected: false, providers: [] }
  const data = await readJsonResponse<{
    connected?: unknown
    providers?: unknown
    provider?: unknown
    error?: string
  }>(response)
  if (!response.ok || typeof data.connected !== 'boolean') {
    throw new Error(
      getApiErrorMessage(data, 'Could not read the cloud backup connection.'),
    )
  }
  const listed = Array.isArray(data.providers)
    ? data.providers
    : data.provider
      ? [data.provider]
      : []
  const providers = CLOUD_BACKUP_PROVIDERS.filter((id) => listed.includes(id))
  return { connected: data.connected, providers }
}

export async function getCloudConnected(): Promise<boolean> {
  return (await getCloudConnection()).connected
}

// The local server holds the cloud sign-ins, so the request needs no
// credentials from the browser. Without a provider the backup goes to every
// connected cloud in turn.
export async function startCloudBackupArchive(
  provider?: CloudBackupProviderId,
): Promise<{
  job: CloudBackupJobState
  started: boolean
}> {
  const response = await fetch('/api/cloud-backup/job', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(provider ? { provider } : {}),
  })

  if (!response.ok) {
    throw new Error(await parseApiError(response))
  }

  const data = await readJsonResponse<{
    job?: CloudBackupJobState
    started?: boolean
  }>(response)
  if (!data.job) throw new Error('Backup server did not return a job status.')
  return { job: data.job, started: data.started === true }
}

export async function getCloudBackupJob(): Promise<CloudBackupJobState> {
  const response = await fetch('/api/cloud-backup/job', { cache: 'no-store' })
  const data = await readJsonResponse<{
    job?: CloudBackupJobState
    error?: string
  }>(response)
  if (!response.ok || !data.job) {
    throw new Error(getApiErrorMessage(data, 'Failed to read backup status'))
  }

  return data.job
}
