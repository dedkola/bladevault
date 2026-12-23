'use client'

import { useEffect, useState } from 'react'
import { readJsonResponse } from '@/lib/api-response'
import type { MaintenanceEvent } from '@/lib/data'
import { MAINTENANCE_UPDATED_EVENT } from '@/lib/maintenance-due'
import {
  getVaultClientState,
  subscribeVaultClientState,
} from '@/lib/vault-client-state'

/** Every maintenance entry in the vault, refreshed after edits and restores. */
export function useMaintenanceHistory() {
  const [events, setEvents] = useState<MaintenanceEvent[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    fetch('/api/maintenance/events', { cache: 'no-store' })
      .then(async (response) => {
        const data = await readJsonResponse<{ events?: MaintenanceEvent[] }>(
          response,
        )
        if (cancelled || !response.ok || !Array.isArray(data.events)) return
        setEvents(data.events)
        setHasLoaded(true)
      })
      .catch(() => {
        // Keep the last history until a later refresh succeeds.
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [refreshKey])

  useEffect(() => {
    const refresh = () => setRefreshKey((key) => key + 1)
    window.addEventListener(MAINTENANCE_UPDATED_EVENT, refresh)
    let lastGeneration = getVaultClientState().generation
    const unsubscribe = subscribeVaultClientState(() => {
      const generation = getVaultClientState().generation
      if (generation !== lastGeneration) {
        lastGeneration = generation
        refresh()
      }
    })
    return () => {
      window.removeEventListener(MAINTENANCE_UPDATED_EVENT, refresh)
      unsubscribe()
    }
  }, [])

  // `hasLoaded` tells an empty history from one that could not be read.
  return { events, isLoading, hasLoaded }
}
