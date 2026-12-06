import { DEFAULT_CLOUD_AUTH_URL, normalizeCloudUrl } from '@/lib/cloud-backup'

// The BladeVault sign-in service holds each cloud's app registration. It only
// finishes sign-in and refreshes access; backup data always travels directly
// between this server and the cloud.
export function getCloudAuthUrl(): string {
  return normalizeCloudUrl(
    process.env.NEXT_PUBLIC_BLADEVAULT_AUTH_URL?.trim() ||
      DEFAULT_CLOUD_AUTH_URL,
  )
}

export async function postToCloudAuthService(
  pathname: string,
  body: Record<string, string>,
): Promise<{ status: number; data: Record<string, unknown> }> {
  let response: Response
  try {
    response = await fetch(new URL(pathname, getCloudAuthUrl()), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(60_000),
    })
  } catch {
    throw new Error('Could not reach the BladeVault sign-in service.')
  }
  let data: Record<string, unknown> = {}
  try {
    data = (await response.json()) as Record<string, unknown>
  } catch {
    // The status code alone decides the outcome when no JSON body is returned.
  }
  return { status: response.status, data }
}
