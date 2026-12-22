import { describe, expect, it } from 'vitest'
import {
  getKnifeFieldDefinitions,
  validateKnifeChanges,
} from '@/lib/knife-fields'
import { createKnife } from '@/tests/fixtures/knife'

describe('MCP knife fields', () => {
  it('maps product vocabulary onto the existing BladeVault model', () => {
    const result = validateKnifeChanges({
      knife: createKnife(),
      customFields: [{ id: 'condition', name: 'Condition', type: 'text' }],
      changes: [
        { field: 'model', value: 'Bugout Mini' },
        { field: 'steel', value: ' CPM-M4 ' },
        { field: 'customFields.condition', value: ' Used ' },
      ],
    })

    expect(result.changes.map(({ field }) => field)).toEqual([
      'name',
      'specs.bladeMaterial',
      'customFields.condition',
    ])
    expect(result.updates).toMatchObject({
      name: 'Bugout Mini',
      specs: { bladeMaterial: 'CPM-M4' },
      customFields: { condition: 'Used' },
    })
  })

  it('writes the price paid apart from the regular price, for owned knives', () => {
    const changes = [{ field: 'price_paid', value: ' $149 ' }]
    expect(
      validateKnifeChanges({ knife: createKnife(), customFields: [], changes })
        .updates,
    ).toEqual({ specs: { pricePaid: '$149' } })
    const planned = createKnife({ wishlistOnly: true })
    expect(() =>
      validateKnifeChanges({ knife: planned, customFields: [], changes }),
    ).toThrow('Price paid is only for knives you own')
    expect(
      validateKnifeChanges({
        knife: planned,
        customFields: [],
        changes: [{ field: 'wishlistOnly', value: false }, ...changes],
      }).updates,
    ).toMatchObject({ wishlistOnly: false, specs: { pricePaid: '$149' } })
  })

  it('keeps identity, timestamps, and undeclared custom fields closed', () => {
    const knife = createKnife()
    expect(() =>
      validateKnifeChanges({
        knife,
        customFields: [],
        changes: [{ field: 'id', value: 'replacement' }],
      }),
    ).toThrow('read-only')
    expect(() =>
      validateKnifeChanges({
        knife,
        customFields: [],
        changes: [{ field: 'customFields.secret', value: 'value' }],
      }),
    ).toThrow('Unsupported field')
    expect(
      getKnifeFieldDefinitions([]).some(({ path }) => path === 'images'),
    ).toBe(false)
  })

  it('exposes sold as a writable boolean field for MCP changes', () => {
    const result = validateKnifeChanges({
      knife: createKnife(),
      customFields: [],
      changes: [{ field: 'sold', value: true }],
    })

    expect(result.changes).toEqual([
      { field: 'sold', previousValue: false, value: true },
    ])
    expect(result.updates).toEqual({ sold: true })
    expect(
      getKnifeFieldDefinitions([]).some(
        ({ path, type }) => path === 'sold' && type === 'boolean',
      ),
    ).toBe(true)

    expect(() =>
      validateKnifeChanges({
        knife: createKnife(),
        customFields: [],
        changes: [{ field: 'sold', value: 'yes' }],
      }),
    ).toThrow('Sold must be true or false')
  })
})
