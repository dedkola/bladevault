'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { readJsonResponse } from '@/lib/api-response'
import type { MaintenanceEvent } from '@/lib/data'
import { MAINTENANCE_UPDATED_EVENT } from '@/lib/maintenance-due'
import { useVaultExternalChangeKey } from '@/lib/use-vault-external-change'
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
  const externalChange = useVaultExternalChangeKey()
  // The entries as last saved, for a change that starts before React renders.
  const savedRef = useRef<readonly MaintenanceEvent[]>([])
  // Counts changes made here, so a load that started before one is not applied.
  const changesRef = useRef(0)

  useEffect(() => {
    let cancelled = false
    const changesBefore = changesRef.current
    fetch('/api/maintenance/events', { cache: 'no-store' })
      .then(async (response) => {
        const data = await readJsonResponse<{ events?: MaintenanceEvent[] }>(
          response,
        )
        if (cancelled || !response.ok || !Array.isArray(data.events)) return
        // The change announces itself, which loads the history again.
        if (changesRef.current !== changesBefore) return
        savedRef.current = data.events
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
  }, [refreshKey, externalChange])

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

  const getSaved = useCallback(() => savedRef.current, [])
  /**
   * Puts a saved change into the history at once. Dispatch
   * MAINTENANCE_UPDATED_EVENT afterwards, so everything else catches up.
   */
  const applySaved = useCallback(
    (change: (events: readonly MaintenanceEvent[]) => MaintenanceEvent[]) => {
      changesRef.current += 1
      const next = change(savedRef.current)
      savedRef.current = next
      setEvents(next)
    },
    [],
  )

  // `hasLoaded` tells an empty history from one that could not be read.
  return { events, isLoading, hasLoaded, getSaved, applySaved }
}
