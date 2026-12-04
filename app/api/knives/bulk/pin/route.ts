import { withVaultMutationRequest } from '@/lib/vault-mutation-request'
import { requireAppUnlock } from '@/lib/app-lock'
import { NextResponse } from 'next/server'
import { getStorage } from '@/lib/storage'
import { reportServerError } from '@/lib/server-error-log'

export async function POST(request: Request) {
  return withVaultMutationRequest(request, async () => {
    const locked = requireAppUnlock(request)
    if (locked) return locked

    try {
      const body = (await request.json()) as Record<string, unknown>
      const ids = Array.isArray(body.ids)
        ? Array.from(
            new Set(
              body.ids.filter(
                (id): id is string => typeof id === 'string' && id.length > 0,
              ),
            ),
          )
        : []
      const pinned = body.pinned

      if (ids.length === 0) {
        return NextResponse.json(
          { error: 'ids must be a non-empty array' },
          { status: 400 },
        )
      }
      if (typeof pinned !== 'boolean') {
        return NextResponse.json(
          { error: 'pinned must be a boolean' },
          { status: 400 },
        )
      }

      const storage = getStorage()
      const knives = await storage.bulkUpdateKnives(ids, { pinned })
      return NextResponse.json({ knives })
    } catch (error) {
      reportServerError(error, '/api/knives/bulk/pin')
      const message = error instanceof Error ? error.message : 'Unknown error'
      return NextResponse.json({ error: message }, { status: 500 })
    }
  })
}
