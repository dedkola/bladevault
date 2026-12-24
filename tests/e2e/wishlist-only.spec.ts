import { expect, test } from '@playwright/test'
import { resetVault, seedKnife } from './helpers'

test.beforeEach(async ({ request }) => {
  await resetVault(request)
})

test('keeps a planned purchase out of the collection until it is bought', async ({
  page,
  request,
}) => {
  await seedKnife(request)

  // Add a planned purchase from the Wishlist's "Add" entry point.
  await page.goto('/add?for=wishlist')
  await page.getByRole('button', { name: 'Enter manually' }).click()
  await expect(page.getByRole('radio', { name: /Wishlist only/ })).toBeChecked()
  await page.getByPlaceholder('e.g. Chris Reeve Knives').fill('Chris Reeve')
  await page.getByPlaceholder('e.g. Sebenza 31').fill('Sebenza 31')
  await page.getByRole('button', { name: 'Save Item' }).click()

  await expect(page).toHaveURL(/\/wishlist$/)
  await expect(
    page.getByRole('link', { name: 'Sebenza 31', exact: true }),
  ).toBeVisible()

  // Hidden from the Collection by default, and not counted.
  await page.goto('/collection')
  await expect(page.getByText('Bugout', { exact: true })).toBeVisible()
  await expect(page.getByText('Sebenza 31', { exact: true })).toHaveCount(0)
  await expect(page.getByText('1 knife, each with a story.')).toBeVisible()

  // Listed with a filled wishlist heart once Settings shows planned purchases.
  await page.goto('/settings?tab=appearance')
  await page
    .getByRole('switch', { name: 'Show wishlist items in Collection' })
    .click()
  await page.goto('/collection')
  await expect(page.getByText('Sebenza 31', { exact: true })).toBeVisible()
  await expect(page.getByText('1 knife, each with a story.')).toBeVisible()
  const heart = page.getByRole('button', {
    name: 'Chris Reeve Sebenza 31 is on the wishlist: mark it bought or take it off',
  })
  await expect(heart).toHaveAttribute('aria-haspopup', 'dialog')
  // The heart opens Bought it rather than just leaving the Wishlist.
  await heart.click()
  await expect(page.getByLabel('Price paid')).toBeVisible()
  await page.keyboard.press('Escape')

  // Bought it: moves into the collection and leaves the Wishlist.
  await page.goto('/wishlist')
  await page
    .getByRole('button', { name: 'Mark Chris Reeve Sebenza 31 as bought' })
    .click()
  await page.getByLabel('Price paid').fill('$495')
  await page.getByRole('button', { name: 'Move to collection' }).click()
  await expect(
    page.getByRole('link', { name: 'Sebenza 31', exact: true }),
  ).toHaveCount(0)

  await page.goto('/collection')
  await expect(page.getByText('2 knives, each with a story.')).toBeVisible()
  const knives = (await (await request.get('/api/knives')).json()) as {
    knives: Array<{
      name: string
      wishlistOnly: boolean
      specs: { price?: string; pricePaid?: string }
    }>
  }
  const bought = knives.knives.find((knife) => knife.name === 'Sebenza 31')
  expect(bought?.wishlistOnly).toBe(false)
  expect(bought?.specs.pricePaid).toBe('$495')
})

test('puts back a knife you already own from Bought it, keeping its date', async ({
  page,
  request,
}) => {
  const { knife } = await seedKnife(request)
  const read = async () =>
    (
      (await (await request.get(`/api/knives/${knife.id}`)).json()) as {
        knife: { addedAt: string; wishlistOnly: boolean }
      }
    ).knife
  const { addedAt } = await read()
  const added = await request.post('/api/wishlist', {
    data: { action: 'add', knifeIds: [knife.id], lane: 'someday' },
  })
  expect(added.ok()).toBe(true)
  expect((await read()).wishlistOnly).toBe(true)

  await page.goto('/wishlist')
  await page.getByRole('button', { name: /^Mark .*Bugout as bought$/ }).click()
  await expect(page.getByRole('button', { name: 'Delete knife' })).toHaveCount(
    0,
  )
  await page.getByRole('button', { name: 'Already own it' }).click()
  await expect(
    page.getByText('Bugout is back in your collection'),
  ).toBeVisible()

  expect(await read()).toMatchObject({ addedAt, wishlistOnly: false })
})

test('lists the wishlist on its own Collection tab, ready for bulk actions', async ({
  page,
  request,
}) => {
  await seedKnife(request)
  const planned = await seedKnife(request, {
    name: 'Sebenza 31',
    brand: 'Chris Reeve',
  })
  const added = await request.post('/api/wishlist', {
    data: { action: 'add', knifeIds: [planned.knife.id], lane: 'someday' },
  })
  expect(added.ok()).toBe(true)

  // Hidden from All knives by default, but the Wishlist tab lists it.
  await page.goto('/collection')
  const tabs = page.getByRole('navigation', { name: 'Collection grouping' })
  await expect(tabs.getByRole('button', { name: /Wishlist\s*1/ })).toBeVisible()
  await expect(page.getByText('Sebenza 31', { exact: true })).toHaveCount(0)
  await tabs.getByRole('button', { name: /Wishlist/ }).click()
  await expect(page).toHaveURL(/view=wishlist/)
  await expect(page.getByText('Sebenza 31', { exact: true })).toBeVisible()
  await expect(page.getByText('Bugout', { exact: true })).toHaveCount(0)

  // Selecting stays on the tab, so bulk actions cover only wishlist knives.
  await page.getByRole('button', { name: 'Select', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Select all 1', exact: true }),
  ).toBeVisible()
  await expect(page.getByText('Sebenza 31', { exact: true })).toBeVisible()
})
