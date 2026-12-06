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

  // Listed with a Wishlist badge once Settings shows planned purchases.
  await page.goto('/settings?tab=appearance')
  await page
    .getByRole('switch', { name: 'Show wishlist items in Collection' })
    .click()
  await page.goto('/collection')
  await expect(page.getByText('Sebenza 31', { exact: true })).toBeVisible()
  await expect(page.getByText('1 knife, each with a story.')).toBeVisible()
  await expect(
    page.getByText('Wishlist', { exact: true }).first(),
  ).toBeVisible()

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
      specs: { price?: string }
    }>
  }
  const bought = knives.knives.find((knife) => knife.name === 'Sebenza 31')
  expect(bought?.wishlistOnly).toBe(false)
  expect(bought?.specs.price).toBe('$495')
})
