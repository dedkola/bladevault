import { NextResponse } from 'next/server'
import { requireAppUnlock } from '@/lib/app-lock'
import { parseCarryChange } from '@/lib/carry'
import { dockerJsonResponse } from '@/lib/server-json-response'
import { reportServerError } from '@/lib/server-error-log'
import { getStorage } from '@/lib/storage'
import { withVaultMutationRequest } from '@/lib/vault-mutation-request'

/** Every logged carry: which knife on which day, oldest first. */
export async function GET(request: Request) {
  const locked = requireAppUnlock(request)
  if (locked) return locked

  try {
    const entries = await getStorage().getCarryDays()
    return await dockerJsonResponse(request, { entries })
  } catch (error) {
    reportServerError(error, '/api/carry')
    const message = error instanceof Error ? error.message : 'Unknown error'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

/** Logs or removes one knife on one day. */
export async function POST(request: Request) {
  return withVaultMutationRequest(request, async () => {
    const locked = requireAppUnlock(request)
    if (locked) return locked

    try {
      const change = parseCarryChange(await request.json())
      await getStorage().setCarryDay(change)
      return NextResponse.json(change)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      const status = message.includes('not found') ? 404 : 400
      return NextResponse.json({ error: message }, { status })
    }
  })
}
