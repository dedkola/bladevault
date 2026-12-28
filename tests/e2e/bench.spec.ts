import { expect, test } from '@playwright/test'
import { resetVault, seedKnife } from './helpers'

test.beforeEach(async ({ request }) => {
  await resetVault(request)
})

test('opens a knife from the sidebar search beside its market', async ({
  page,
  request,
}) => {
  await seedKnife(request)
  const fixed = await seedKnife(request, {
    name: 'PSK',
    specs: { bladeLength: '3.5 in', lockingMechanism: 'Fixed' },
  })

  // The style is saved, so it is still Bench on the next page load.
  await page.goto('/settings?tab=appearance')
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/settings') &&
      response.request().method() === 'POST',
  )
  await page.getByRole('radio', { name: /^Bench/ }).click()
  expect((await saved).ok()).toBe(true)
  await page.goto('/collection')
  const sidebar = page.getByRole('complementary', { name: 'Find a knife' })
  await expect(sidebar.getByRole('status')).toHaveText('2 knives')
  await expect(page.locator('html')).toHaveAttribute(
    'data-theme-variant',
    'bench',
  )

  // Search narrows the list and Enter opens the first match.
  const search = sidebar.getByRole('textbox', { name: 'Search knives' })
  await search.fill('psk')
  await expect(sidebar.getByRole('status')).toHaveText('1 of 2')
  await search.press('Enter')
  await expect(page).toHaveURL(new RegExp(`knife=${fixed.knife.id}`))
  const knife = page.getByRole('region', { name: 'Knife', exact: true })
  await expect(knife.getByRole('heading', { name: 'PSK' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Market' })).toHaveAttribute(
    'aria-selected',
    'true',
  )

  await knife.getByRole('button', { name: 'Pin', exact: true }).click()
  await expect(
    knife.getByRole('button', { name: 'Unpin', exact: true }),
  ).toBeVisible()

  // Back closes the knife; the search stays and the knife's row gets focus.
  await page.goBack()
  await expect(knife).toHaveCount(0)
  await expect(sidebar.getByRole('link', { name: /PSK/ })).toBeFocused()
  await expect(search).toHaveValue('psk')
})

test('keeps a search when a knife opens or closes right after typing', async ({
  page,
  request,
}) => {
  await seedKnife(request)
  const fixed = await seedKnife(request, { name: 'PSK' })
  await request.post('/api/settings', { data: { themeStyle: 'bench' } })
  await page.clock.install()
  await page.goto('/collection')
  const sidebar = page.getByRole('complementary', { name: 'Find a knife' })
  await expect(sidebar.getByRole('status')).toHaveText('2 knives')

  // With the page's clock stopped, the delay before a typed search reaches
  // the URL never ends, as if every key came right after the last one.
  await page.clock.pauseAt(Date.now() + 10_000)
  const search = sidebar.getByRole('textbox', { name: 'Search knives' })
  await search.fill('psk')
  await expect(sidebar.getByRole('status')).toHaveText('1 of 2')
  await expect(page).toHaveURL(/\/collection$/)
  await search.press('Enter')
  const knife = page.getByRole('region', { name: 'Knife', exact: true })
  await expect(knife.getByRole('heading', { name: 'PSK' })).toBeVisible()
  await page.goBack()
  await expect(knife).toHaveCount(0)
  await expect(page).toHaveURL(/\/collection\?q=psk$/)
  await expect(search).toHaveValue('psk')

  // Closing the knife leaves its entry the same way.
  await page.goForward()
  await expect(knife).toBeVisible()
  await search.fill('bug')
  await expect(search).toHaveValue('bug')
  await knife.getByRole('button', { name: 'Close knife' }).click()
  await expect(page).toHaveURL(/\/collection\?q=bug$/)
  await page.goBack()
  await expect(page).toHaveURL(new RegExp(`q=bug&knife=${fixed.knife.id}$`))
  await expect(search).toHaveValue('bug')
})

test('remembers the width of the knife and market columns', async ({
  page,
  request,
}) => {
  const { knife } = await seedKnife(request)
  await request.post('/api/settings', { data: { themeStyle: 'bench' } })
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto(`/collection?knife=${knife.id}`)

  const divider = page.getByRole('separator', { name: 'Knife column width' })
  const column = page.getByRole('region', { name: 'Knife', exact: true })
  await expect(divider).toHaveAttribute('aria-valuenow', '46')
  const before = (await column.boundingBox())!
  const handle = (await divider.boundingBox())!
  const x = handle.x + handle.width / 2
  const y = handle.y + handle.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 200, y, { steps: 5 })
  await page.mouse.up()
  await expect
    .poll(async () => before.width - (await column.boundingBox())!.width)
    .toBeCloseTo(200, -1)

  const width = await divider.getAttribute('aria-valuenow')
  await page.reload()
  await expect(divider).toHaveAttribute('aria-valuenow', width!)

  await divider.dblclick()
  await expect(divider).toHaveAttribute('aria-valuenow', '46')
})
