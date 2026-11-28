import type { Page } from 'playwright'
import type { ScrapeOperation } from '@/lib/scrape-operation'

/**
 * White Mountain Knives search: Searchspring draws the results after the
 * page loads, says that there are none, or opens the only product it found.
 */
export async function waitForWmkSearch(
  page: Page,
  operation: ScrapeOperation,
): Promise<void> {
  const url = new URL(page.url())
  if (
    url.hostname !== 'whitemountainknives.com' ||
    !url.pathname.startsWith('/ssearch')
  )
    return
  await page
    .waitForFunction(
      () =>
        !location.pathname.startsWith('/ssearch') ||
        document.querySelector(
          '.ss__results .ss__result, .ss__title--no-results',
        ),
      undefined,
      { timeout: Math.min(10_000, operation.remainingMs()) },
    )
    .catch(() => {
      // Without results the search counts as unreadable and is tried later.
      operation.remainingMs()
    })
}
