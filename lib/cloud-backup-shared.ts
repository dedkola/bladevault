// Cloud destinations a backup can go to. One is connected at a time, so the
// backup job, restore job and automatic backup always agree on where data is.
export const CLOUD_BACKUP_PROVIDERS = ['google-drive', 'dropbox'] as const
export type CloudBackupProviderId = (typeof CLOUD_BACKUP_PROVIDERS)[number]

export const CLOUD_BACKUP_PROVIDER_LABELS: Record<
  CloudBackupProviderId,
  string
> = {
  'google-drive': 'Google Drive',
  dropbox: 'Dropbox',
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

// A backup job archives the vault and uploads it to the connected provider.
export type CloudBackupJobState = {
  id: string | null
  status: 'idle' | 'running' | 'success' | 'error'
  phase: 'preparing' | 'uploading' | null
  // The destination of the current or last job.
  provider: CloudBackupProviderId | null
  message: string | null
}

export const IDLE_CLOUD_BACKUP_JOB: CloudBackupJobState = {
  id: null,
  status: 'idle',
  phase: null,
  provider: null,
  message: null,
}
