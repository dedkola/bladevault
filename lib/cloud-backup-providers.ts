import type {
  CloudBackupProviderId,
  CloudBackupStatus,
} from '@/lib/cloud-backup-shared'
import { CLOUD_BACKUP_PROVIDER_LABELS } from '@/lib/cloud-backup-shared'
import {
  disconnectDrive,
  downloadDriveBackup,
  getDriveBackupStatus,
  isDriveConnected,
  uploadDriveBackup,
} from '@/lib/drive-backup'
import {
  disconnectDropbox,
  downloadDropboxBackup,
  getDropboxBackupStatus,
  isDropboxConnected,
  uploadDropboxBackup,
} from '@/lib/dropbox-backup'
import { getLocalDataDirPath } from '@/lib/local-db'

/**
 * A cloud destination for the vault archive. Archive building, restore
 * validation and job bookkeeping are shared; a provider only signs in and
 * moves the archive file.
 */
export type CloudBackupProvider = {
  id: CloudBackupProviderId
  label: string
  // Reads local state only and never contacts the provider.
  isConnected(dataDir: string): Promise<boolean>
  getStatus(dataDir: string): Promise<CloudBackupStatus>
  upload(archivePath: string, dataDir: string): Promise<void>
  download(archivePath: string, dataDir: string): Promise<void>
  disconnect(dataDir: string): Promise<void>
}

// Each call goes through at call time, so a provider module stays replaceable
// in tests and is only touched when it is used.
const PROVIDERS: Record<CloudBackupProviderId, CloudBackupProvider> = {
  'google-drive': {
    id: 'google-drive',
    label: CLOUD_BACKUP_PROVIDER_LABELS['google-drive'],
    isConnected: (dataDir) => isDriveConnected(dataDir),
    getStatus: (dataDir) => getDriveBackupStatus(dataDir),
    upload: (archivePath, dataDir) => uploadDriveBackup(archivePath, dataDir),
    download: (archivePath, dataDir) =>
      downloadDriveBackup(archivePath, dataDir),
    disconnect: (dataDir) => disconnectDrive(dataDir),
  },
  dropbox: {
    id: 'dropbox',
    label: CLOUD_BACKUP_PROVIDER_LABELS.dropbox,
    isConnected: (dataDir) => isDropboxConnected(dataDir),
    getStatus: (dataDir) => getDropboxBackupStatus(dataDir),
    upload: (archivePath, dataDir) => uploadDropboxBackup(archivePath, dataDir),
    download: (archivePath, dataDir) =>
      downloadDropboxBackup(archivePath, dataDir),
    disconnect: (dataDir) => disconnectDropbox(dataDir),
  },
}

export function getCloudBackupProvider(
  id: CloudBackupProviderId,
): CloudBackupProvider {
  return PROVIDERS[id]
}

/**
 * The provider backups and restores use. Only one can be connected at a time;
 * should two sign-ins exist anyway, Google Drive wins as the original choice.
 */
export async function getConnectedCloudProvider(
  dataDir = getLocalDataDirPath(),
): Promise<CloudBackupProvider | null> {
  for (const provider of Object.values(PROVIDERS)) {
    if (await provider.isConnected(dataDir)) return provider
  }
  return null
}

/** Another provider already connected, which blocks connecting `id`. */
export async function getOtherConnectedCloudProvider(
  id: CloudBackupProviderId,
  dataDir = getLocalDataDirPath(),
): Promise<CloudBackupProvider | null> {
  for (const provider of Object.values(PROVIDERS)) {
    if (provider.id !== id && (await provider.isConnected(dataDir)))
      return provider
  }
  return null
}

export function connectedElsewhereMessage(
  other: CloudBackupProvider,
  wanted: CloudBackupProviderId,
): string {
  return `Disconnect ${other.label} before connecting ${CLOUD_BACKUP_PROVIDER_LABELS[wanted]}. Backups go to one cloud at a time.`
}
