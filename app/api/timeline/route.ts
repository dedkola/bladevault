import { requireAppUnlock } from '@/lib/app-lock'
import { NextResponse } from 'next/server'
import { getStorage } from '@/lib/storage'
import { dockerJsonResponse } from '@/lib/server-json-response'
import { reportServerError } from '@/lib/server-error-log'

export async function GET(request: Request) {
  const locked = requireAppUnlock(request)
  if (locked) return locked

  try {
    const storage = getStorage()
    const [maintenanceEvents, notes] = await Promise.all([
      storage.getAllMaintenanceEvents(),
      storage.getAllKnifeNotes(),
    ])
    return await dockerJsonResponse(request, { maintenanceEvents, notes })
  } catch (error) {
    reportServerError(error, '/api/timeline')
    const message = error instanceof Error ? error.message : 'Unknown error'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
