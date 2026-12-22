import { NextResponse } from 'next/server'
import { requireAppUnlock } from '@/lib/app-lock'
import { reportServerError } from '@/lib/server-error-log'
import { vaultAccessErrorResponse } from '@/lib/vault-access'
import { withVaultMutationRequest } from '@/lib/vault-mutation-request'
import { getWishlistNews, recordWishlistVisit } from '@/lib/wishlist-news'

const NO_STORE = { 'Cache-Control': 'no-store' }

function failed(error: unknown) {
  reportServerError(error, '/api/wishlist/news')
  return NextResponse.json(
    { error: 'Could not load what’s new on the wishlist.' },
    { status: 500 },
  )
}

/** Price and stock changes since the last visit. Does not count as a visit. */
export function GET(request: Request) {
  const locked = requireAppUnlock(request)
  if (locked) return locked
  try {
    return NextResponse.json(getWishlistNews(), { headers: NO_STORE })
  } catch (error) {
    return vaultAccessErrorResponse(error) ?? failed(error)
  }
}

/** Records a visit to the Wishlist page, then returns the same news. */
export async function POST(request: Request) {
  return withVaultMutationRequest(request, async () => {
    const locked = requireAppUnlock(request)
    if (locked) return locked
    try {
      recordWishlistVisit()
      return NextResponse.json(getWishlistNews(), { headers: NO_STORE })
    } catch (error) {
      if (vaultAccessErrorResponse(error)) throw error
      return failed(error)
    }
  })
}
