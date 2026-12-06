import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { getVaultControlDir } from '@/lib/vault-access'

export type CloudCredentials = { refreshToken: string; connectedAt: string }

function credentialsPath(dataDir: string, fileName: string): string {
  return path.join(getVaultControlDir(dataDir), fileName)
}

// Credentials live in the private control folder: it is excluded from backup
// archives and survives a restore, so a backup never carries cloud access.
export async function readCloudCredentials(
  dataDir: string,
  fileName: string,
): Promise<CloudCredentials | null> {
  try {
    const parsed = JSON.parse(
      await fs.readFile(credentialsPath(dataDir, fileName), 'utf8'),
    ) as Partial<CloudCredentials>
    if (typeof parsed.refreshToken !== 'string' || !parsed.refreshToken)
      return null
    return {
      refreshToken: parsed.refreshToken,
      connectedAt:
        typeof parsed.connectedAt === 'string' ? parsed.connectedAt : '',
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    if (error instanceof SyntaxError) return null
    throw error
  }
}

export async function writeCloudCredentials(
  dataDir: string,
  fileName: string,
  value: CloudCredentials,
) {
  const filePath = credentialsPath(dataDir, fileName)
  await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 })
  const temporaryPath = `${filePath}.${randomUUID()}.tmp`
  try {
    await fs.writeFile(temporaryPath, JSON.stringify(value), { mode: 0o600 })
    await fs.rename(temporaryPath, filePath)
  } finally {
    await fs.rm(temporaryPath, { force: true })
  }
}

export async function removeCloudCredentials(
  dataDir: string,
  fileName: string,
) {
  await fs.rm(credentialsPath(dataDir, fileName), { force: true })
}
