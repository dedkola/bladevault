import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as activityRoute from '@/app/api/activity/route'
import * as carryRoute from '@/app/api/carry/route'
import * as localBackupRoute from '@/app/api/local-backup/archive/route'
import type { CarryEntry } from '@/lib/carry'
import {
  closeLocalDb,
  getLocalDb,
  LOCAL_DB_SCHEMA_VERSION,
} from '@/lib/local-db'
import { LocalStorage } from '@/lib/storage/local'
import { VAULT_GENERATION_HEADER } from '@/lib/vault-access-shared'
import { createKnife } from '@/tests/fixtures/knife'
import { createTempVault, type TempVault } from '@/tests/helpers/temp-vault'

let vault: TempVault

beforeEach(async () => {
  vault = await createTempVault('bladevault-carry-')
})
afterEach(async () => {
  await vault.cleanup()
})

function addKnife(name: string, extra = {}) {
  const { images: _images, ...knife } = createKnife({ name })
  return new LocalStorage().createKnife({ ...knife, imageUrls: [], ...extra })
}

function post(body: unknown, headers: Record<string, string> = {}) {
  return carryRoute.POST(
    new Request('http://localhost/api/carry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }),
  )
}

async function entries(): Promise<CarryEntry[]> {
  const response = await carryRoute.GET(
    new Request('http://localhost/api/carry'),
  )
  expect(response.status).toBe(200)
  return (await response.json()).entries
}

describe('carry log', () => {
  it('logs several knives a day, each once, and removes a day', async () => {
    const first = await addKnife('First')
    const second = await addKnife('Second')
    const day = '2026-12-01'
    const log = { knifeId: first.id, day, carried: true }

    expect((await post(log)).status).toBe(200)
    expect((await post(log)).status).toBe(200)
    await post({ ...log, knifeId: second.id })
    await post({ ...log, day: '2026-11-30' })
    expect(await entries()).toEqual([
      { knifeId: first.id, day: '2026-11-30' },
      { knifeId: first.id, day },
      { knifeId: second.id, day },
    ])

    await post({ ...log, carried: false })
    expect((await post({ ...log, carried: false })).status).toBe(200)
    expect(await entries()).toEqual([
      { knifeId: first.id, day: '2026-11-30' },
      { knifeId: second.id, day },
    ])
  })

  it('leaves the knife, History and activity alone', async () => {
    const knife = await addKnife('Quiet')
    const storage = new LocalStorage()
    const logged = (await storage.getAuditLog()).length
    const activity = async () =>
      (
        await (
          await activityRoute.GET(new Request('http://localhost/api/activity'))
        ).json()
      ).activity.length
    const before = await activity()
    await post({ knifeId: knife.id, day: '2026-12-01', carried: true })

    expect((await storage.getAuditLog()).length).toBe(logged)
    expect(await activity()).toBe(before)
    expect((await storage.getKnifeById(knife.id))?.updatedAt).toBe(
      knife.updatedAt,
    )
  })

  it('refuses unknown, sold and planned knives and bad days', async () => {
    const day = '2026-12-01'
    const owned = await addKnife('Owned')
    const planned = await addKnife('Planned', { wishlistOnly: true })
    expect((await post({ knifeId: 'nope', day, carried: true })).status).toBe(
      404,
    )
    expect(
      (await post({ knifeId: planned.id, day, carried: true })).status,
    ).toBe(400)
    expect(
      (await post({ knifeId: owned.id, day: '2026-13-01', carried: true }))
        .status,
    ).toBe(400)

    await post({ knifeId: owned.id, day, carried: true })
    await new LocalStorage().updateKnife(owned.id, { sold: true })
    expect(
      (await post({ knifeId: owned.id, day: '2026-12-02', carried: true }))
        .status,
    ).toBe(400)
    // A day logged before the sale can still be corrected.
    expect(
      (await post({ knifeId: owned.id, day, carried: false })).status,
    ).toBe(200)
    expect(await entries()).toEqual([])
  })

  it('rejects a change made against another vault generation', async () => {
    const knife = await addKnife('Stale')
    const response = await post(
      { knifeId: knife.id, day: '2026-12-01', carried: true },
      { [VAULT_GENERATION_HEADER]: 'another-vault' },
    )
    expect(response.status).toBe(409)
    expect(await entries()).toEqual([])
  })

  it('removes the log together with its knife', async () => {
    const knife = await addKnife('Deleted')
    const kept = await addKnife('Kept')
    for (const { id } of [knife, kept])
      await post({ knifeId: id, day: '2026-12-01', carried: true })
    await new LocalStorage().deleteKnife(knife.id)
    expect(
      getLocalDb().prepare('SELECT knife_id FROM carry_days').all(),
    ).toEqual([{ knife_id: kept.id }])
  })

  it('adds the table to an older vault once and keeps logged days', async () => {
    const knife = await addKnife('Migrated')
    getLocalDb().exec('DROP TABLE carry_days; PRAGMA user_version = 21')
    closeLocalDb()
    expect(await entries()).toEqual([])
    await post({ knifeId: knife.id, day: '2026-12-01', carried: true })

    for (const version of [21, 22, LOCAL_DB_SCHEMA_VERSION]) {
      getLocalDb().pragma(`user_version = ${version}`)
      closeLocalDb()
      expect(await entries()).toEqual([
        { knifeId: knife.id, day: '2026-12-01' },
      ])
      expect(getLocalDb().pragma('user_version', { simple: true })).toBe(
        LOCAL_DB_SCHEMA_VERSION,
      )
    }
  })

  it('comes back from a backup', async () => {
    const knife = await addKnife('Backed up')
    const saved = { knifeId: knife.id, day: '2026-12-01' }
    await post({ ...saved, carried: true })
    const archive = await (
      await localBackupRoute.GET(
        new Request('http://localhost/api/local-backup/archive'),
      )
    ).arrayBuffer()

    await post({ ...saved, carried: false })
    await post({ knifeId: knife.id, day: '2026-12-05', carried: true })
    const restored = await localBackupRoute.PUT(
      new Request('http://localhost/api/local-backup/archive', {
        method: 'PUT',
        body: archive,
      }),
    )
    expect(restored.status).toBe(200)
    expect(await entries()).toEqual([saved])
  })

  it('restores a backup made before the carry log existed', async () => {
    const knife = await addKnife('Old backup')
    getLocalDb().exec('DROP TABLE carry_days; PRAGMA user_version = 22')
    const archive = await (
      await localBackupRoute.GET(
        new Request('http://localhost/api/local-backup/archive'),
      )
    ).arrayBuffer()

    const restored = await localBackupRoute.PUT(
      new Request('http://localhost/api/local-backup/archive', {
        method: 'PUT',
        body: archive,
      }),
    )
    expect(restored.status).toBe(200)
    expect(await entries()).toEqual([])
    const saved = { knifeId: knife.id, day: '2026-12-01' }
    expect((await post({ ...saved, carried: true })).status).toBe(200)
    expect(await entries()).toEqual([saved])
  })
})
