import { afterEach, beforeEach, expect, it } from 'vitest'
import * as questionRoute from '@/app/api/carry/question/route'
import { saveSettings } from '@/lib/settings'
import { LocalStorage } from '@/lib/storage/local'
import type { SystemMessage } from '@/lib/system-messages'
import { VAULT_GENERATION_HEADER } from '@/lib/vault-access-shared'
import { createKnife } from '@/tests/fixtures/knife'
import { createTempVault, type TempVault } from '@/tests/helpers/temp-vault'

let vault: TempVault
beforeEach(async () => {
  vault = await createTempVault('bladevault-carry-question-')
})
afterEach(async () => {
  await vault.cleanup()
})

const post = (body: unknown, headers: Record<string, string> = {}) =>
  questionRoute.POST(
    new Request('http://localhost/api/carry/question', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }),
  )
async function sync(day: string): Promise<SystemMessage[]> {
  const response = await post({ day })
  expect(response.status).toBe(200)
  return (await response.json()).messages
}

it('asks once, closes when a knife is logged and moves to the next day', async () => {
  const { images: _images, ...knife } = createKnife()
  const storage = new LocalStorage()
  const saved = await storage.createKnife({ ...knife, imageUrls: [] })

  expect(await sync('2026-01-10')).toMatchObject([
    { kind: 'carry-question', key: '2026-01-10', resolvedAt: null },
  ])
  expect(await sync('2026-01-10')).toHaveLength(1)

  await storage.setCarryDay({
    knifeId: saved.id,
    day: '2026-01-10',
    carried: true,
  })
  expect((await sync('2026-01-10'))[0].resolvedAt).not.toBeNull()
  expect(await sync('2026-01-11')).toMatchObject([
    { key: '2026-01-11', resolvedAt: null },
  ])
})

it('asks nothing while switched off', async () => {
  await sync('2026-01-10')
  saveSettings({ carryQuestion: false })
  expect(await sync('2026-01-10')).toEqual([])
})

it('rejects a wrong day and a vault that was replaced', async () => {
  expect((await post({ day: 'today' })).status).toBe(400)
  expect((await post({ day: '2999-01-01' })).status).toBe(400)
  const stale = await post(
    { day: '2026-01-10' },
    { [VAULT_GENERATION_HEADER]: 'another-vault' },
  )
  expect(stale.status).toBe(409)
})
