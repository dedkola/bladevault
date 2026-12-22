import { withVaultMutationRequest } from '@/lib/vault-mutation-request'
import { withUnproxiedVaultRequest } from '@/lib/vault-request-guard'
import { NextResponse } from 'next/server'
import { getStorage } from '@/lib/storage'
import { reportServerError } from '@/lib/server-error-log'

/**
 * Marks a wishlist-only knife as bought: it joins the collection on the
 * purchase date, optionally with the price paid, and leaves the Wishlist.
 * Its regular price stays as it is.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withUnproxiedVaultRequest(request, () =>
    withVaultMutationRequest(request, async () => {
      try {
        const { id } = await params
        const body = (await request.json().catch(() => ({}))) as Record<
          string,
          unknown
        >
        const storage = getStorage()
        if (!(await storage.getKnifeById(id))) {
          return NextResponse.json(
            { error: 'Knife not found' },
            { status: 404 },
          )
        }
        const purchasedAt =
          typeof body.purchasedAt === 'string' ? body.purchasedAt : undefined
        if (purchasedAt && Number.isNaN(new Date(purchasedAt).getTime())) {
          return NextResponse.json(
            { error: 'Purchase date is not a valid date' },
            { status: 400 },
          )
        }
        const price =
          typeof body.price === 'string' ? body.price.slice(0, 200) : undefined
        const knife = await storage.markKnifeBought(id, { purchasedAt, price })
        return NextResponse.json({ knife })
      } catch (error) {
        reportServerError(error, '/api/knives/[id]/bought')
        const message = error instanceof Error ? error.message : 'Unknown error'
        return NextResponse.json({ error: message }, { status: 500 })
      }
    }),
  )
}
