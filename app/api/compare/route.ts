import { withVaultMutationRequest } from '@/lib/vault-mutation-request'
import { requireAppUnlock } from '@/lib/app-lock'
import { NextResponse } from 'next/server'
import { getStorage } from '@/lib/storage'
import {
  ensureLegacyComparison,
  mutateComparison,
} from '@/lib/comparison-storage'
import { reportServerError } from '@/lib/server-error-log'

export async function GET(request: Request) {
  const locked = requireAppUnlock(request)
  if (locked) return locked

  try {
    const storage = getStorage()
    const compareIds = await storage.getCompareList()
    return NextResponse.json({ compareIds })
  } catch (error) {
    reportServerError(error, '/api/compare')
    const message = error instanceof Error ? error.message : 'Unknown error'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

export async function POST(request: Request) {
  return withVaultMutationRequest(request, async () => {
    const locked = requireAppUnlock(request)
    if (locked) return locked

    try {
      const body = await request.json()
      const requestedIds = Array.isArray(body.ids) ? body.ids : [body.id]

      if (
        requestedIds.length === 0 ||
        requestedIds.some(
          (id: unknown) => typeof id !== 'string' || id.trim().length === 0,
        )
      ) {
        return NextResponse.json(
          { error: 'Knife id is required' },
          { status: 400 },
        )
      }

      const ids = Array.from(new Set(requestedIds as string[]))
      const storage = getStorage()
      const knives = await Promise.all(
        ids.map((id) => storage.getKnifeById(id)),
      )
      if (knives.some((knife) => !knife)) {
        return NextResponse.json({ error: 'Knife not found' }, { status: 404 })
      }

      mutateComparison({ action: 'add', id: ensureLegacyComparison(), ids })
      const compareIds = await storage.getCompareList()
      return NextResponse.json({ compareIds })
    } catch (error) {
      reportServerError(error, '/api/compare')
      const message = error instanceof Error ? error.message : 'Unknown error'
      return NextResponse.json({ error: message }, { status: 500 })
    }
  })
}

export async function DELETE(request: Request) {
  return withVaultMutationRequest(request, async () => {
    const locked = requireAppUnlock(request)
    if (locked) return locked

    try {
      let id: string | null = null
      try {
        const body = await request.json()
        id = typeof body?.id === 'string' ? body.id : null
      } catch {
        id = null
      }

      const storage = getStorage()
      if (id) {
        await storage.removeFromCompare(id)
      } else {
        await storage.clearCompareList()
      }
      const compareIds = await storage.getCompareList()
      return NextResponse.json({ compareIds })
    } catch (error) {
      reportServerError(error, '/api/compare')
      const message = error instanceof Error ? error.message : 'Unknown error'
      return NextResponse.json({ error: message }, { status: 500 })
    }
  })
}
