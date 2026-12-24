// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import {
  DEFAULT_ACHIEVEMENTS,
  DEFAULT_POPUP_NOTIFICATIONS,
  SETTINGS_UPDATED_EVENT,
} from '@/lib/settings-shared'

const ownedKnives: never[] = []
vi.mock('@/components/providers/knives-provider', () => ({
  useKnives: () => ({ ownedKnives, isLoading: false }),
}))

const { AchievementsProvider, useAchievements } =
  await import('@/components/providers/achievements-provider')

function Celebrations() {
  return <output>{useAchievements().celebrations.length}</output>
}

/** Serves one unlock that waits for its celebration until it is marked seen. */
function mockApi(popupsEnabled: boolean) {
  let seenAt: string | null = null
  const seen = vi.fn()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings') {
        return Response.json({
          settings: {
            achievements: DEFAULT_ACHIEVEMENTS,
            popupNotifications: {
              ...DEFAULT_POPUP_NOTIFICATIONS,
              enabled: popupsEnabled,
            },
          },
        })
      }
      if (init?.method === 'PATCH') {
        seen(JSON.parse(String(init.body)))
        seenAt = '2026-12-24T10:00:00.000Z'
        return Response.json({})
      }
      return Response.json({
        enabled: true,
        unlocks: [
          {
            id: 'first-knife',
            unlockedAt: '2026-12-24T09:00:00.000Z',
            backfilled: false,
            seenAt,
          },
        ],
        progress: {},
        summary: {},
        newlyUnlocked: [],
        backfilledCount: 0,
      })
    }),
  )
  return seen
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('marks unlocks seen without a celebration in Inbox only mode', async () => {
  const seen = mockApi(false)
  render(
    <AchievementsProvider>
      <Celebrations />
    </AchievementsProvider>,
  )
  await waitFor(
    () =>
      expect(seen).toHaveBeenCalledWith({
        action: 'seen',
        ids: ['first-knife'],
      }),
    { timeout: 4000 },
  )
  expect(screen.getByRole('status')).toHaveTextContent('0')
})

it('hides a waiting celebration when Inbox only is chosen, for good', async () => {
  const seen = mockApi(true)
  render(
    <AchievementsProvider>
      <Celebrations />
    </AchievementsProvider>,
  )
  const count = screen.getByRole('status')
  await waitFor(() => expect(count).toHaveTextContent('1'), { timeout: 4000 })

  const setPopups = (enabled: boolean) =>
    act(() => {
      window.dispatchEvent(
        new CustomEvent(SETTINGS_UPDATED_EVENT, {
          detail: {
            popupNotifications: { ...DEFAULT_POPUP_NOTIFICATIONS, enabled },
          },
        }),
      )
    })
  setPopups(false)
  expect(count).toHaveTextContent('0')
  await waitFor(() => expect(seen).toHaveBeenCalled(), { timeout: 4000 })
  setPopups(true)
  expect(count).toHaveTextContent('0')
})
