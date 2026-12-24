import {
  isMaintenanceEvent,
  isNoteEvent,
  type AuditLogEvent,
  type AuditLogEventChange,
  type KnifeRemoval,
  type RemovedKnifeActivity,
} from '@/lib/data'

/** History source of a deleted knife; notes and maintenance have their own. */
export const KNIFE_DELETED_SOURCE = 'Collection detail'

/**
 * A deleted knife's record is gone, so its name and maker come from the
 * "Maker · Model" subject History kept.
 */
export function toKnifeRemoval(
  event: Pick<AuditLogEvent, 'id' | 'knifeId' | 'subject' | 'occurredAt'>,
  activity: RemovedKnifeActivity[] = [],
): KnifeRemoval {
  const separator = event.subject.indexOf(' · ')
  return {
    id: event.id,
    knifeId: event.knifeId,
    brand: separator < 0 ? '' : event.subject.slice(0, separator).trim(),
    name:
      separator < 0
        ? event.subject.trim()
        : event.subject.slice(separator + 3).trim(),
    occurredAt: event.occurredAt,
    activity,
  }
}

/**
 * What History kept of a deleted knife, as fields with a value in `before`.
 * Empty for other events and for knives deleted before details were kept.
 */
export function savedKnifeDetails(
  event: Pick<AuditLogEvent, 'type' | 'source' | 'changes'>,
): AuditLogEventChange[] {
  return event.type === 'deleted' && event.source === KNIFE_DELETED_SOURCE
    ? event.changes.filter(({ after }) => !after)
    : []
}

/** Where History shows what a deleted knife was; null without an entry id. */
export function knifeRemovalHref(removal: KnifeRemoval): string | null {
  if (!removal.knifeId) return null
  return `/logs?${new URLSearchParams({
    knife: removal.knifeId,
    at: removal.occurredAt,
  })}`
}

/** What History says about a knife up to the point being read. */
type KnifePast = {
  planned: boolean
  added: string | null
  edited: string[]
  /** Days only, which is all History keeps of when care was done. */
  maintained: string[]
}

function changeOf(event: AuditLogEvent, ...fields: string[]) {
  return event.changes.find(({ field }) => fields.includes(field))
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** A History value that is a YYYY-MM-DD day; null otherwise. */
function dayOf(value: string | undefined): string | null {
  return value && DAY.test(value) ? value : null
}

/** An event at a full timestamp, or at noon of a day like purchase dates. */
function activityAt(
  type: RemovedKnifeActivity['type'],
  when: string,
): RemovedKnifeActivity {
  return DAY.test(when)
    ? { type, occurredAt: `${when}T12:00:00.000Z`, dateOnly: true }
    : { type, occurredAt: when }
}

function emptyPast(): KnifePast {
  return { planned: false, added: null, edited: [], maintained: [] }
}

function followEvent(past: KnifePast, event: AuditLogEvent): void {
  if (isNoteEvent(event)) return
  if (isMaintenanceEvent(event)) {
    // Logged, moved to another day, or deleted.
    const date = changeOf(event, 'Maintenance date')
    const before = dayOf(date?.before)
    const after = dayOf(date?.after)
    const index = before ? past.maintained.indexOf(before) : -1
    if (index >= 0) past.maintained.splice(index, 1)
    if (after) past.maintained.push(after)
    return
  }
  if (event.type === 'created') {
    // A new record, whatever used the id before.
    Object.assign(past, emptyPast(), { added: event.occurredAt })
    return
  }
  if (event.type !== 'updated') return
  past.edited.push(event.occurredAt)
  const planned = changeOf(event, 'Wishlist only', 'wishlistOnly')
  if (planned) past.planned = planned.after === 'true'
  // Buying a planned knife moves its added date to the purchase.
  if (event.source === 'Wishlist')
    past.added = dayOf(changeOf(event, 'Added')?.after) ?? past.added
}

/**
 * Knives that left the collection, with what happened to them before, read
 * from their History in the order it was written. Dropping a planned purchase
 * takes nothing out of the collection, so those are left out.
 */
export function buildKnifeRemovals(events: AuditLogEvent[]): KnifeRemoval[] {
  const pasts = new Map<string, KnifePast>()
  const removals: KnifeRemoval[] = []
  for (const event of events) {
    if (!event.knifeId) continue
    const past = pasts.get(event.knifeId) ?? emptyPast()
    if (event.type !== 'deleted' || event.source !== KNIFE_DELETED_SOURCE) {
      followEvent(past, event)
      pasts.set(event.knifeId, past)
      continue
    }
    // A new knife may take the id over.
    pasts.delete(event.knifeId)
    // "Deleted" sets the marker apart from a custom field of the same name.
    const plan = event.changes.some(
      ({ field, after }) => field === 'Wishlist only' && after === 'Deleted',
    )
    if (past.planned || plan) continue
    // Knives older than History only have the date saved when they were deleted.
    const added = past.added ?? dayOf(changeOf(event, 'Added')?.before)
    removals.push(
      toKnifeRemoval(event, [
        ...(added ? [activityAt('created', added)] : []),
        ...past.edited.map((when) => activityAt('updated', when)),
        ...past.maintained.map((when) => activityAt('maintained', when)),
      ]),
    )
  }
  return removals
}
