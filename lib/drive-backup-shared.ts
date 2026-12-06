import {
  CLOUD_BACKUP_UNAVAILABLE,
  CLOUD_CONNECTION_EVENT,
  type CloudBackupFile,
  type CloudBackupStatus,
  type CloudConnectionEventDetail,
} from '@/lib/cloud-backup-shared'

export const DRIVE_BACKUP_FILE_NAME = 'bladevault-data.tar.gz'
export const DRIVE_BACKUP_FOLDER_NAME = 'BladeVault'
export const DRIVE_AUTH_CODE_MESSAGE = 'bladevault-drive-auth-code'
export const DRIVE_AUTH_ERROR_MESSAGE = 'bladevault-drive-auth-error'

// Kept for existing imports; any cloud provider announces on the same event.
export const DRIVE_CONNECTION_EVENT = CLOUD_CONNECTION_EVENT

export type DriveConnectionEventDetail = CloudConnectionEventDetail

export type DriveAuthCodeMessage = {
  type: typeof DRIVE_AUTH_CODE_MESSAGE
  code: string
  state: string
}

export type DriveAuthErrorMessage = {
  type: typeof DRIVE_AUTH_ERROR_MESSAGE
  error: { message: string }
}

export type DriveBackupFile = CloudBackupFile

export type DriveBackupStatus = CloudBackupStatus

export const DRIVE_BACKUP_UNAVAILABLE: DriveBackupStatus =
  CLOUD_BACKUP_UNAVAILABLE
