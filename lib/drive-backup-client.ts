'use client'

import { getApiErrorMessage, readJsonResponse } from '@/lib/api-response'
import { runCloudSignInPopup } from '@/lib/cloud-sign-in-popup'
import {
  DRIVE_AUTH_CODE_MESSAGE,
  DRIVE_AUTH_ERROR_MESSAGE,
  DRIVE_BACKUP_UNAVAILABLE,
  DRIVE_CONNECTION_EVENT,
  type DriveBackupStatus,
  type DriveConnectionEventDetail,
} from '@/lib/drive-backup-shared'

function announceConnection(connected: boolean) {
  window.dispatchEvent(
    new CustomEvent<DriveConnectionEventDetail>(DRIVE_CONNECTION_EVENT, {
      detail: { connected },
    }),
  )
}

async function readStatus(
  response: Response,
  fallback: string,
  announce = true,
): Promise<DriveBackupStatus> {
  const data = await readJsonResponse<
    Partial<DriveBackupStatus> & { error?: string }
  >(response)
  if (!response.ok || typeof data.connected !== 'boolean') {
    throw new Error(getApiErrorMessage(data, fallback))
  }
  if (announce) announceConnection(data.connected)
  return {
    available: data.available !== false,
    connected: data.connected,
    file: data.file ?? null,
    message: data.message ?? null,
  }
}

export async function getDriveBackupStatus(): Promise<DriveBackupStatus> {
  const response = await fetch('/api/drive-backup/status', {
    cache: 'no-store',
  })
  // Targets without a local server have no Google Drive backup.
  if (response.status === 404) return DRIVE_BACKUP_UNAVAILABLE
  // Reading Drive status must not announce "disconnected" while Dropbox is
  // the connected cloud, so only a connected Drive announces.
  const status = await readStatus(
    response,
    'Could not read Google Drive status.',
    false,
  )
  if (status.connected) announceConnection(true)
  return status
}

// Reads only whether this device holds a Drive sign-in, without contacting
// Google, so it is cheap enough to check on every app load.
export async function getDriveConnected(): Promise<boolean> {
  const response = await fetch('/api/drive-backup/status?scope=connection', {
    cache: 'no-store',
  })
  if (response.status === 404) return false
  const data = await readJsonResponse<{ connected?: unknown; error?: string }>(
    response,
  )
  if (!response.ok || typeof data.connected !== 'boolean') {
    throw new Error(
      getApiErrorMessage(data, 'Could not read Google Drive status.'),
    )
  }
  return data.connected
}

export async function disconnectDriveBackup(): Promise<DriveBackupStatus> {
  const response = await fetch('/api/drive-backup/connect', {
    method: 'DELETE',
  })
  return readStatus(response, 'Could not disconnect Google Drive.')
}

export async function connectDriveBackup(): Promise<DriveBackupStatus> {
  const response = await runCloudSignInPopup({
    connectPath: '/api/drive-backup/connect',
    popupName: 'bladevault-google-drive',
    signInLabel: 'Google',
    codeMessageType: DRIVE_AUTH_CODE_MESSAGE,
    errorMessageType: DRIVE_AUTH_ERROR_MESSAGE,
  })
  return readStatus(response, 'Google Drive sign-in failed.')
}
