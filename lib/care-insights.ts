import type { MaintenanceEvent, MaintenanceType } from '@/lib/data'
import {
  CARE_TRACKS,
  type CareTrack,
  type MaintenanceReminderSettings,
} from '@/lib/settings-shared'

/** Colour groups for care sessions on the timeline. */
export type CareSessionKind =
  'sharpening' | 'cleaning' | 'lubrication' | 'service' | 'other'

export const CARE_SESSION_KINDS: readonly CareSessionKind[] = [
  'sharpening',
  'cleaning',
  'lubrication',
  'service',
  'other',
]

/** Every entry logged on one knife on one local day. */
export type CareSession = {
  /** YYYY-MM-DD (local time). */
  day: string
  /** 0–1 across the timeline window. */
  position: number
  kinds: CareSessionKind[]
  types: MaintenanceType[]
  notes: string[]
  /** Sharpening details worth showing, such as "17°" or "1000 grit". */
  details: string[]
  /** The logged entries behind the session, in the order they happened. */
  entries: MaintenanceEvent[]
}

export type CareTimelineRow = {
  knifeId: string
  sessions: CareSession[]
  /** Latest session day, including any before the window. */
  lastDay: string
  daysSince: number
}

export type CareTimeline = {
  /** First day shown, YYYY-MM-DD: the 1st of the earliest month. */
  startDay: string
  today: string
  /** First of each month in the window, with its 0–1 position. */
  months: { day: string; position: number }[]
  /** Knives with a session in the window, most recently cared for first. */
  rows: CareTimelineRow[]
  kindCounts: Record<CareSessionKind, number>
}

const SESSION_TYPE_ORDER: readonly MaintenanceType[] = [
  'disassembly',
  'sharpening',
  'stropping',
  'cleaning',
  'lubrication',
  'reassembly',
  'hardware_replacement',
  'part_replacement',
  'other',
]

function pad(value: number) {
  return String(value).padStart(2, '0')
}

export function localDay(value: string): string | null {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return null
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function dayNumber(day: string): number {
  const [year, month, date] = day.split('-').map(Number)
  return Date.UTC(year, month - 1, date) / 86_400_000
}

/** The reminder kind an event counts toward, if any. */
export function careTrackForType(
  type: MaintenanceType,
  settings: Pick<MaintenanceReminderSettings, 'stroppingCountsAsSharpening'>,
): CareTrack | null {
  if ((CARE_TRACKS as readonly string[]).includes(type))
    return type as CareTrack
  if (type === 'stropping' && settings.stroppingCountsAsSharpening)
    return 'sharpening'
  return null
}

/** The timeline colour group an entry belongs to. */
export function careSessionKind(type: MaintenanceType): CareSessionKind {
  if (type === 'sharpening' || type === 'stropping') return 'sharpening'
  if (type === 'cleaning' || type === 'lubrication') return type
  if (type === 'other') return 'other'
  return 'service'
}

/** Days of empty space after today, so today's dots aren't cut off. */
const TIMELINE_TAIL_DAYS = 3

/**
 * Care sessions (same knife, same local day) per knife, from the month of the
 * first entry, and at most `maxMonths` months back.
 */
export function buildCareTimeline(
  events: readonly MaintenanceEvent[],
  now: Date,
  maxMonths = 6,
): CareTimeline {
  const today = localDay(now.toISOString()) ?? '1970-01-01'
  const sessions = new Map<string, Map<string, CareSession>>()
  const lastDayByKnife = new Map<string, string>()
  let firstDay: string | null = null
  for (const event of events) {
    const day = localDay(event.occurredAt)
    if (!day || day > today) continue
    const last = lastDayByKnife.get(event.knifeId)
    if (!last || day > last) lastDayByKnife.set(event.knifeId, day)
    let byDay = sessions.get(event.knifeId)
    if (!byDay) {
      byDay = new Map()
      sessions.set(event.knifeId, byDay)
    }
    let session = byDay.get(day)
    if (!session) {
      session = {
        day,
        position: 0,
        kinds: [],
        types: [],
        notes: [],
        details: [],
        entries: [],
      }
      byDay.set(day, session)
    }
    session.entries.push(event)
    const kind = careSessionKind(event.type)
    if (!session.kinds.includes(kind)) session.kinds.push(kind)
    if (!session.types.includes(event.type)) session.types.push(event.type)
    const note = event.notes.trim()
    if (note && !session.notes.includes(note)) session.notes.push(note)
    const angle = event.sharpeningDetails?.angle?.trim().replace(/°$/, '')
    const grit = event.sharpeningDetails?.grit?.trim()
    for (const detail of [angle && `${angle}°`, grit && `${grit} grit`])
      if (detail && !session.details.includes(detail))
        session.details.push(detail)
    if (!firstDay || day < firstDay) firstDay = day
  }

  const [year, month] = today.split('-').map(Number)
  const earliest = new Date(year, month - maxMonths, 1)
  const earliestDay = `${earliest.getFullYear()}-${pad(earliest.getMonth() + 1)}-01`
  const firstMonth = firstDay ? `${firstDay.slice(0, 7)}-01` : today
  const startDay = firstMonth > earliestDay ? firstMonth : earliestDay
  const start = dayNumber(startDay)
  const span = Math.max(1, dayNumber(today) + TIMELINE_TAIL_DAYS - start)
  const position = (day: string) => (dayNumber(day) - start) / span

  const months: CareTimeline['months'] = []
  for (
    let date = new Date(
      Number(startDay.slice(0, 4)),
      Number(startDay.slice(5, 7)) - 1,
      1,
    );
    ;
    date = new Date(date.getFullYear(), date.getMonth() + 1, 1)
  ) {
    const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-01`
    if (day > today) break
    months.push({ day, position: position(day) })
  }

  const kindCounts = Object.fromEntries(
    CARE_SESSION_KINDS.map((kind) => [kind, 0]),
  ) as Record<CareSessionKind, number>
  const rows: CareTimelineRow[] = []
  for (const [knifeId, byDay] of sessions) {
    const shown = [...byDay.values()]
      .filter((session) => session.day >= startDay)
      .sort((left, right) => left.day.localeCompare(right.day))
    if (!shown.length) continue
    for (const session of shown) {
      session.position = position(session.day)
      session.kinds.sort(
        (left, right) =>
          CARE_SESSION_KINDS.indexOf(left) - CARE_SESSION_KINDS.indexOf(right),
      )
      session.types.sort(
        (left, right) =>
          SESSION_TYPE_ORDER.indexOf(left) - SESSION_TYPE_ORDER.indexOf(right),
      )
      session.entries.sort(
        (left, right) =>
          left.occurredAt.localeCompare(right.occurredAt) || left.id - right.id,
      )
      for (const kind of session.kinds) kindCounts[kind] += 1
    }
    const lastDay = lastDayByKnife.get(knifeId) ?? shown.at(-1)!.day
    rows.push({
      knifeId,
      sessions: shown,
      lastDay,
      daysSince: dayNumber(today) - dayNumber(lastDay),
    })
  }
  rows.sort(
    (left, right) =>
      right.lastDay.localeCompare(left.lastDay) ||
      right.sessions.length - left.sessions.length,
  )

  return {
    startDay,
    today,
    months,
    rows,
    kindCounts,
  }
}
