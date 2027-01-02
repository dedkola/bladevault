import { expect, Page, test } from '@playwright/test'
import { resetVault, seedKnife } from './helpers'

test.beforeEach(async ({ request }) => {
  await resetVault(request)
})

function timelineLocator(page: Page) {
  return page.locator('main').locator('ul')
}

test('logs maintenance events from the knife detail page', async ({
  page,
  request,
}) => {
  const { knife } = await seedKnife(request)
  await page.goto(`/collection/${knife.id}`)

  await expect(
    page.getByRole('heading', { name: 'Benchmade Bugout' }),
  ).toBeVisible()
  await page.getByRole('tab', { name: 'Maintenance' }).click()
  await expect(
    page
      .getByRole('main')
      .getByRole('tabpanel')
      .getByText('Maintenance', { exact: true }),
  ).toBeVisible()
  await expect(
    page.getByText('No maintenance recorded yet', { exact: true }),
  ).toBeVisible()

  await page.getByRole('button', { name: 'Cleaned' }).click()
  await expect(
    page.getByText('No maintenance recorded yet', { exact: true }),
  ).not.toBeVisible()
  await expect(
    timelineLocator(page).getByText('Cleaned', { exact: true }),
  ).toBeVisible()
  await expect(page.getByText('Last cleaned')).toBeVisible()

  await page.getByRole('button', { name: 'Sharpened' }).click()
  await expect(page.getByText('Last sharpened')).toBeVisible()

  await page.getByRole('button', { name: 'Stropped' }).click()
  await expect(
    timelineLocator(page).getByText('Stropped', { exact: true }),
  ).toBeVisible()

  await page.getByRole('button', { name: 'Add maintenance' }).click()
  await page.getByRole('combobox').click()
  await page.getByRole('option', { name: 'Lubricated' }).click()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(
    timelineLocator(page).getByText('Lubricated', { exact: true }),
  ).toBeVisible()

  await page.reload()
  await page.getByRole('tab', { name: 'Maintenance' }).click()
  await expect(
    timelineLocator(page).getByText('Cleaned', { exact: true }),
  ).toBeVisible()
  await expect(
    timelineLocator(page).getByText('Lubricated', { exact: true }),
  ).toBeVisible()
  await expect(
    timelineLocator(page).getByText('Sharpened', { exact: true }),
  ).toBeVisible()
  await expect(
    timelineLocator(page).getByText('Stropped', { exact: true }),
  ).toBeVisible()

  await page.goto('/insights/activity')
  await expect(
    page.getByRole('heading', { name: 'Collection activity' }),
  ).toBeVisible()
  await expect(
    page
      .getByRole('region', { name: 'Active days', exact: true })
      .getByText(/1 knife maintained/),
  ).toBeVisible()
  const recordedMaintenance = page
    .getByRole('region', { name: 'Recorded events', exact: true })
    .getByRole('link')
    .filter({ has: page.getByText('Maintained', { exact: true }) })
  await expect(recordedMaintenance).toHaveCount(4)
  for (const event of await recordedMaintenance.all()) {
    await expect(event).toHaveAttribute('href', `/collection/${knife.id}`)
  }

  await page.goto('/maintenance/log')
  // The care log keeps entries for knives deleted by earlier tests; count this one.
  const knifeEntries = page
    .locator('[data-log-entry]')
    .filter({ hasText: 'Benchmade · Bugout' })
  const maintenanceEntries = knifeEntries.filter({
    has: page.getByRole('button', { name: /Maintenance logged details/ }),
  })
  await expect(maintenanceEntries).toHaveCount(4)
  await expect(
    maintenanceEntries
      .first()
      .getByText('Maintenance', { exact: true })
      .first(),
  ).toBeVisible()

  const search = page.getByRole('textbox', { name: 'Search care log' })
  const searchWidthBefore = await search.evaluate(
    (element) => element.getBoundingClientRect().width,
  )
  const loggedFilter = page.getByRole('button', {
    name: 'logged',
    exact: true,
  })
  await loggedFilter.click()
  await expect(loggedFilter).toHaveAttribute('aria-pressed', 'true')
  const searchWidthAfter = await search.evaluate(
    (element) => element.getBoundingClientRect().width,
  )
  expect(searchWidthAfter).toBe(searchWidthBefore)
  await expect(knifeEntries).toHaveCount(4)
  await expect(maintenanceEntries).toHaveCount(4)
})

test('edits and deletes maintenance events', async ({ page, request }) => {
  const { knife } = await seedKnife(request)
  await page.goto(`/collection/${knife.id}`)
  await page.getByRole('tab', { name: 'Maintenance' }).click()

  await page.getByRole('button', { name: 'Cleaned' }).click()
  await expect(
    timelineLocator(page).getByText('Cleaned', { exact: true }),
  ).toBeVisible()

  await page
    .getByRole('button', { name: 'Edit maintenance entry' })
    .first()
    .click()
  await page.getByRole('combobox').click()
  await page.getByRole('option', { name: 'Lubricated' }).click()
  await page.getByRole('textbox', { name: 'Notes' }).fill('Changed the oil')
  await page.getByRole('button', { name: 'Save changes' }).click()

  await expect(
    timelineLocator(page).getByText('Lubricated', { exact: true }),
  ).toBeVisible()
  await expect(page.getByText('Changed the oil')).toBeVisible()
  await expect(
    timelineLocator(page).getByText('Cleaned', { exact: true }),
  ).not.toBeVisible()

  await page.reload()
  await page.getByRole('tab', { name: 'Maintenance' }).click()
  await expect(
    timelineLocator(page).getByText('Lubricated', { exact: true }),
  ).toBeVisible()
  await expect(page.getByText('Changed the oil')).toBeVisible()

  page.on('dialog', (dialog) => dialog.accept())
  await page
    .getByRole('button', { name: 'Delete maintenance entry' })
    .first()
    .click()
  await expect(
    page.getByText('No maintenance recorded yet', { exact: true }),
  ).toBeVisible()

  await page.reload()
  await page.getByRole('tab', { name: 'Maintenance' }).click()
  await expect(
    page.getByText('No maintenance recorded yet', { exact: true }),
  ).toBeVisible()

  await page.goto('/maintenance/log')
  await expect(
    page
      .locator('[data-log-entry]')
      .filter({
        has: page.getByRole('button', { name: /Maintenance updated details/ }),
      })
      .first(),
  ).toBeVisible()
  await expect(
    page
      .locator('[data-log-entry]')
      .filter({
        has: page.getByRole('button', { name: /Maintenance deleted details/ }),
      })
      .first(),
  ).toBeVisible()
})

test('keeps the maintenance controls in place after a quick add', async ({
  page,
  request,
}) => {
  const { knife } = await seedKnife(request)

  for (let day = 1; day <= 12; day += 1) {
    const response = await request.post(`/api/knives/${knife.id}/maintenance`, {
      data: {
        type: 'cleaning',
        occurredAt: `2026-07-${String(day).padStart(2, '0')}T12:00:00.000Z`,
      },
    })
    expect(response.ok()).toBe(true)
  }

  await page.goto(`/collection/${knife.id}`)
  await page.getByRole('tab', { name: 'Maintenance' }).click()
  const quickAdd = page.getByRole('button', { name: 'Cleaned' })
  await quickAdd.scrollIntoViewIfNeeded()
  const scrollTopBefore = await page.evaluate(() => window.scrollY)

  await quickAdd.click()
  await expect(timelineLocator(page).locator('li')).toHaveCount(13)

  const scrollTopAfter = await page.evaluate(() => window.scrollY)
  expect(Math.abs(scrollTopAfter - scrollTopBefore)).toBeLessThanOrEqual(1)
  await expect(quickAdd).toBeFocused()
})

test('logs and postpones care on the Maintenance page', async ({
  page,
  request,
}) => {
  const { knife } = await seedKnife(request)
  await page.goto('/maintenance')
  const day = page.getByRole('region', { name: 'Care of the day' })
  const list = page.getByRole('region', { name: 'Knives in care' })
  await expect(day.getByText('No care logged today')).toBeVisible()

  // The chosen jobs are logged with one tap on the knife.
  const jobs = day.getByRole('group', { name: 'What did you do?' })
  // Entries of earlier tests may have changed the jobs chosen at first.
  for (const name of ['Sharpen', 'Strop', 'Clean', 'Lube', 'Take apart']) {
    const job = jobs.getByRole('button', { name })
    const wanted = String(name === 'Sharpen')
    if ((await job.getAttribute('aria-pressed')) !== wanted) await job.click()
    await expect(job).toHaveAttribute('aria-pressed', wanted)
  }
  const tile = day
    .getByRole('list', { name: 'Knives to pick from' })
    .getByTitle('Benchmade Bugout')
  await tile.click()
  await expect(tile).toHaveAttribute('aria-pressed', 'true')
  await expect(
    page.getByText('Logged sharpening for Bugout today'),
  ).toBeVisible()
  const sharpened = list.getByRole('button', {
    name: 'Sharpening of Benchmade Bugout, done today',
  })
  await expect(sharpened).toHaveAttribute('aria-pressed', 'true')

  // Undo takes it back, and the circle in the list logs it again.
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(day.getByText('No care logged today')).toBeVisible()
  await day.getByRole('button', { name: 'Previous day' }).click()
  await tile.click()
  await expect(day.getByText('1 knife, 1 entry')).toBeVisible()
  await expect(sharpened).toHaveAttribute('aria-pressed', 'false')
  await sharpened.click()
  await expect(
    page.getByText('Logged sharpening for Bugout today'),
  ).toBeVisible()
  await expect(sharpened).toHaveAttribute('aria-pressed', 'true')
  await sharpened.click()
  await expect(
    page.getByText('Removed today’s sharpening from Bugout'),
  ).toBeVisible()

  // A reminder moves to a later date without logging care.
  const reminder = list.getByRole('button', {
    name: /^Sharpening of Benchmade Bugout: /,
  })
  await reminder.click()
  await expect(page.getByRole('button', { name: 'Tomorrow' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Skip this time' }).click()
  await expect(
    page.getByText(/^Sharpening for Benchmade Bugout moved to /),
  ).toBeVisible()

  await page.reload()
  await expect(reminder).toHaveAccessibleName(/In 90d, moved to /)
  const response = await request.get(`/api/knives/${knife.id}/maintenance`)
  const { events } = (await response.json()) as { events: { type: string }[] }
  expect(events.map(({ type }) => type)).toEqual(['sharpening'])
})

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })

  test('opens a day of the care history with a tap near it', async ({
    page,
    request,
  }) => {
    const { knife } = await seedKnife(request)
    // Days next to each other share the same few pixels on a phone.
    for (const [type, daysAgo] of [
      ['cleaning', 22],
      ['sharpening', 21],
      ['lubrication', 20],
    ] as const) {
      const at = new Date()
      at.setDate(at.getDate() - daysAgo)
      const response = await request.post(
        `/api/knives/${knife.id}/maintenance`,
        { data: { type, occurredAt: at.toISOString() } },
      )
      expect(response.ok()).toBe(true)
    }
    await page.goto('/maintenance')
    const history = page.getByRole('region', { name: 'History' })
    const marks = history.getByRole('button', { name: /^Benchmade Bugout / })
    await expect(marks).toHaveCount(3)
    await marks.first().scrollIntoViewIfNeeded()
    const first = (await marks.first().boundingBox())!
    await page.touchscreen.tap(first.x - 30, first.y + first.height / 2)

    const day = history.getByRole('group', { name: 'Care of Benchmade Bugout' })
    await expect(day).toContainText('1 of 3')
    await expect(day).toContainText('Cleaning')
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await day.getByRole('button', { name: 'Later care' }).tap()
    await expect(day).toContainText('Sharpening')
    await day.getByRole('button', { name: 'Later care' }).tap()
    await expect(day).toContainText('Lubrication')

    // A tap right on a mark opens it in the same place, not in the hover card.
    await day.getByRole('button', { name: 'Close' }).tap()
    await marks.last().tap()
    await expect(day).toContainText('3 of 3')
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await day.getByRole('button', { name: 'Close' }).tap()
    await expect(day).toHaveCount(0)
  })
})
