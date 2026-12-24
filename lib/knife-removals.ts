import type { AuditLogEvent, KnifeRemoval } from '@/lib/data'

/** What a removal is read from: the History entry of a deleted knife. */
type RemovalSource = Pick<AuditLogEvent, 'id' | 'subject' | 'occurredAt'>

/**
 * A deleted knife's record is gone, so its name and maker come from the
 * "Maker · Model" subject History kept.
 */
export function toKnifeRemoval(event: RemovalSource): KnifeRemoval {
  const separator = event.subject.indexOf(' · ')
  return {
    id: event.id,
    brand: separator < 0 ? '' : event.subject.slice(0, separator).trim(),
    name:
      separator < 0
        ? event.subject.trim()
        : event.subject.slice(separator + 3).trim(),
    occurredAt: event.occurredAt,
  }
}
