// Cloud destinations a backup can go to. Both can be connected; a backup
// uploads to each connected cloud in this order, one after the other.
export const CLOUD_BACKUP_PROVIDERS = ['google-drive', 'dropbox'] as const
export type CloudBackupProviderId = (typeof CLOUD_BACKUP_PROVIDERS)[number]

export const CLOUD_BACKUP_PROVIDER_LABELS: Record<
  CloudBackupProviderId,
  string
> = {
  'google-drive': 'Google Drive',
  dropbox: 'Dropbox',
}

/** Joins cloud names for a sentence: "Google Drive and Dropbox". */
export function joinCloudBackupProviderLabels(
  providers: readonly CloudBackupProviderId[],
): string {
  const labels = providers.map((id) => CLOUD_BACKUP_PROVIDER_LABELS[id])
  if (labels.length <= 1) return labels[0] ?? 'Cloud'
  return `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`
}

export function getCloudBackupProviderLabel(
  provider: CloudBackupProviderId | null | undefined,
): string {
  return provider ? CLOUD_BACKUP_PROVIDER_LABELS[provider] : 'Cloud'
}

// Announces a cloud connect or disconnect to the rest of the app.
export const CLOUD_CONNECTION_EVENT = 'bladevault-drive-connection-change'

export type CloudConnectionEventDetail = { connected: boolean }

export type CloudBackupFile = {
  modifiedTime: string
  size: number
}

export type CloudBackupStatus = {
  // False where this provider cannot run, such as the static web target or a
  // server without the provider's app configuration.
  available: boolean
  connected: boolean
  // The backup currently stored with the provider, when one exists.
  file: CloudBackupFile | null
  // Set when the provider could not be read; the connection itself is kept.
  message: string | null
}

export const CLOUD_BACKUP_UNAVAILABLE: CloudBackupStatus = {
  available: false,
  connected: false,
  file: null,
  message: null,
}

// The largest archive a cloud restore downloads.
export const MAX_CLOUD_ARCHIVE_BYTES = 20 * 1024 * 1024 * 1024

// How one cloud's upload ended within a backup job.
export type CloudBackupProviderResult = {
  provider: CloudBackupProviderId
  status: 'success' | 'error'
  message: string | null
}

// A backup job archives the vault once and uploads it to each target cloud in
// turn. It succeeds only when every upload does.
export type CloudBackupJobState = {
  id: string | null
  status: 'idle' | 'running' | 'success' | 'error'
  phase: 'preparing' | 'uploading' | null
  // While running, the cloud being uploaded to. When finished, the one cloud
  // the result is about, or null when it covers several.
  provider: CloudBackupProviderId | null
  // Every cloud the job uploads to, in upload order.
  providers: CloudBackupProviderId[]
  // Finished uploads so far, in upload order.
  results: CloudBackupProviderResult[]
  message: string | null
}

export const IDLE_CLOUD_BACKUP_JOB: CloudBackupJobState = {
  id: null,
  status: 'idle',
  phase: null,
  provider: null,
  providers: [],
  results: [],
  message: null,
}
