import { localDay, careTrackForType } from '@/lib/care-insights'
import {
  canCarry,
  daysSinceCarry,
  formatCarryDay,
  type CarryEntry,
} from '@/lib/carry'
import {
  MAINTENANCE_TYPES,
  type Knife,
  type MaintenanceEvent,
  type MaintenanceEventInput,
  type MaintenanceType,
  type SharpeningDetails,
} from '@/lib/data'
import {
  buildLatestByKnife,
  getCareStatuses,
  type KnifeCareStatus,
} from '@/lib/maintenance-due'
import type {
  CareDeferrals,
  CareIntervalOverrides,
  CareTrack,
  MaintenanceReminderSettings,
} from '@/lib/settings-shared'

/** The care logged with one tap, in the order it is usually done. */
export const CARE_JOBS = [
  'sharpening',
  'stropping',
  'cleaning',
  'lubrication',
  'disassembly',
] as const satisfies readonly MaintenanceType[]
export type CareJobType = (typeof CARE_JOBS)[number]

/** Everything else that can be logged, offered behind a menu. */
export const CARE_EXTRAS = [
  'reassembly',
  'hardware_replacement',
  'part_replacement',
  'other',
] as const satisfies readonly MaintenanceType[]

export const CARE_JOB_VERBS: Record<CareJobType, string> = {
  sharpening: 'Sharpen',
  stropping: 'Strop',
  cleaning: 'Clean',
  lubrication: 'Lube',
  disassembly: 'Take apart',
}

const TYPE_ORDER: readonly MaintenanceType[] = [...CARE_JOBS, ...CARE_EXTRAS]
/** Only these entries keep an angle and a grit. */
const EDGE_TYPES: readonly MaintenanceType[] = ['sharpening', 'stropping']

export const sortCareTypes = (types: Iterable<MaintenanceType>) =>
  [...new Set(types)].sort(
    (left, right) => TYPE_ORDER.indexOf(left) - TYPE_ORDER.indexOf(right),
  )

export type NewCareEntry = MaintenanceEventInput & { knifeId: string }

/** What one change saves, worked out from the entries logged so far. */
export type CareSaves = {
  add: readonly NewCareEntry[]
  remove: readonly MaintenanceEvent[]
  update: readonly MaintenanceEvent[]
}
/**
 * One change of the log. It is worked out again when its turn to be saved
 * comes, so quick taps never log the same care twice.
 */
export type CareChange = (events: readonly MaintenanceEvent[]) => CareSaves

const NOTHING: CareSaves = { add: [], remove: [], update: [] }

export const isEmptyCare = ({ add, remove, update }: CareSaves) =>
  add.length + remove.length + update.length === 0

/** The time to log: now for today, the start of the day for any other day. */
function careTime(day: string, now: Date): string {
  if (day === localDay(now.toISOString())) return now.toISOString()
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year, month - 1, date).toISOString()
}

export const isCareOn = (
  { occurredAt }: Pick<MaintenanceEvent, 'occurredAt'>,
  day: string,
) => localDay(occurredAt) === day

/** Logs care of one knife, leaving out what the day already has. */
export function logCare(
  knifeId: string,
  day: string,
  types: readonly MaintenanceType[],
  now: Date,
): CareChange {
  return (events) => {
    const logged = new Set(
      events
        .filter((event) => event.knifeId === knifeId && isCareOn(event, day))
        .map(({ type }) => type),
    )
    return {
      ...NOTHING,
      add: types
        .filter((type) => !logged.has(type))
        .map((type) => ({
          knifeId,
          type,
          occurredAt: careTime(day, now),
          notes: '',
        })),
    }
  }
}

/** Removes the day's entries of one knife, of every kind unless told. */
export function removeCare(
  knifeId: string,
  day: string,
  types: readonly MaintenanceType[] = MAINTENANCE_TYPES,
): CareChange {
  return (events) => ({
    ...NOTHING,
    remove: events.filter(
      (event) =>
        event.knifeId === knifeId &&
        types.includes(event.type) &&
        isCareOn(event, day),
    ),
  })
}

export type CareDetails = { angle: string; grit: string; note: string }

/**
 * The entries of a knife's day that its angle, grit and note belong to: the
 * ones that have them already, else its sharpening, else its first entry.
 */
function detailEntries(entries: readonly MaintenanceEvent[]) {
  const ordered = [...entries].sort(
    (left, right) =>
      TYPE_ORDER.indexOf(left.type) - TYPE_ORDER.indexOf(right.type) ||
      left.id - right.id,
  )
  const edges = ordered.filter(({ type }) => EDGE_TYPES.includes(type))
  return {
    edge:
      edges.find(
        ({ sharpeningDetails: details }) => details?.angle || details?.grit,
      ) ?? edges[0],
    noted: ordered.find(({ notes }) => notes.trim()) ?? ordered[0],
  }
}

export function readCareDetails(entries: readonly MaintenanceEvent[]) {
  const { edge, noted } = detailEntries(entries)
  return {
    /** False without a sharpening or stropping entry to keep them. */
    hasEdge: edge !== undefined,
    angle: edge?.sharpeningDetails?.angle ?? '',
    grit: edge?.sharpeningDetails?.grit ?? '',
    note: noted?.notes ?? '',
  }
}

/** Saves the angle, grit and note of a knife's day on its entries. */
export function saveCareDetails(
  knifeId: string,
  day: string,
  details: CareDetails,
  now: Date,
): CareChange {
  const note = details.note.trim()
  const angle = details.angle.trim().replace(/°$/, '').trim()
  const grit = details.grit.trim()
  return (events) => {
    const entries = events.filter(
      (event) => event.knifeId === knifeId && isCareOn(event, day),
    )
    // A note alone is care too: it is kept as other maintenance.
    if (!entries.length)
      return note
        ? {
            ...NOTHING,
            add: [
              {
                knifeId,
                type: 'other',
                occurredAt: careTime(day, now),
                notes: note,
              },
            ],
          }
        : NOTHING
    const { edge, noted } = detailEntries(entries)
    const changed = new Map<number, MaintenanceEvent>()
    if (noted && noted.notes.trim() !== note)
      changed.set(noted.id, { ...noted, notes: note })
    const before = edge?.sharpeningDetails
    if (
      edge &&
      ((before?.angle ?? '').replace(/°$/, '').trim() !== angle ||
        (before?.grit ?? '').trim() !== grit)
    ) {
      const next: SharpeningDetails = { ...before }
      delete next.angle
      delete next.grit
      if (angle) next.angle = angle
      if (grit) next.grit = grit
      changed.set(edge.id, {
        ...(changed.get(edge.id) ?? edge),
        sharpeningDetails: Object.keys(next).length ? next : undefined,
      })
    }
    return { ...NOTHING, update: [...changed.values()] }
  }
}

/** What a change saved: new and changed entries as the vault now has them. */
export type SavedCare = {
  added: readonly MaintenanceEvent[]
  removed: readonly MaintenanceEvent[]
  updated: readonly { before: MaintenanceEvent; after: MaintenanceEvent }[]
}

/** Takes a saved change back; removed entries return with all they had. */
export function undoCare({ added, removed, updated }: SavedCare): CareChange {
  const addedIds = new Set(added.map(({ id }) => id))
  return (events) => ({
    add: removed.map(
      ({ knifeId, type, occurredAt, notes, sharpeningDetails }) => ({
        knifeId,
        type,
        occurredAt,
        notes,
        ...(sharpeningDetails && { sharpeningDetails }),
      }),
    ),
    remove: events.filter(({ id }) => addedIds.has(id)),
    update: updated
      .map(({ before }) => before)
      .filter(({ id }) => events.some((event) => event.id === id)),
  })
}

/** The log with a saved change in it, newest entry first. */
export function applySavedCare(
  events: readonly MaintenanceEvent[],
  { added, removed, updated }: SavedCare,
): MaintenanceEvent[] {
  const replaced = new Map(
    [...updated.map(({ after }) => after), ...added].map((event) => [
      event.id,
      event,
    ]),
  )
  const gone = new Set(removed.map(({ id }) => id))
  return [
    ...events.filter(({ id }) => !gone.has(id) && !replaced.has(id)),
    ...replaced.values(),
  ].sort(
    (left, right) =>
      right.occurredAt.localeCompare(left.occurredAt) || right.id - left.id,
  )
}

/** The log as it will be once the waiting changes are saved. */
export function previewCare(
  events: readonly MaintenanceEvent[],
  changes: readonly CareChange[],
): readonly MaintenanceEvent[] {
  // Entries without a number of their own yet count up from the largest safe
  // ones, so they sort as the newest.
  let nextId = Number.MAX_SAFE_INTEGER - 10_000
  return changes.reduce<readonly MaintenanceEvent[]>((current, change) => {
    const { add, remove, update } = change(current)
    return applySavedCare(current, {
      added: add.map((entry) => ({
        notes: '',
        createdAt: entry.occurredAt,
        ...entry,
        id: nextId++,
      })),
      removed: remove,
      updated: update.map((after) => ({ before: after, after })),
    })
  }, events)
}

/** Combinations of jobs done most on one knife in one day. */
export function usualCareSets(
  events: readonly MaintenanceEvent[],
  limit = 3,
): CareJobType[][] {
  const days = new Map<string, Set<MaintenanceType>>()
  for (const { knifeId, occurredAt, type } of events) {
    const key = `${knifeId}\u0000${localDay(occurredAt)}`
    days.set(key, (days.get(key) ?? new Set()).add(type))
  }
  const counts = new Map<string, { jobs: CareJobType[]; count: number }>()
  for (const types of days.values()) {
    const jobs = CARE_JOBS.filter((job) => types.has(job))
    // A day with anything else in it was not one of the usual ones.
    if (jobs.length < 2 || jobs.length !== types.size) continue
    const key = jobs.join()
    const count = (counts.get(key)?.count ?? 0) + 1
    counts.set(key, { jobs, count })
  }
  return [...counts.values()]
    .filter(({ count }) => count > 1)
    .sort((left, right) => right.count - left.count)
    .slice(0, limit)
    .map(({ jobs }) => jobs)
}

/** Care status of every knife, straight from the entries on the page. */
export function careStatusesOf(
  knives: readonly Knife[],
  events: readonly MaintenanceEvent[],
  settings: {
    reminders: MaintenanceReminderSettings
    overrides: CareIntervalOverrides
    deferrals: CareDeferrals
  },
  today: string,
): Map<string, KnifeCareStatus> {
  const [year, month, date] = today.split('-').map(Number)
  return getCareStatuses(
    knives,
    buildLatestByKnife(
      events.map(({ knifeId, type, occurredAt }) => ({
        knifeId,
        type,
        lastAt: occurredAt,
      })),
    ),
    settings.reminders,
    settings.overrides,
    // The end of the day, so care logged a moment ago is not in the future.
    new Date(year, month - 1, date, 23, 59, 59, 999),
    settings.deferrals,
  )
}

/** Days before the open one whose carries still make a knife a likely pick. */
const SHELF_DAYS = 35

/**
 * Knives to offer with one tap: the ones carried most lately, then the ones
 * that need care soonest, then those cared for last and pinned ones.
 */
export function careShelf(
  knives: readonly Knife[],
  {
    carries,
    statuses,
    events,
    day,
    limit = 6,
  }: {
    carries: readonly CarryEntry[]
    statuses: ReadonlyMap<string, KnifeCareStatus>
    /** Newest first. */
    events: readonly MaintenanceEvent[]
    day: string
    limit?: number
  },
): Knife[] {
  const byId = new Map(
    knives.filter(canCarry).map((knife) => [knife.id, knife]),
  )
  const carried = new Map<string, number>()
  for (const entry of carries) {
    const ago = daysSinceCarry(entry.day, day)
    if (ago >= 0 && ago <= SHELF_DAYS)
      carried.set(entry.knifeId, (carried.get(entry.knifeId) ?? 0) + 1)
  }
  const ids = new Set([
    ...[...carried]
      .sort((left, right) => right[1] - left[1])
      .map(([knifeId]) => knifeId),
    ...[...statuses.values()]
      .filter(({ worst }) => worst !== null)
      .sort(
        (left, right) =>
          (left.worst?.dueInDays ?? 0) - (right.worst?.dueInDays ?? 0),
      )
      .map(({ knifeId }) => knifeId),
    ...events.map(({ knifeId }) => knifeId),
    ...knives.filter(({ pinned }) => pinned).map(({ id }) => id),
    ...knives.map(({ id }) => id),
  ])
  const shelf: Knife[] = []
  for (const id of ids) {
    const knife = byId.get(id)
    if (knife) shelf.push(knife)
    if (shelf.length === limit) break
  }
  return shelf
}

/** Every kind of entry that counts as done for one reminder. */
export const careTypesOf = (
  track: CareTrack,
  settings: MaintenanceReminderSettings,
) =>
  MAINTENANCE_TYPES.filter((type) => careTrackForType(type, settings) === track)

/** "Sep 10", with the year once it is long enough ago to be unclear. */
export function formatCareDay(day: string, today: string): string {
  const year =
    Math.abs(daysSinceCarry(day, today)) > 300 ? `, ${day.slice(0, 4)}` : ''
  return `${formatCarryDay(day)}${year}`
}

/** "84d overdue", "due today" or "in 12d" for a job's deadline. */
export function careDueText(dueInDays: number): string {
  if (dueInDays < 0) return `${-dueInDays}d overdue`
  return dueInDays === 0 ? 'due today' : `in ${dueInDays}d`
}

/** "due today" becomes "Due today". */
export const sentenceCase = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1)
