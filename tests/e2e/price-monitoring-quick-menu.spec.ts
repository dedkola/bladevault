import { expect, test, type APIRequestContext } from '@playwright/test'
import { resetVault } from './helpers'

async function setMonitoring(
  request: APIRequestContext,
  priceMonitoring: Record<string, unknown>,
) {
  const response = await request.post('/api/settings', {
    data: { priceMonitoring },
  })
  expect(response.ok()).toBe(true)
}

async function savedMonitoring(request: APIRequestContext) {
  const response = await request.get('/api/settings')
  const data = (await response.json()) as {
    settings: {
      priceMonitoring: { enabled: boolean; scope: { kind: string } }
    }
  }
  return data.settings.priceMonitoring
}

test.beforeEach(async ({ request }) => {
  await resetVault(request)
  await setMonitoring(request, { enabled: true, scope: { kind: 'wishlist' } })
})

test.afterEach(async ({ request }) => {
  await setMonitoring(request, { enabled: true, scope: { kind: 'wishlist' } })
})

test('footer quick menu pauses monitoring and changes what it covers', async ({
  page,
  request,
}) => {
  await page.goto('/')
  const footer = page.locator('[data-workspace-footer]')
  const trigger = footer.getByRole('button', { name: /^Price monitoring:/ })

  await expect(trigger).toHaveAttribute('data-price-monitoring', 'on')
  await trigger.click()
  const menu = page.getByRole('dialog', { name: 'Price monitoring' })
  await expect(menu).toBeVisible()
  await expect(menu.getByRole('radio', { name: 'Wishlist only' })).toBeChecked()

  await menu.getByRole('button', { name: 'Pause' }).click()
  await expect(trigger).toHaveAttribute('data-price-monitoring', 'off')
  await expect(menu.getByText('Automatic checks are off')).toBeVisible()
  await expect(
    menu.getByRole('button', { name: 'Check all now' }),
  ).toBeDisabled()
  await expect
    .poll(async () => (await savedMonitoring(request)).enabled)
    .toBe(false)

  await menu.getByRole('radio', { name: 'Everything, Wishlist first' }).check()
  await expect
    .poll(async () => (await savedMonitoring(request)).scope.kind)
    .toBe('everything')

  // Escape closes the menu and returns focus to the footer button.
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(trigger).toBeFocused()

  await page.reload()
  await expect(trigger).toHaveAttribute('data-price-monitoring', 'off')
  await trigger.click()
  await expect(
    menu.getByRole('radio', { name: 'Everything, Wishlist first' }),
  ).toBeChecked()
  await menu.getByRole('button', { name: 'Resume' }).click()
  await expect(trigger).toHaveAttribute('data-price-monitoring', 'on')
})
