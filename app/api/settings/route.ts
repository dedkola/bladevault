import { withVaultMutationRequest } from '@/lib/vault-mutation-request'
import { requireAppUnlock } from '@/lib/app-lock'
import { NextResponse } from 'next/server'
import {
  getConfiguredLocalDataDirPath,
  getDefaultLocalDataDirPath,
  getDockerHostDataMountPath,
  getLocalDataDirPath,
  isLocalDataDirManagedByEnv,
  isContainerizedRuntime,
} from '@/lib/local-db'
import { AppSettings, getSettings, saveSettings } from '@/lib/settings'
import { reportServerError } from '@/lib/server-error-log'

export async function GET(request: Request) {
  const locked = requireAppUnlock(request)
  if (locked) return locked

  try {
    const settings = getSettings()
    const configuredLocalDataPath = getConfiguredLocalDataDirPath()
    const defaultLocalDataPath = getDefaultLocalDataDirPath()
    const localDataPath = getLocalDataDirPath()
    const dockerHostDataMountPath = getDockerHostDataMountPath()
    const isContainerized = isContainerizedRuntime()
    return NextResponse.json(
      {
        configuredLocalDataPath,
        dataDirManagedByEnv: isLocalDataDirManagedByEnv(),
        defaultLocalDataPath,
        settings,
        localDataPath,
        dockerHostDataMountPath,
        isContainerized,
      },
      {
        headers: {
          'Cache-Control': 'no-store',
        },
      },
    )
  } catch (error) {
    reportServerError(error, '/api/settings')
    const message = error instanceof Error ? error.message : 'Unknown error'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

export async function POST(request: Request) {
  return withVaultMutationRequest(request, async () => {
    const locked = requireAppUnlock(request)
    if (locked) return locked

    try {
      const body = (await request.json()) as Partial<AppSettings>
      const settings = saveSettings(body)
      const configuredLocalDataPath = getConfiguredLocalDataDirPath()
      const defaultLocalDataPath = getDefaultLocalDataDirPath()
      const localDataPath = getLocalDataDirPath()
      const dockerHostDataMountPath = getDockerHostDataMountPath()
      const isContainerized = isContainerizedRuntime()
      return NextResponse.json(
        {
          configuredLocalDataPath,
          dataDirManagedByEnv: isLocalDataDirManagedByEnv(),
          defaultLocalDataPath,
          settings,
          localDataPath,
          dockerHostDataMountPath,
          isContainerized,
        },
        {
          headers: {
            'Cache-Control': 'no-store',
          },
        },
      )
    } catch (error) {
      reportServerError(error, '/api/settings')
      const message = error instanceof Error ? error.message : 'Unknown error'
      return NextResponse.json({ error: message }, { status: 500 })
    }
  })
}
