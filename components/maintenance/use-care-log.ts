'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import { useKnives } from '@/components/providers/knives-provider'
import { readJsonResponse } from '@/lib/api-response'
import {
  applySavedCare,
  isEmptyCare,
  logCare,
  previewCare,
  removeCare,
  saveCareDetails,
  sortCareTypes,
  undoCare,
  type CareChange,
  type CareDetails,
  type NewCareEntry,
  type SavedCare,
} from '@/lib/care-day'
import { formatCarryDay, joinNames } from '@/lib/carry'
import {
  maintenanceTypeName,
  type Knife,
  type MaintenanceEvent,
  type MaintenanceType,
} from '@/lib/data'
import { MAINTENANCE_UPDATED_EVENT } from '@/lib/maintenance-due'
import { useMaintenanceHistory } from '@/lib/use-maintenance-history'
import { spotlightDateKey } from '@/lib/spotlight'
import { getVaultClientState } from '@/lib/vault-client-state'

type NamedKnife = Pick<Knife, 'id' | 'name'>

const nameOf = ({ name }: NamedKnife) => name || 'Untitled knife'
/** "sharpening and stropping" */
const listTypes = (entries: readonly MaintenanceEvent[]) =>
  joinNames(
    sortCareTypes(entries.map(({ type }) => type)).map((type) =>
      maintenanceTypeName(type).toLowerCase(),
    ),
  )

const SAVE_FAILED = 'The care log could not be saved.'

async function send(
  method: 'POST' | 'PATCH' | 'DELETE',
  { knifeId, id }: { knifeId: string; id?: number },
  body?: object,
): Promise<MaintenanceEvent | undefined> {
  const path = `/api/knives/${encodeURIComponent(knifeId)}/maintenance`
  const response = await fetch(id === undefined ? path : `${path}/${id}`, {
    method,
    ...(body && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  })
  const data = await readJsonResponse<{
    error?: string
    event?: MaintenanceEvent
  }>(response)
  if (!response.ok) throw new Error(data.error || SAVE_FAILED)
  return data.event
}

const create = ({ knifeId, ...input }: NewCareEntry) =>
  send('POST', { knifeId }, input)

const update = (event: MaintenanceEvent) =>
  send('PATCH', event, {
    type: event.type,
    occurredAt: event.occurredAt,
    notes: event.notes,
    sharpeningDetails: event.sharpeningDetails ?? null,
  })

export type CareLog = ReturnType<typeof useCareLog>

/**
 * Every maintenance entry, with changes that show at once and are saved one at
 * a time in the order they were made. Each one is reported once, with Undo.
 */
export function useCareLog() {
  const { showFeedback, scheduleVaultBackup } = useKnives()
  const {
    events: saved,
    isLoading,
    hasLoaded,
    getSaved,
    applySaved,
  } = useMaintenanceHistory()
  const [waiting, setWaiting] = useState<readonly CareChange[]>([])
  const queueRef = useRef<Promise<unknown>>(Promise.resolve())
  const events = useMemo(() => previewCare(saved, waiting), [saved, waiting])

  const save = useCallback(
    (change: CareChange, message: (done: SavedCare) => string) => {
      const { generation } = getVaultClientState()

      async function run(
        current: CareChange,
        text: (done: SavedCare) => string,
        canUndo: boolean,
      ) {
        const added: MaintenanceEvent[] = []
        const removed: MaintenanceEvent[] = []
        const updated: { before: MaintenanceEvent; after: MaintenanceEvent }[] =
          []
        const done: SavedCare = { added, removed, updated }
        let error: string | null = null
        try {
          // The entries of a restored vault are not the ones on the page.
          if (getVaultClientState().generation !== generation)
            throw new Error('The vault was replaced. Nothing was changed.')
          const before = getSaved()
          const plan = current(before)
          if (isEmptyCare(plan)) {
            showFeedback('Nothing to change, it is already logged that way')
            return
          }
          for (const entry of plan.add) {
            const event = await create(entry)
            if (!event) throw new Error(SAVE_FAILED)
            added.push(event)
          }
          for (const event of plan.update) {
            const old = before.find(({ id }) => id === event.id)
            const after = await update(event)
            if (!after || !old) throw new Error(SAVE_FAILED)
            updated.push({ before: old, after })
          }
          for (const event of plan.remove) {
            await send('DELETE', event)
            removed.push(event)
          }
        } catch (caught) {
          error = caught instanceof Error ? caught.message : SAVE_FAILED
        } finally {
          // In one step with the saved entries, so nothing flickers.
          setWaiting((list) => list.filter((item) => item !== current))
          const count = added.length + removed.length + updated.length
          if (count) {
            applySaved((list) => applySavedCare(list, done))
            scheduleVaultBackup()
          }
          // After an error the page may be out of date, so it loads again too.
          if (count || error)
            window.dispatchEvent(new Event(MAINTENANCE_UPDATED_EVENT))
          const undo = {
            label: 'Undo',
            onSelect: () =>
              enqueue(undoCare(done), () => 'Change undone', false),
          }
          if (error)
            showFeedback(
              count ? `${error} Only part of the change was saved.` : error,
              'error',
              count ? undo : undefined,
            )
          else if (count)
            showFeedback(text(done), 'success', canUndo ? undo : undefined)
        }
      }
      function enqueue(
        next: CareChange,
        text: (done: SavedCare) => string,
        canUndo: boolean,
      ) {
        setWaiting((list) => [...list, next])
        queueRef.current = queueRef.current.then(() => run(next, text, canUndo))
      }
      enqueue(change, message, true)
    },
    [applySaved, getSaved, scheduleVaultBackup, showFeedback],
  )

  const log = useCallback(
    (knife: NamedKnife, day: string, types: readonly MaintenanceType[]) =>
      save(
        logCare(knife.id, day, types, new Date()),
        ({ added }) =>
          `Logged ${listTypes(added)} for ${nameOf(knife)} ${
            day === spotlightDateKey() ? 'today' : `on ${formatCarryDay(day)}`
          }`,
      ),
    [save],
  )
  /** Takes care off a day: the given kinds, or everything. */
  const remove = useCallback(
    (knife: NamedKnife, day: string, types?: readonly MaintenanceType[]) =>
      save(
        removeCare(knife.id, day, types),
        ({ removed }) =>
          `Removed ${
            day === spotlightDateKey()
              ? 'today’s'
              : `the ${formatCarryDay(day)}`
          } ${types ? listTypes(removed) : 'care'} from ${nameOf(knife)}`,
      ),
    [save],
  )
  const saveDetails = useCallback(
    (knife: NamedKnife, day: string, details: CareDetails) =>
      save(
        saveCareDetails(knife.id, day, details, new Date()),
        () => `Saved the details for ${nameOf(knife)}`,
      ),
    [save],
  )

  return { events, isLoading, hasLoaded, log, remove, saveDetails }
}
