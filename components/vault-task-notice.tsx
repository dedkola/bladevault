'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import {
  CloudAlert,
  CloudCheck,
  CloudDownload,
  CloudUpload,
} from 'lucide-react'
import { useKnives } from '@/components/providers/knives-provider'
import { useVaultRestore } from '@/components/providers/vault-restore-provider'
import {
  getCloudBackupProviderLabel,
  joinCloudBackupProviderLabels,
  type CloudBackupProviderId,
  type CloudBackupProviderResult,
} from '@/lib/cloud-backup-shared'
import { cn } from '@/lib/utils'

// Backup and restore report phases, not byte counts, so the bar eases toward
// the end of the current phase and never claims to be finished before it is.
export function useEstimatedProgress(
  active: boolean,
  floor: number,
  ceiling: number,
) {
  const [value, setValue] = useState(floor)
  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(() => {
      setValue((current) => {
        const base = Math.max(current, floor)
        return base + (ceiling - base) * 0.06
      })
    }, 600)
    return () => window.clearInterval(timer)
  }, [active, floor, ceiling])
  return Math.min(Math.round(Math.max(value, floor)), 99)
}

const NOTICE_ICONS = {
  download: CloudDownload,
  upload: CloudUpload,
  success: CloudCheck,
  error: CloudAlert,
} as const

export function VaultTaskNotice({
  icon,
  message,
  percent,
  action,
}: {
  icon: keyof typeof NOTICE_ICONS
  message: string
  percent: number | null
  action?: React.ReactNode
}) {
  const Icon = NOTICE_ICONS[icon]
  return (
    <div
      role="status"
      aria-live="polite"
      data-vault-task-notice={icon}
      className="fixed bottom-4 left-1/2 z-40 w-[min(30rem,calc(100%-2rem))] -translate-x-1/2 rounded-lg border bg-background px-3 py-2 text-xs text-muted-foreground shadow-sm"
    >
      <div className="flex items-center gap-2">
        <Icon
          className={cn(
            'size-4 shrink-0',
            icon === 'success' && 'text-emerald-600 dark:text-emerald-400',
            icon === 'error' && 'text-red-600 dark:text-red-400',
          )}
        />
        <span className="min-w-0 flex-1">{message}</span>
        {action}
        {percent !== null ? (
          <span className="shrink-0 tabular-nums">{percent}%</span>
        ) : null}
      </div>
      {percent !== null ? (
        <div
          role="progressbar"
          aria-label={message}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="mt-2 h-1 overflow-hidden rounded-full bg-muted"
        >
          <div
            className="h-full rounded-full bg-foreground/60 transition-[width] duration-500 ease-out"
            style={{ width: `${percent}%` }}
          />
        </div>
      ) : null}
    </div>
  )
}

export function RestoreProgressNotice({ message }: { message: string }) {
  const { job } = useVaultRestore()
  const [floor, ceiling] =
    job.phase === 'applying'
      ? [85, 97]
      : job.phase === 'validating'
        ? [65, 85]
        : [3, 65]
  const percent = useEstimatedProgress(true, floor, ceiling)
  return <VaultTaskNotice icon="download" message={message} percent={percent} />
}

// The job names its provider once the server accepts it; before that the
// notice stays generic.
function cloudLabel(provider: CloudBackupProviderId | null): string | null {
  return provider ? getCloudBackupProviderLabel(provider) : null
}

function BackupProgressBar({
  uploading,
  provider,
  providers,
}: {
  uploading: boolean
  provider: CloudBackupProviderId | null
  // Every cloud the job uploads to, one after the other.
  providers: CloudBackupProviderId[]
}) {
  const label = cloudLabel(provider)
  const step = provider ? providers.indexOf(provider) : -1
  const percent = useEstimatedProgress(
    true,
    uploading ? 45 : 3,
    uploading ? 97 : 45,
  )
  return (
    <VaultTaskNotice
      icon="upload"
      message={
        uploading
          ? `Uploading backup${label ? ` to ${label}` : ''}${
              providers.length > 1 && step >= 0
                ? ` (${step + 1} of ${providers.length})`
                : ''
            }. You can keep working.`
          : providers.length > 1
            ? `Preparing backup to ${joinCloudBackupProviderLabels(providers)}. You can keep working.`
            : `Preparing ${label ? `${label} backup` : 'backup'}. You can keep working.`
      }
      percent={percent}
    />
  )
}

const BACKUP_RESULT_MS = { success: 4_000, error: 10_000 } as const

type BackupResult = {
  status: 'success' | 'error'
  message: string | null
  provider: CloudBackupProviderId | null
  providers: CloudBackupProviderId[]
  results: CloudBackupProviderResult[]
  /** Only a job the server ran records its failure in the Inbox. */
  recorded: boolean
}

function backupFailureText(
  message: string | null,
  provider: CloudBackupProviderId | null,
  results: CloudBackupProviderResult[],
): string {
  const label = cloudLabel(provider)
  const failed = label ? `${label} backup failed` : 'Backup failed'
  const detail = message?.trim().replace(/\.$/, '')
  const failure =
    detail && !/backup failed/i.test(detail)
      ? `${failed}: ${detail}.`
      : `${failed}.`
  // When one cloud got the backup and another did not, say both.
  const saved = results
    .filter((result) => result.status === 'success')
    .map((result) => result.provider)
  return saved.length > 0
    ? `Backed up to ${joinCloudBackupProviderLabels(saved)}. ${failure}`
    : failure
}

/**
 * The bottom notice for cloud backups (Google Drive or Dropbox). While a backup runs it shows
 * the phase; when it ends it briefly says whether it worked, so the bar never
 * just vanishes. Failures are also kept in the Inbox.
 */
export function BackupProgressNotice() {
  const { cloudBackupJob } = useKnives()
  const { readOnly } = useVaultRestore()
  const [result, setResult] = useState<BackupResult | null>(null)
  const [previousStatus, setPreviousStatus] = useState(cloudBackupJob.status)

  // Note the moment a running backup ends, during render rather than in an
  // effect, so the result replaces the progress bar without a blank frame.
  if (previousStatus !== cloudBackupJob.status) {
    setPreviousStatus(cloudBackupJob.status)
    if (cloudBackupJob.status === 'running') {
      setResult(null)
    } else if (
      previousStatus === 'running' &&
      (cloudBackupJob.status === 'success' || cloudBackupJob.status === 'error')
    ) {
      setResult({
        status: cloudBackupJob.status,
        message: cloudBackupJob.message,
        provider: cloudBackupJob.provider,
        providers: cloudBackupJob.providers,
        results: cloudBackupJob.results,
        recorded: cloudBackupJob.id !== null,
      })
    }
  }

  useEffect(() => {
    if (!result) return
    const timer = window.setTimeout(
      () => setResult(null),
      BACKUP_RESULT_MS[result.status],
    )
    return () => window.clearTimeout(timer)
  }, [result])

  if (readOnly) return null
  if (cloudBackupJob.status === 'running') {
    return (
      <BackupProgressBar
        uploading={cloudBackupJob.phase === 'uploading'}
        provider={cloudBackupJob.provider}
        providers={cloudBackupJob.providers}
      />
    )
  }
  if (result?.status === 'success') {
    return (
      <VaultTaskNotice
        icon="success"
        message={
          result.providers.length > 0
            ? `Backed up to ${joinCloudBackupProviderLabels(result.providers)}.`
            : result.provider
              ? `Backed up to ${getCloudBackupProviderLabel(result.provider)}.`
              : 'Backed up.'
        }
        percent={null}
      />
    )
  }
  if (result?.status === 'error') {
    return (
      <VaultTaskNotice
        icon="error"
        message={backupFailureText(
          result.message,
          result.provider,
          result.results,
        )}
        percent={null}
        action={
          result.recorded ? (
            <Link
              href="/inbox?filter=system"
              onClick={() => setResult(null)}
              className="shrink-0 font-medium text-foreground underline underline-offset-2"
            >
              Details
            </Link>
          ) : null
        }
      />
    )
  }
  return null
}
