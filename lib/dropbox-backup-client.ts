'use client'

import { getApiErrorMessage, readJsonResponse } from '@/lib/api-response'
import {
  CLOUD_BACKUP_UNAVAILABLE,
  CLOUD_CONNECTION_EVENT,
  type CloudBackupStatus,
  type CloudConnectionEventDetail,
} from '@/lib/cloud-backup-shared'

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

/**
 * Starts Dropbox sign-in and returns the address to open. Dropbox then shows
 * a code that the user pastes into Settings to finish with
 * `completeDropboxConnect`.
 */
export async function beginDropboxConnect(): Promise<{
  authorizeUrl: string
  state: string
}> {
  const response = await fetch('/api/dropbox-backup/connect', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'begin' }),
  })
  const data = await readJsonResponse<{
    authorizeUrl?: string
    state?: string
    error?: string
  }>(response)
  if (!response.ok || !data.authorizeUrl || !data.state) {
    throw new Error(
      getApiErrorMessage(data, 'Could not start Dropbox sign-in.'),
    )
  }
  return { authorizeUrl: data.authorizeUrl, state: data.state }
}

export async function completeDropboxConnect(
  state: string,
  code: string,
): Promise<CloudBackupStatus> {
  const response = await fetch('/api/dropbox-backup/connect', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'complete', state, code: code.trim() }),
  })
  return readStatus(response, 'Dropbox sign-in failed.')
}

export async function disconnectDropboxBackup(): Promise<CloudBackupStatus> {
  const response = await fetch('/api/dropbox-backup/connect', {
    method: 'DELETE',
  })
  return readStatus(response, 'Could not disconnect Dropbox.')
}
