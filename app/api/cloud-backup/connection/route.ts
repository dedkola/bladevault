import { requireAppUnlock } from '@/lib/app-lock'
import { getConnectedCloudProviders } from '@/lib/cloud-backup-providers'
import { reportServerError } from '@/lib/server-error-log'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Reads only which clouds this device holds a sign-in for, without contacting
// any provider, so the app can check it on every load.
export async function GET(request: Request) {
  const locked = requireAppUnlock(request)
  if (locked) return locked
  try {
    const providers = (await getConnectedCloudProviders()).map(({ id }) => id)
    return Response.json(
      {
        connected: providers.length > 0,
        providers,
        // The first cloud backups go to; kept for older pages.
        provider: providers[0] ?? null,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (error) {
    reportServerError(error, '/api/cloud-backup/connection')
    return Response.json(
      { error: 'Could not read the cloud backup connection.' },
      { status: 500 },
    )
  }
}
