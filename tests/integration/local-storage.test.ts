import fs from 'fs/promises'
import path from 'path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { closeLocalDb, getLocalDb } from '@/lib/local-db'
import { LocalStorage } from '@/lib/storage/local'
import type { CreateKnifeInput } from '@/lib/storage/types'
import { createKnife } from '@/tests/fixtures/knife'
import { createTempVault, type TempVault } from '@/tests/helpers/temp-vault'

let vault: TempVault | null = null

const baseInput: CreateKnifeInput = {
  name: '  Bugout  ',
  brand: ' Benchmade ',
  bladeStyle: 'Drop Point',
  handleMaterial: 'Grivory',
  imageUrls: [],
  specs: {
    weight: '1.85 oz',
    overallLength: '7.46 in',
    bladeLength: '3.24 in',
    country: 'USA',
  },
  customFields: { acquiredFrom: ' Knife  Show ' },
  description: 'Light folder',
  sourceUrl: '',
  pinned: false,
  sold: false,
}

afterEach(async () => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  await vault?.cleanup()
  vault = null
})

describe('LocalStorage', () => {
  it('detects edits made in the same millisecond as a cleanup preview', async () => {
    vault = await createTempVault()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-04T10:00:00.000Z'))
    const storage = new LocalStorage()
    const knife = await storage.createKnife(baseInput)
    const edited = await storage.updateKnife(knife.id, {
      handleMaterial: 'Titanium',
    })
    expect(edited.updatedAt > knife.updatedAt).toBe(true)
    await expect(
      storage.bulkUpdateKnives(
        [knife.id],
        { handleMaterial: 'G-10' },
        { [knife.id]: knife.updatedAt },
      ),
    ).rejects.toThrow('collection changed')
    const [bulkEdited] = await storage.bulkUpdateKnives([knife.id], {
      handleMaterial: 'Micarta',
    })
    expect(bulkEdited.updatedAt > edited.updatedAt).toBe(true)
    await expect(
      storage.bulkUpdateKnives(
        [knife.id],
        { handleMaterial: 'G-10' },
        { [knife.id]: edited.updatedAt },
      ),
    ).rejects.toThrow('collection changed')
    expect((await storage.getKnifeById(knife.id))?.handleMaterial).toBe(
      'Micarta',
    )
  })
  it('rolls back reviewed bulk edits when any record has changed, including audit events', async () => {
    vault = await createTempVault()
    const storage = new LocalStorage()
    const first = await storage.createKnife(baseInput)
    const second = await storage.createKnife({ ...baseInput, name: 'Second' })
    const logCount = (await storage.getAuditLog()).length
    await expect(
      storage.bulkUpdateKnives(
        [first.id, second.id],
        { handleMaterial: 'G-10' },
        { [first.id]: first.updatedAt, [second.id]: 'stale' },
      ),
    ).rejects.toThrow('collection changed')
    expect((await storage.getKnifeById(first.id))?.handleMaterial).toBe(
      'Grivory',
    )
    expect((await storage.getKnifeById(second.id))?.handleMaterial).toBe(
      'Grivory',
    )
    expect(await storage.getAuditLog()).toHaveLength(logCount)
    const [updated] = await storage.bulkUpdateKnives(
      [first.id],
      { specs: { bladeThickness: '.090 inches' } },
      { [first.id]: first.updatedAt },
    )
    expect(updated.specs).toMatchObject({
      bladeThickness: '.090 inches',
      weight: '1.85 oz',
    })
    expect(updated.updatedAt > first.updatedAt).toBe(true)
    await expect(
      storage.bulkUpdateKnives(
        [first.id],
        { handleMaterial: 'G-10' },
        { [first.id]: first.updatedAt },
      ),
    ).rejects.toThrow('collection changed')
  })
  it('creates normalized unique records and persists embedded images', async () => {
    vault = await createTempVault()
    const storage = new LocalStorage()
    const image = 'data:image/png;base64,aGVsbG8='

    const first = await storage.createKnife({
      ...baseInput,
      imageUrls: [image],
    })
    const second = await storage.createKnife(baseInput)

    expect(first).toMatchObject({
      id: 'bugout',
      name: 'Bugout',
      brand: 'Benchmade',
      customFields: { acquiredFrom: 'Knife Show' },
      images: ['bugout/image-01.png'],
    })
    expect(second.id).toBe('bugout-2')
    await expect(
      fs.readFile(path.join(vault.dataDir, 'images', first.images[0]), 'utf8'),
    ).resolves.toBe('hello')
  })

  it('rejects creation when an uploaded photo cannot be written', async () => {
    vault = await createTempVault()
    const storage = new LocalStorage()
    vi.spyOn(fs, 'writeFile').mockRejectedValueOnce(new Error('Disk full'))

    await expect(
      storage.createKnife({
        ...baseInput,
        imageUrls: ['data:image/png;base64,aGVsbG8='],
      }),
    ).rejects.toThrow('Disk full')

    expect(await storage.getAllKnives()).toEqual([])
    expect(await storage.getKnifeActivity()).toEqual([])
    expect(await storage.getAuditLog()).toEqual([])
  })

  it('preserves the saved record when an uploaded photo cannot be written', async () => {
    vault = await createTempVault()
    const storage = new LocalStorage()
    const knife = await storage.createKnife({
      ...baseInput,
      imageUrls: ['data:image/png;base64,aGVsbG8='],
    })
    const activity = await storage.getKnifeActivity()
    const audit = await storage.getAuditLog()
    vi.spyOn(fs, 'writeFile').mockRejectedValueOnce(new Error('Disk full'))

    await expect(
      storage.updateKnife(knife.id, {
        name: 'Changed name',
        images: [...knife.images, 'data:image/png;base64,bmV3IHBob3Rv'],
      }),
    ).rejects.toThrow('Disk full')

    expect(await storage.getKnifeById(knife.id)).toEqual(knife)
    expect(await storage.getKnifeActivity()).toEqual(activity)
    expect(await storage.getAuditLog()).toEqual(audit)
    await expect(
      fs.readFile(path.join(vault.dataDir, 'images', knife.images[0]), 'utf8'),
    ).resolves.toBe('hello')
    expect(
      await fs.readdir(path.join(vault.dataDir, 'images', knife.id)),
    ).toEqual(['image-01.png'])
  })

  it('merges partial updates and applies bulk changes atomically', async () => {
    vault = await createTempVault()
    const storage = new LocalStorage()
    const first = await storage.createKnife(baseInput)
    const second = await storage.createKnife({ ...baseInput, name: 'Bailout' })

    const updated = await storage.updateKnife(first.id, {
      specs: { price: ' $200 ' },
      customFields: { box: ' Yes ' },
    })
    expect(updated.specs).toMatchObject({ weight: '1.85 oz', price: '$200' })
    expect(updated.customFields).toEqual({
      acquiredFrom: 'Knife Show',
      box: 'Yes',
    })

    await expect(
      storage.bulkUpdateKnives([first.id, 'missing'], { brand: 'Changed' }),
    ).rejects.toThrow('could not be found')
    expect((await storage.getKnifeById(first.id))?.brand).toBe('Benchmade')

    const bulk = await storage.bulkUpdateKnives(
      [first.id, second.id, first.id],
      { specs: { country: ' Japan ' } },
    )
    expect(bulk).toHaveLength(2)
    expect(bulk.every((knife) => knife.specs.country === 'Japan')).toBe(true)
  })

  it('records durable creation and edit activity for individual and bulk changes', async () => {
    vault = await createTempVault()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-10T12:00:00.000Z'))
    const storage = new LocalStorage()
    const first = await storage.createKnife(baseInput)
    const second = await storage.createKnife({ ...baseInput, name: 'Bailout' })

    vi.setSystemTime(new Date('2026-08-11T12:00:00.000Z'))
    await storage.updateKnife(first.id, { brand: 'Updated' })
    const secondEdit = await storage.updateKnife(first.id, {
      description: 'Updated again',
    })

    vi.setSystemTime(new Date('2026-08-12T12:00:00.000Z'))
    await storage.bulkUpdateKnives([first.id, second.id], { pinned: true })

    expect(await storage.getKnifeActivity()).toEqual([
      expect.objectContaining({
        knifeId: first.id,
        type: 'created',
        occurredAt: '2026-08-10T12:00:00.000Z',
      }),
      expect.objectContaining({
        knifeId: second.id,
        type: 'created',
        occurredAt: '2026-08-10T12:00:00.000Z',
      }),
      expect.objectContaining({
        knifeId: first.id,
        type: 'updated',
        occurredAt: '2026-08-11T12:00:00.000Z',
      }),
      expect.objectContaining({
        knifeId: first.id,
        type: 'updated',
        occurredAt: secondEdit.updatedAt,
      }),
      expect.objectContaining({
        knifeId: first.id,
        type: 'updated',
        occurredAt: '2026-08-12T12:00:00.000Z',
      }),
      expect.objectContaining({
        knifeId: second.id,
        type: 'updated',
        occurredAt: '2026-08-12T12:00:00.000Z',
      }),
    ])
  })

  it('returns the newest compare item first even when timestamps collide', async () => {
    vault = await createTempVault()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'))
    const storage = new LocalStorage()

    await storage.migrateKnife(createKnife({ id: 'first' }), [])
    await storage.migrateKnife(createKnife({ id: 'second' }), [])
    await storage.addToCompare('first')
    await storage.addToCompare('second')

    expect(await storage.getCompareList()).toEqual(['second', 'first'])
  })

  it('deletes compare state and the managed image directory with a knife', async () => {
    vault = await createTempVault()
    const storage = new LocalStorage()
    const knife = await storage.createKnife({
      ...baseInput,
      imageUrls: ['data:image/png;base64,aGVsbG8='],
    })
    await storage.addToCompare(knife.id)

    await storage.deleteKnife(knife.id)

    expect(await storage.getKnifeById(knife.id)).toBeUndefined()
    expect(await storage.getCompareList()).toEqual([])
    expect(await storage.getKnifeActivity()).toEqual([])
    await expect(
      fs.access(path.join(vault.dataDir, 'images', knife.id)),
    ).rejects.toThrow()
  })

  it('rejects traversal into a sibling whose name shares the images prefix', async () => {
    vault = await createTempVault()
    const storage = new LocalStorage()
    const sibling = path.join(vault.dataDir, 'images-private')
    await fs.mkdir(sibling, { recursive: true })
    await fs.writeFile(path.join(sibling, 'secret.png'), 'secret')

    await expect(
      storage.getImage('../images-private/secret.png'),
    ).rejects.toThrow('Invalid image path')
  })

  it('rejects missing image streams before returning a response stream', async () => {
    vault = await createTempVault()
    const storage = new LocalStorage()

    await expect(storage.getImageStream('missing/image.png')).rejects.toThrow()
  })

  it('records a durable audit log for create, update, delete, and bulk operations', async () => {
    vault = await createTempVault()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-10T12:00:00.000Z'))
    const storage = new LocalStorage()
    const knife = await storage.createKnife({
      ...baseInput,
      imageUrls: ['data:image/png;base64,aGVsbG8='],
    })

    vi.setSystemTime(new Date('2026-08-11T12:00:00.000Z'))
    await storage.updateKnife(knife.id, {
      brand: 'Updated Brand',
      specs: { country: 'Japan' },
    })

    vi.setSystemTime(new Date('2026-08-12T12:00:00.000Z'))
    await storage.bulkUpdateKnives([knife.id], { pinned: true })

    const beforeDelete = await storage.getAuditLog()
    expect(beforeDelete).toHaveLength(3)
    expect(beforeDelete[0]).toMatchObject({
      type: 'updated',
      knifeId: knife.id,
      actor: 'You',
      source: 'Bulk edit',
    })
    expect(beforeDelete[1]).toMatchObject({
      type: 'updated',
      knifeId: knife.id,
      actor: 'You',
      source: 'Manual entry',
    })
    expect(beforeDelete[2]).toMatchObject({
      type: 'created',
      knifeId: knife.id,
      actor: 'You',
      source: 'Manual entry',
    })

    const updateEvent = beforeDelete.find(
      (event) => event.source === 'Manual entry' && event.type === 'updated',
    )
    expect(updateEvent?.changes).toEqual(
      expect.arrayContaining([
        { field: 'Brand / Maker', before: 'Benchmade', after: 'Updated Brand' },
        { field: 'Country', before: 'USA', after: 'Japan' },
      ]),
    )

    await storage.deleteKnife(knife.id)
    const afterDelete = await storage.getAuditLog()
    expect(afterDelete).toHaveLength(4)
    expect(afterDelete[0]).toMatchObject({
      type: 'deleted',
      knifeId: knife.id,
      actor: 'You',
      source: 'Collection detail',
    })
  })

  it('lists deleted knives as removals, but not dropped plans, notes or care', async () => {
    vault = await createTempVault()
    const storage = new LocalStorage()
    const owned = await storage.createKnife({
      ...baseInput,
      brand: 'REMETTE',
      name: 'Steed · V2',
    })
    const note = await storage.addKnifeNote(owned.id, { body: 'Note' })
    await storage.deleteKnifeNote(note.id)
    // Planned, then bought: in the collection when it was deleted.
    await storage.updateKnife(owned.id, { wishlistOnly: true })
    await storage.markKnifeBought(owned.id)
    expect(await storage.getKnifeRemovals()).toEqual([])
    await storage.deleteKnife(owned.id)

    // Saved as a plan from the start, and one that became a plan later.
    const plan = await storage.createKnife({
      ...baseInput,
      name: 'Plan',
      wishlistOnly: true,
    })
    await storage.deleteKnife(plan.id)
    const later = await storage.createKnife({ ...baseInput, name: 'Later' })
    await storage.updateKnife(later.id, { wishlistOnly: true })
    await storage.deleteKnife(later.id)

    const removals = await storage.getKnifeRemovals()
    expect(removals).toEqual([
      {
        id: expect.any(Number),
        knifeId: owned.id,
        brand: 'REMETTE',
        name: 'Steed · V2',
        occurredAt: expect.any(String),
        activity: [
          {
            type: 'created',
            occurredAt: expect.any(String),
            dateOnly: true,
          },
          { type: 'updated', occurredAt: expect.any(String) },
          { type: 'updated', occurredAt: expect.any(String) },
        ],
      },
    ])

    // Deletions made before History noted that the knife was only a plan.
    getLocalDb()
      .prepare(
        `UPDATE audit_log SET changes = '[]'
         WHERE event_type = 'deleted' AND knife_id = ?`,
      )
      .run(later.id)
    expect(await storage.getKnifeRemovals()).toEqual(removals)

    // One damaged History row must not take the rest of Activity down.
    getLocalDb()
      .prepare(
        `UPDATE audit_log SET changes = '{"Wishlist only"'
         WHERE event_type = 'deleted' AND knife_id = ?`,
      )
      .run(owned.id)
    expect(await storage.getKnifeRemovals()).toEqual(removals)

    // The id is free again; its new owner is judged on its own.
    const again = await storage.createKnife({ ...baseInput, name: 'Later' })
    expect(again.id).toBe(later.id)
    await storage.deleteKnife(again.id)
    expect((await storage.getKnifeRemovals()).map(({ name }) => name)).toEqual([
      'Steed · V2',
      'Later',
    ])
  })

  it('keeps a short description of a deleted knife in History', async () => {
    vault = await createTempVault()
    const storage = new LocalStorage()
    const knife = await storage.createKnife({
      ...baseInput,
      imageUrls: ['data:image/png;base64,aGVsbG8='],
      specs: {
        ...baseInput.specs,
        modelNumber: '535',
        price: '$180',
        pricePaid: '$150',
      },
      customFields: { 'Serial number': 'SN-42' },
      sourceUrl: 'https://example.com/bugout',
    })
    await storage.setCarryDay({
      knifeId: knife.id,
      day: '2026-12-01',
      carried: true,
    })
    await storage.setCarryDay({
      knifeId: knife.id,
      day: '2026-12-03',
      carried: true,
    })
    await storage.deleteKnife(knife.id)

    const [deletion] = await storage.getAuditLog()
    expect(
      Object.fromEntries(
        deletion.changes.map(({ field, before }) => [field, before]),
      ),
    ).toEqual({
      Record: 'Benchmade · Bugout',
      Added: knife.addedAt.slice(0, 10),
      'Days carried': '2',
      'Last carried': '2026-12-03',
      'Blade Style': 'Drop Point',
      'Handle Material': 'Grivory',
      'Source URL': 'https://example.com/bugout',
      Weight: '1.85 oz',
      'Overall Length': '7.46 in',
      'Blade Length': '3.24 in',
      'Model Number': '535',
      Country: 'USA',
      'Serial number': 'SN-42',
    })
  })

  it('preserves custom fields when importing a snapshot', async () => {
    vault = await createTempVault()
    const storage = new LocalStorage()
    const knife = createKnife({
      id: 'snapshot',
      customFields: { acquiredFrom: 'Collector Show' },
    })

    await storage.replaceAllWithSnapshot([knife], [])

    expect((await storage.getKnifeById('snapshot'))?.customFields).toEqual({
      acquiredFrom: 'Collector Show',
    })
  })

  it('fills gaps when generating unique ids', async () => {
    vault = await createTempVault()
    const storage = new LocalStorage()

    const first = await storage.createKnife(baseInput)
    expect(first.id).toBe('bugout')

    const second = await storage.createKnife(baseInput)
    expect(second.id).toBe('bugout-2')

    const third = await storage.createKnife(baseInput)
    expect(third.id).toBe('bugout-3')

    await storage.deleteKnife(second.id)

    const fourth = await storage.createKnife(baseInput)
    expect(fourth.id).toBe('bugout-2')

    const ids = [first.id, third.id, fourth.id].sort()
    expect(ids).toEqual(['bugout', 'bugout-2', 'bugout-3'])
  })

  it('handles many duplicate names efficiently', async () => {
    vault = await createTempVault()
    const storage = new LocalStorage()

    const createdIds: string[] = []
    for (let i = 0; i < 100; i += 1) {
      const knife = await storage.createKnife(baseInput)
      createdIds.push(knife.id)
    }

    const uniqueIds = new Set(createdIds)
    expect(uniqueIds.size).toBe(createdIds.length)
    expect(createdIds[0]).toBe('bugout')
    expect(createdIds[1]).toBe('bugout-2')
    expect(createdIds[createdIds.length - 1]).toBe('bugout-100')
  })

  it('persists sold through a single edit and both bulk paths', async () => {
    vault = await createTempVault()
    const storage = new LocalStorage()
    const first = await storage.createKnife(baseInput)
    const second = await storage.createKnife({ ...baseInput, name: 'Bailout' })
    const third = await storage.createKnife({
      ...baseInput,
      name: 'Mini Bugout',
    })

    expect([first.sold, second.sold, third.sold]).toEqual([false, false, false])

    const edited = await storage.updateKnife(first.id, { sold: true })
    expect(edited.sold).toBe(true)

    const [byIds] = await storage.bulkUpdateKnives([second.id], { sold: true })
    expect(byIds.sold).toBe(true)

    const [byItems] = await storage.bulkUpdateKnifeItems(
      [
        {
          id: third.id,
          updates: { sold: true },
          expectedUpdatedAt: third.updatedAt,
          changes: [{ field: 'sold', previousValue: false, value: true }],
        },
      ],
      { operationId: 'op-sold-status', source: 'mcp', transport: 'stdio' },
    )
    expect(byItems.sold).toBe(true)

    expect(getLocalDb().prepare('SELECT id, sold FROM knives').all()).toEqual(
      expect.arrayContaining([
        { id: first.id, sold: 1 },
        { id: second.id, sold: 1 },
        { id: third.id, sold: 1 },
      ]),
    )
    closeLocalDb()

    const stored = await storage.getAllKnives()
    expect(stored.map(({ name, sold }) => [name, sold])).toEqual(
      expect.arrayContaining([
        ['Bugout', true],
        ['Bailout', true],
        ['Mini Bugout', true],
      ]),
    )

    const unsold = await storage.bulkUpdateKnives(
      [first.id, second.id, third.id],
      { sold: false },
    )
    expect(unsold.map(({ sold }) => sold)).toEqual([false, false, false])
    closeLocalDb()
    expect(getLocalDb().prepare('SELECT sold FROM knives').all()).toEqual([
      { sold: 0 },
      { sold: 0 },
      { sold: 0 },
    ])
    expect((await storage.getAllKnives()).every((knife) => !knife.sold)).toBe(
      true,
    )
  })

  it('preserves sold on unrelated edits and restores snapshots from before sold existed', async () => {
    vault = await createTempVault()
    const storage = new LocalStorage()
    const knife = await storage.createKnife({ ...baseInput, sold: true })
    expect(
      getLocalDb()
        .prepare('SELECT sold FROM knives WHERE id = ?')
        .get(knife.id),
    ).toEqual({ sold: 1 })

    await storage.updateKnife(knife.id, { pinned: true })
    await storage.bulkUpdateKnives([knife.id], { description: 'Updated' })
    expect(await storage.getKnifeById(knife.id)).toMatchObject({
      sold: true,
      pinned: true,
      description: 'Updated',
    })

    const legacy = createKnife({ id: 'legacy' })
    Reflect.deleteProperty(legacy, 'sold')
    await storage.replaceAllWithSnapshot([knife, legacy], [])
    closeLocalDb()

    expect(await storage.getKnifeById(knife.id)).toMatchObject({ sold: true })
    expect(await storage.getKnifeById(legacy.id)).toMatchObject({ sold: false })
    expect(getLocalDb().prepare('SELECT id, sold FROM knives').all()).toEqual(
      expect.arrayContaining([
        { id: knife.id, sold: 1 },
        { id: legacy.id, sold: 0 },
      ]),
    )
  })
})
