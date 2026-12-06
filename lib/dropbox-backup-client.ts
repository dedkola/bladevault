'use client'

import { getApiErrorMessage, readJsonResponse } from '@/lib/api-response'
import {
  CLOUD_BACKUP_UNAVAILABLE,
  CLOUD_CONNECTION_EVENT,
  type CloudBackupStatus,
  type CloudConnectionEventDetail,
} from '@/lib/cloud-backup-shared'
import { runCloudSignInPopup } from '@/lib/cloud-sign-in-popup'
import {
  DROPBOX_AUTH_CODE_MESSAGE,
  DROPBOX_AUTH_ERROR_MESSAGE,
} from '@/lib/dropbox-backup-shared'

function announceConnection(connected: boolean) {
  window.dispatchEvent(
    new CustomEvent<CloudConnectionEventDetail>(CLOUD_CONNECTION_EVENT, {
      detail: { connected },
    }),
  )
}

async function readStatus(
  response: Response,
  fallback: string,
  announce = true,
): Promise<CloudBackupStatus> {
  const data = await readJsonResponse<
    Partial<CloudBackupStatus> & { error?: string }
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

export async function getDropboxBackupStatus(): Promise<CloudBackupStatus> {
  const response = await fetch('/api/dropbox-backup/status', {
    cache: 'no-store',
  })
  // Targets without a local server have no Dropbox backup.
  if (response.status === 404) return CLOUD_BACKUP_UNAVAILABLE
  // Reading Dropbox status must not announce "disconnected" while Google
  // Drive is the connected cloud, so only a connected Dropbox announces.
  const status = await readStatus(
    response,
    'Could not read Dropbox status.',
    false,
  )
  if (status.connected) announceConnection(true)
  return status
}

// One click, like Google Drive: a popup asks the user to allow access and
// closes itself; Dropbox access stays on the server.
export async function connectDropboxBackup(): Promise<CloudBackupStatus> {
  const response = await runCloudSignInPopup({
    connectPath: '/api/dropbox-backup/connect',
    popupName: 'bladevault-dropbox',
    signInLabel: 'Dropbox',
    codeMessageType: DROPBOX_AUTH_CODE_MESSAGE,
    errorMessageType: DROPBOX_AUTH_ERROR_MESSAGE,
  })
  return readStatus(response, 'Dropbox sign-in failed.')
}

export async function disconnectDropboxBackup(): Promise<CloudBackupStatus> {
  const response = await fetch('/api/dropbox-backup/connect', {
    method: 'DELETE',
  })
  return readStatus(response, 'Could not disconnect Dropbox.')
}
