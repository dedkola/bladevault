import type { CloudBackupProviderId } from '@/lib/cloud-backup-shared'

export type CloudRestoreJobState = {
  id: string | null
  status: 'idle' | 'running' | 'success' | 'error'
  phase: 'downloading' | 'validating' | 'applying' | null
  // The source of the current or last restore.
  provider?: CloudBackupProviderId | null
  message: string | null
  restoredAt: string | null
  generation: string | null
}

export const IDLE_CLOUD_RESTORE_JOB: CloudRestoreJobState = {
  id: null,
  status: 'idle',
  phase: null,
  message: null,
  restoredAt: null,
  generation: null,
}
