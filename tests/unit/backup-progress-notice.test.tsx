// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  IDLE_CLOUD_BACKUP_JOB,
  type CloudBackupJobState,
} from '@/lib/cloud-backup-shared'

const state = vi.hoisted(() => ({
  job: null as CloudBackupJobState | null,
}))

vi.mock('@/components/providers/knives-provider', () => ({
  useKnives: () => ({ cloudBackupJob: state.job }),
}))
vi.mock('@/components/providers/vault-restore-provider', () => ({
  useVaultRestore: () => ({ readOnly: false, job: { phase: null } }),
}))

import { BackupProgressNotice } from '@/components/vault-task-notice'

const running: CloudBackupJobState = {
  id: 'job-1',
  status: 'running',
  phase: 'preparing',
  provider: 'google-drive',
  providers: ['google-drive'],
  results: [],
  message: null,
}

function renderWith(job: CloudBackupJobState) {
  state.job = job
  return render(<BackupProgressNotice />)
}

function finish(
  view: ReturnType<typeof render>,
  job: Partial<CloudBackupJobState>,
) {
  state.job = { ...running, phase: null, ...job }
  view.rerender(<BackupProgressNotice />)
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('BackupProgressNotice', () => {
  it('says the backup finished instead of vanishing, then hides', () => {
    const view = renderWith(running)
    expect(screen.getByRole('progressbar')).toBeInTheDocument()

    finish(view, { status: 'success' })
    expect(screen.getByText('Backed up to Google Drive.')).toBeInTheDocument()
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()

    act(() => vi.advanceTimersByTime(4_000))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('names Dropbox when the backup went there', () => {
    const view = renderWith({
      ...running,
      provider: 'dropbox',
      providers: ['dropbox'],
    })
    expect(screen.getByText(/Preparing Dropbox backup/)).toBeInTheDocument()
    finish(view, {
      provider: 'dropbox',
      providers: ['dropbox'],
      status: 'success',
    })
    expect(screen.getByText('Backed up to Dropbox.')).toBeInTheDocument()
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()

    act(() => vi.advanceTimersByTime(4_000))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('reports a failure with a link to the Inbox', () => {
    const view = renderWith(running)
    finish(view, {
      status: 'error',
      message: 'Google Drive upload failed (503).',
    })
    expect(
      screen.getByText(
        'Google Drive backup failed: Google Drive upload failed (503).',
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Details' })).toHaveAttribute(
      'href',
      '/inbox?filter=system',
    )
  })

  it('uploads to Google Drive, then Dropbox, and names both', () => {
    const both: CloudBackupJobState = {
      ...running,
      providers: ['google-drive', 'dropbox'],
    }
    const view = renderWith(both)
    expect(
      screen.getByText(/Preparing backup to Google Drive and Dropbox/),
    ).toBeInTheDocument()

    state.job = { ...both, phase: 'uploading' }
    view.rerender(<BackupProgressNotice />)
    expect(
      screen.getByText(/Uploading backup to Google Drive \(1 of 2\)/),
    ).toBeInTheDocument()

    state.job = { ...both, phase: 'uploading', provider: 'dropbox' }
    view.rerender(<BackupProgressNotice />)
    expect(
      screen.getByText(/Uploading backup to Dropbox \(2 of 2\)/),
    ).toBeInTheDocument()

    finish(view, { ...both, provider: null, status: 'success' })
    expect(
      screen.getByText('Backed up to Google Drive and Dropbox.'),
    ).toBeInTheDocument()
  })

  it('says which cloud got the backup when the other failed', () => {
    const both: CloudBackupJobState = {
      ...running,
      providers: ['google-drive', 'dropbox'],
    }
    const view = renderWith(both)
    finish(view, {
      ...both,
      provider: 'dropbox',
      status: 'error',
      message: 'Dropbox upload failed (503).',
      results: [
        { provider: 'google-drive', status: 'success', message: null },
        {
          provider: 'dropbox',
          status: 'error',
          message: 'Dropbox upload failed (503).',
        },
      ],
    })
    expect(
      screen.getByText(
        'Backed up to Google Drive. Dropbox backup failed: Dropbox upload failed (503).',
      ),
    ).toBeInTheDocument()
  })

  it('shows nothing for a result it did not see running', () => {
    renderWith({ ...IDLE_CLOUD_BACKUP_JOB, status: 'success' })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('does not link to the Inbox when the backup never started', () => {
    const view = renderWith({ ...running, id: null, provider: null })
    finish(view, {
      id: null,
      provider: null,
      status: 'error',
      message: 'Not connected.',
    })
    // No provider accepted the job, so the notice names none.
    expect(
      screen.getByText('Backup failed: Not connected.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })
})
