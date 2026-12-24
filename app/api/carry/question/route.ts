import { NextResponse } from 'next/server'
import { requireAppUnlock } from '@/lib/app-lock'
import { isCarryDay, isFutureCarryDay } from '@/lib/carry'
import { reportServerError } from '@/lib/server-error-log'
import { getSettings } from '@/lib/settings'
import { syncCarryQuestion } from '@/lib/system-message-store'
import { withVaultMutationRequest } from '@/lib/vault-mutation-request'

/**
 * Brings the Inbox's daily carry question up to date for the collector's
 * local day, which only the browser knows, and returns the system messages.
 */
export async function POST(request: Request) {
  return withVaultMutationRequest(request, async () => {
    const locked = requireAppUnlock(request)
    if (locked) return locked

    const body = (await request.json().catch(() => null)) as {
      day?: unknown
    } | null
    const day = body?.day
    if (!isCarryDay(day) || isFutureCarryDay(day))
      return NextResponse.json(
        { error: 'day must be today, like 2026-01-31' },
        { status: 400 },
      )
    try {
      const messages = await syncCarryQuestion(day, getSettings().carryQuestion)
      return NextResponse.json({ messages })
    } catch (error) {
      reportServerError(error, '/api/carry/question')
      const message = error instanceof Error ? error.message : 'Unknown error'
      return NextResponse.json({ error: message }, { status: 500 })
    }
  })
}
