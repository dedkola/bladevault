import { withVaultMutationRequest } from '@/lib/vault-mutation-request'
import { withUnproxiedVaultRequest } from '@/lib/vault-request-guard'
import { NextResponse } from 'next/server'
import { toKnifeListItem } from '@/lib/data'
import { assertPricePaidOwnership, KnifeOwnershipError } from '@/lib/ownership'
import { getStorage } from '@/lib/storage'
import { dockerJsonResponse } from '@/lib/server-json-response'
import { reportServerError } from '@/lib/server-error-log'

export async function GET(request: Request) {
  return withUnproxiedVaultRequest(request, async () => {
    try {
      const storage = getStorage()
      const knives = (await storage.getAllKnives()).map(toKnifeListItem)
      return await dockerJsonResponse(request, { knives })
    } catch (error) {
      reportServerError(error, '/api/knives')
      const message = error instanceof Error ? error.message : 'Unknown error'
      return NextResponse.json({ error: message }, { status: 500 })
    }
  })
}

export async function POST(request: Request) {
  return withUnproxiedVaultRequest(request, () =>
    withVaultMutationRequest(request, async () => {
      try {
        const body = await request.json()

        if (typeof body.name !== 'string' || !body.name.trim()) {
          return NextResponse.json(
            { error: 'Name is required' },
            { status: 400 },
          )
        }

        const customFields: Record<string, string> = {}
        if (body.customFields && typeof body.customFields === 'object') {
          for (const [key, value] of Object.entries(body.customFields)) {
            if (typeof value === 'string') {
              customFields[key] = value
            }
          }
        }

        const imageUrls: string[] = Array.isArray(body.imageUrls)
          ? body.imageUrls
          : []
        if (typeof body.specs?.pricePaid === 'string')
          assertPricePaidOwnership({
            wishlistOnly: body.wishlistOnly === true,
            pricePaid: body.specs.pricePaid,
          })
        const storage = getStorage()
        const knife = await storage.createKnife({
          name: body.name,
          brand: body.brand ?? '',
          bladeStyle: body.bladeStyle ?? '',
          handleMaterial: body.handleMaterial ?? '',
          description: body.description ?? '',
          specs: {
            weight: body.specs?.weight ?? '',
            overallLength: body.specs?.overallLength ?? '',
            bladeLength: body.specs?.bladeLength ?? '',
            bladeThickness: body.specs?.bladeThickness ?? '',
            bladeCoating: body.specs?.bladeCoating ?? '',
            bladeMaterial: body.specs?.bladeMaterial ?? '',
            lockingMechanism: body.specs?.lockingMechanism ?? '',
            designer: body.specs?.designer ?? '',
            modelNumber: body.specs?.modelNumber ?? '',
            handleLength: body.specs?.handleLength ?? '',
            hardness: body.specs?.hardness ?? '',
            price: body.specs?.price ?? '',
            ...(typeof body.specs?.pricePaid === 'string' && {
              pricePaid: body.specs.pricePaid,
            }),
            country: body.specs?.country ?? '',
          },
          customFields,
          imageUrls,
          sourceUrl: typeof body.sourceUrl === 'string' ? body.sourceUrl : '',
          pinned: typeof body.pinned === 'boolean' ? body.pinned : false,
          sold: typeof body.sold === 'boolean' ? body.sold : false,
          wishlistOnly: body.wishlistOnly === true,
        })

        // Product photos that fail to download are skipped, not fatal.
        const skippedImages = Math.max(
          0,
          imageUrls.length - knife.images.length,
        )
        return NextResponse.json({ knife, skippedImages })
      } catch (error) {
        if (error instanceof KnifeOwnershipError)
          return NextResponse.json({ error: error.message }, { status: 400 })
        reportServerError(error, '/api/knives')
        const message = error instanceof Error ? error.message : 'Unknown error'
        return NextResponse.json({ error: message }, { status: 500 })
      }
    }),
  )
}
