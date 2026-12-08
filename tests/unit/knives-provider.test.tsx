// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  KnivesProvider,
  useKnives,
} from '@/components/providers/knives-provider'
import {
  IDLE_CLOUD_BACKUP_JOB,
  type CloudBackupJobState,
} from '@/lib/cloud-backup-shared'
import { DRIVE_CONNECTION_EVENT } from '@/lib/drive-backup-shared'
import { MAINTENANCE_UPDATED_EVENT } from '@/lib/maintenance-due'
import { SETTINGS_UPDATED_EVENT } from '@/lib/settings-shared'
import { createKnife } from '@/tests/fixtures/knife'
import {
  INITIAL_VAULT_CLIENT_STATE,
  setVaultClientState,
  VAULT_EXTERNAL_CHANGE_EVENT,
} from '@/lib/vault-client-state'

const { getCloudBackupJob, getCloudConnected, startCloudBackupArchive } =
  vi.hoisted(() => ({
    getCloudBackupJob: vi.fn(),
    getCloudConnected: vi.fn(),
    startCloudBackupArchive: vi.fn(),
  }))

vi.mock('@/lib/cloud-backup-client', () => ({
  getCloudConnected,
  getCloudBackupJob,
  startCloudBackupArchive,
}))

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function ProviderConsumer({ page = 'Settings' }: { page?: string }) {
  const {
    addToCompare,
    cloudBackupJob,
    collectionCurrency,
    dimensionUnit,
    isLoading,
    scheduleVaultBackup,
    startVaultBackup,
    updateKnife,
  } = useKnives()

  return (
    <div>
      <h1>{page}</h1>
      <span>{isLoading ? 'loading' : 'ready'}</span>
      <span data-testid="dimension-unit">{dimensionUnit}</span>
      <span data-testid="collection-currency">{collectionCurrency}</span>
      <span data-testid="backup-status">{cloudBackupJob.status}</span>
      <button onClick={() => void updateKnife('knife', { brand: 'Changed' })}>
        Edit
      </button>
      <button onClick={() => void updateKnife('knife', { pinned: true })}>
        Pin
      </button>
      <button onClick={() => void addToCompare('knife')}>Compare</button>
      <button onClick={scheduleVaultBackup}>Maintenance mutation</button>
      <button onClick={() => void startVaultBackup()}>Backup now</button>
    </div>
  )
}

async function renderProvider() {
  let rendered: ReturnType<typeof render> | undefined
  await act(async () => {
    rendered = render(
      <KnivesProvider>
        <ProviderConsumer />
      </KnivesProvider>,
    )
  })
  expect(screen.getByText('ready')).toBeInTheDocument()
  return rendered!
}

async function clickButton(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }))
  })
}

async function advanceTime(milliseconds: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds)
  })
}

async function disableAutomaticBackup() {
  await act(async () => {
    window.dispatchEvent(
      new CustomEvent(SETTINGS_UPDATED_EVENT, {
        detail: { driveAutoBackupEnabled: false },
      }),
    )
  })
}

describe('KnivesProvider background backup', () => {
  let serverJob: CloudBackupJobState

  beforeEach(() => {
    vi.useFakeTimers()
    setVaultClientState(INITIAL_VAULT_CLIENT_STATE)
    serverJob = { ...IDLE_CLOUD_BACKUP_JOB }
    getCloudBackupJob.mockReset().mockImplementation(async () => serverJob)
    getCloudConnected.mockReset().mockResolvedValue(true)
    startCloudBackupArchive.mockReset().mockImplementation(async () => {
      serverJob = {
        ...IDLE_CLOUD_BACKUP_JOB,
        id: `backup-${startCloudBackupArchive.mock.calls.length}`,
        status: 'running',
        phase: 'preparing',
      }
      return { job: serverJob, started: true }
    })

    const knife = createKnife({ id: 'knife' })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url === '/api/settings') {
          return jsonResponse({
            settings: {
              driveAutoBackupEnabled: true,
              pinnedItemsFirst: true,
              timeFormat: '12h',
              dimensionUnit: 'mm',
              collectionCurrency: 'AUD',
              cardFields: ['bladeStyle', 'handleMaterial'],
              customFields: [],
            },
          })
        }
        if (url === '/api/cloud-backup/job') {
          return jsonResponse({ job: serverJob })
        }
        if (url === '/api/vault/changes') {
          return jsonResponse({ token: 'unchanged' })
        }
        if (url === '/api/knives' && !init?.method) {
          return jsonResponse({ knives: [knife] })
        }
        if (url === '/api/compare' && !init?.method) {
          return jsonResponse({ compareIds: [] })
        }
        if (url === '/api/compare' && init?.method === 'POST') {
          return jsonResponse({ compareIds: ['knife'] })
        }
        if (url === '/api/knives/knife' && init?.method === 'PATCH') {
          const updates = JSON.parse(String(init.body)) as Record<
            string,
            unknown
          >
          return jsonResponse({ knife: { ...knife, ...updates } })
        }
        throw new Error(`Unexpected fetch: ${url} ${init?.method ?? 'GET'}`)
      }),
    )
  })

  afterEach(() => {
    cleanup()
    setVaultClientState(INITIAL_VAULT_CLIENT_STATE)
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  function finishServerJob() {
    serverJob = {
      ...serverJob,
      status: 'success',
      phase: null,
    }
  }

  it('clears the retired BladeVault cloud account session', async () => {
    window.localStorage.setItem(
      'bladevault.cloudAuthState',
      JSON.stringify({ sessionToken: 'old-session' }),
    )
    await renderProvider()
    expect(window.localStorage.getItem('bladevault.cloudAuthState')).toBeNull()
  })

  it('loads dimension units and updates consumers when the preference changes', async () => {
    await renderProvider()
    expect(screen.getByTestId('dimension-unit')).toHaveTextContent('mm')
    await act(async () => {
      window.dispatchEvent(
        new CustomEvent(SETTINGS_UPDATED_EVENT, {
          detail: { dimensionUnit: 'both' },
        }),
      )
    })
    expect(screen.getByTestId('dimension-unit')).toHaveTextContent('both')
    await act(async () => {
      window.dispatchEvent(
        new CustomEvent(SETTINGS_UPDATED_EVENT, {
          detail: { dimensionUnit: 'cm' },
        }),
      )
    })
    expect(screen.getByTestId('dimension-unit')).toHaveTextContent('in')
  })

  it('loads the collection currency and follows settings changes', async () => {
    await renderProvider()
    const currency = () => screen.getByTestId('collection-currency')
    expect(currency()).toHaveTextContent('AUD')
    await act(async () => {
      window.dispatchEvent(
        new CustomEvent(SETTINGS_UPDATED_EVENT, {
          detail: { collectionCurrency: 'JPY' },
        }),
      )
    })
    expect(currency()).toHaveTextContent('JPY')
    await act(async () => {
      window.dispatchEvent(
        new CustomEvent(SETTINGS_UPDATED_EVENT, {
          detail: { dimensionUnit: 'mm' },
        }),
      )
    })
    expect(currency()).toHaveTextContent('JPY')
    await act(async () => {
      window.dispatchEvent(
        new CustomEvent(SETTINGS_UPDATED_EVENT, {
          detail: { collectionCurrency: 'XYZ' },
        }),
      )
    })
    expect(currency()).toHaveTextContent('USD')
  })

  it('coalesces content edits into one backup after 30 quiet seconds', async () => {
    await renderProvider()

    await clickButton('Edit')
    await advanceTime(20_000)
    await clickButton('Maintenance mutation')
    await advanceTime(29_999)
    expect(startCloudBackupArchive).not.toHaveBeenCalled()

    await advanceTime(1)
    expect(startCloudBackupArchive).toHaveBeenCalledOnce()
    expect(screen.getByTestId('backup-status')).toHaveTextContent('running')
  })

  it('does not schedule a backup for pin-only or comparison changes', async () => {
    await renderProvider()

    await clickButton('Pin')
    await clickButton('Compare')
    await advanceTime(60_000)

    expect(startCloudBackupArchive).not.toHaveBeenCalled()
  })

  it('cancels scheduled backups during restore without uploading after it finishes', async () => {
    await renderProvider()
    await clickButton('Edit')
    await act(async () => {
      setVaultClientState({
        generation: 'before',
        phase: 'preparing',
        readOnly: true,
      })
    })
    await advanceTime(60_000)
    await clickButton('Backup now')
    expect(startCloudBackupArchive).not.toHaveBeenCalled()
    await act(async () => {
      setVaultClientState({
        generation: 'after',
        phase: 'idle',
        readOnly: false,
      })
    })
    await advanceTime(60_000)
    expect(startCloudBackupArchive).not.toHaveBeenCalled()
  })

  it('drops pending follow-up backups when a restore takes over', async () => {
    await renderProvider()
    await clickButton('Backup now')
    await clickButton('Edit')
    await advanceTime(30_000)
    await act(async () => {
      setVaultClientState({
        generation: 'before',
        phase: 'preparing',
        readOnly: true,
      })
    })
    finishServerJob()
    await advanceTime(5_000)
    await act(async () => {
      setVaultClientState({
        generation: 'after',
        phase: 'idle',
        readOnly: false,
      })
    })
    await advanceTime(60_000)
    expect(startCloudBackupArchive).toHaveBeenCalledOnce()
  })

  it('finishes automatic backup without a success toast', async () => {
    await renderProvider()
    await clickButton('Edit')
    await advanceTime(30_000)
    expect(startCloudBackupArchive).toHaveBeenCalledOnce()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()

    finishServerJob()
    await advanceTime(5_000)

    expect(screen.getByTestId('backup-status')).toHaveTextContent('success')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('uses one job when a manual backup takes over a scheduled automatic backup', async () => {
    await renderProvider()
    await clickButton('Edit')
    await clickButton('Backup now')
    await clickButton('Backup now')
    expect(startCloudBackupArchive).toHaveBeenCalledOnce()

    finishServerJob()
    await advanceTime(5_000)
    await advanceTime(30_000)

    expect(startCloudBackupArchive).toHaveBeenCalledOnce()
  })

  it('does not duplicate a running automatic job when Backup now is selected', async () => {
    await renderProvider()
    await clickButton('Edit')
    await advanceTime(30_000)
    await clickButton('Backup now')

    expect(screen.getByTestId('backup-status')).toHaveTextContent('running')
    expect(startCloudBackupArchive).toHaveBeenCalledOnce()
  })

  it('keeps an accepted job running when the Settings child is replaced', async () => {
    const rendered = await renderProvider()
    await clickButton('Backup now')
    expect(screen.getByTestId('backup-status')).toHaveTextContent('running')

    await act(async () => {
      rendered.rerender(
        <KnivesProvider>
          <ProviderConsumer key="collection" page="Collection" />
        </KnivesProvider>,
      )
    })
    expect(
      screen.getByRole('heading', { name: 'Collection' }),
    ).toBeInTheDocument()
    expect(screen.getByTestId('backup-status')).toHaveTextContent('running')

    finishServerJob()
    await advanceTime(5_000)

    expect(screen.getByTestId('backup-status')).toHaveTextContent('success')
    expect(startCloudBackupArchive).toHaveBeenCalledOnce()
  })

  it('coalesces edits during a running job into one delayed follow-up backup', async () => {
    await renderProvider()
    await clickButton('Backup now')
    await clickButton('Edit')
    await clickButton('Maintenance mutation')
    await advanceTime(30_000)
    expect(startCloudBackupArchive).toHaveBeenCalledOnce()

    finishServerJob()
    await advanceTime(5_000)
    expect(screen.getByTestId('backup-status')).toHaveTextContent('success')
    expect(startCloudBackupArchive).toHaveBeenCalledOnce()
    await advanceTime(29_999)
    expect(startCloudBackupArchive).toHaveBeenCalledOnce()

    await advanceTime(1)
    expect(startCloudBackupArchive).toHaveBeenCalledTimes(2)
    await advanceTime(30_000)
    expect(startCloudBackupArchive).toHaveBeenCalledTimes(2)
  })

  it('backs up recent edits after joining an older job from another window', async () => {
    await renderProvider()
    startCloudBackupArchive.mockImplementationOnce(async () => {
      serverJob = {
        ...IDLE_CLOUD_BACKUP_JOB,
        id: 'other-window-backup',
        status: 'running',
        phase: 'uploading',
      }
      return { job: serverJob, started: false }
    })
    await clickButton('Edit')
    await advanceTime(30_000)
    expect(startCloudBackupArchive).toHaveBeenCalledOnce()
    expect(screen.getByTestId('backup-status')).toHaveTextContent('running')

    finishServerJob()
    await advanceTime(5_000)
    expect(screen.getByTestId('backup-status')).toHaveTextContent('success')
    await advanceTime(29_999)
    expect(startCloudBackupArchive).toHaveBeenCalledOnce()

    await advanceTime(1)
    expect(startCloudBackupArchive).toHaveBeenCalledTimes(2)
    finishServerJob()
    await advanceTime(60_000)
    expect(startCloudBackupArchive).toHaveBeenCalledTimes(2)
  })

  it('cancels a scheduled backup when automatic backup is disabled', async () => {
    await renderProvider()
    await clickButton('Edit')
    await disableAutomaticBackup()
    await advanceTime(60_000)

    expect(startCloudBackupArchive).not.toHaveBeenCalled()
  })

  it('discards a pending follow-up when automatic backup is disabled', async () => {
    await renderProvider()
    await clickButton('Backup now')
    await clickButton('Edit')
    await advanceTime(30_000)
    await disableAutomaticBackup()

    finishServerJob()
    await advanceTime(60_000)

    expect(screen.getByTestId('backup-status')).toHaveTextContent('success')
    expect(startCloudBackupArchive).toHaveBeenCalledOnce()
  })

  it('cancels queued browser idle work when automatic backup is disabled', async () => {
    const requestIdleCallback = vi.fn(() => 17)
    const cancelIdleCallback = vi.fn()
    vi.stubGlobal('requestIdleCallback', requestIdleCallback)
    vi.stubGlobal('cancelIdleCallback', cancelIdleCallback)
    await renderProvider()
    await clickButton('Edit')
    await advanceTime(30_000)

    expect(requestIdleCallback).toHaveBeenCalledOnce()
    expect(startCloudBackupArchive).not.toHaveBeenCalled()
    await disableAutomaticBackup()
    expect(cancelIdleCallback).toHaveBeenCalledWith(17)
    await advanceTime(60_000)

    expect(startCloudBackupArchive).not.toHaveBeenCalled()
  })

  describe('Google Drive connection', () => {
    async function setDriveConnection(connected: boolean) {
      await act(async () => {
        window.dispatchEvent(
          new CustomEvent(DRIVE_CONNECTION_EVENT, { detail: { connected } }),
        )
      })
    }

    it('does not back up until Google Drive is connected', async () => {
      getCloudConnected.mockResolvedValue(false)
      await renderProvider()

      await clickButton('Edit')
      await advanceTime(60_000)
      expect(startCloudBackupArchive).not.toHaveBeenCalled()

      await setDriveConnection(true)
      await clickButton('Edit')
      await advanceTime(30_000)
      expect(startCloudBackupArchive).toHaveBeenCalledOnce()
    })

    it('cancels a scheduled backup when the last cloud disconnects', async () => {
      await renderProvider()

      await clickButton('Edit')
      // A disconnect makes the provider ask the server what is still connected.
      getCloudConnected.mockResolvedValue(false)
      await setDriveConnection(false)
      await advanceTime(60_000)

      expect(startCloudBackupArchive).not.toHaveBeenCalled()
    })

    it('keeps backing up when another cloud is still connected', async () => {
      await renderProvider()

      await clickButton('Edit')
      await setDriveConnection(false)
      await advanceTime(30_000)

      expect(startCloudBackupArchive).toHaveBeenCalledOnce()
    })

    it('re-reads the connection after a backup fails', async () => {
      await renderProvider()
      await clickButton('Edit')
      await advanceTime(30_000)
      expect(getCloudConnected).toHaveBeenCalledOnce()

      serverJob = {
        ...serverJob,
        status: 'error',
        phase: null,
        message: 'Google Drive access is no longer valid.',
      }
      getCloudConnected.mockResolvedValue(false)
      await advanceTime(5_000)

      expect(screen.getByTestId('backup-status')).toHaveTextContent('error')
      expect(getCloudConnected).toHaveBeenCalledTimes(2)

      await clickButton('Edit')
      await advanceTime(60_000)
      expect(startCloudBackupArchive).toHaveBeenCalledOnce()
    })
  })
})

describe('KnivesProvider external vault changes', () => {
  let token: string
  let brand: string
  let knivesFetches: number

  function BrandConsumer() {
    const { knives, isLoading } = useKnives()
    return <span>{isLoading ? 'loading' : (knives[0]?.brand ?? 'none')}</span>
  }

  beforeEach(() => {
    vi.useFakeTimers()
    token = 'gen:1:0'
    brand = 'Before'
    knivesFetches = 0
    getCloudConnected.mockReset().mockResolvedValue(false)
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url === '/api/vault/changes') return jsonResponse({ token })
        if (url === '/api/knives') {
          knivesFetches += 1
          return jsonResponse({
            knives: [createKnife({ id: 'knife', brand })],
          })
        }
        if (url === '/api/compare') return jsonResponse({ compareIds: [] })
        if (url === '/api/settings') return jsonResponse({ settings: {} })
        throw new Error(`Unexpected fetch: ${url}`)
      }),
    )
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('reloads the collection when MCP or the CLI writes the vault', async () => {
    await act(async () => {
      render(
        <KnivesProvider>
          <BrandConsumer />
        </KnivesProvider>,
      )
    })
    expect(screen.getByText('Before')).toBeInTheDocument()

    await advanceTime(5_000)
    expect(knivesFetches).toBe(1)

    const external = vi.fn()
    const maintenance = vi.fn()
    window.addEventListener(VAULT_EXTERNAL_CHANGE_EVENT, external)
    window.addEventListener(MAINTENANCE_UPDATED_EVENT, maintenance)
    try {
      token = 'gen:1:1'
      brand = 'After'
      await act(async () => {
        window.dispatchEvent(new Event('focus'))
      })
      await advanceTime(0)

      expect(screen.getByText('After')).toBeInTheDocument()
      expect(knivesFetches).toBe(2)
      expect(external).toHaveBeenCalledOnce()
      expect(maintenance).toHaveBeenCalledOnce()

      await advanceTime(5_000)
      expect(knivesFetches).toBe(2)
    } finally {
      window.removeEventListener(VAULT_EXTERNAL_CHANGE_EVENT, external)
      window.removeEventListener(MAINTENANCE_UPDATED_EVENT, maintenance)
    }
  })
})
