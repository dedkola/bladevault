import { describe, expect, it } from 'vitest'
import type { AuditLogEvent } from '@/lib/data'
import { buildKnifeRemovals, knifeRemovalHref } from '@/lib/knife-removals'

let nextId = 1

function event(
  type: AuditLogEvent['type'],
  source: string,
  occurredAt: string,
  changes: Array<[field: string, before: string, after: string]> = [],
  knifeId = 'steed',
): AuditLogEvent {
  return {
    id: nextId++,
    operationId: 'op',
    type,
    knifeId,
    subject: 'REMETTE · Steed',
    actor: 'You',
    source,
    summary: '',
    changes: changes.map(([field, before, after]) => ({
      field,
      before,
      after,
    })),
    occurredAt,
  }
}

const deleted = (
  occurredAt: string,
  changes: Array<[string, string, string]> = [],
) => event('deleted', 'Collection detail', occurredAt, changes)

describe('buildKnifeRemovals', () => {
  it('keeps the past of a knife that was planned, bought and deleted', () => {
    const [removal, ...rest] = buildKnifeRemovals([
      event('created', 'Manual entry', '2026-10-16T10:42:22.316Z'),
      event('updated', 'Notes', '2026-10-17T10:00:00.000Z'),
      event('updated', 'Wishlist', '2026-12-07T09:47:21.864Z', [
        ['Wishlist only', 'false', 'true'],
      ]),
      event('updated', 'Wishlist', '2026-12-23T12:23:46.908Z', [
        ['Wishlist only', 'true', 'false'],
        ['Added', '2026-10-16', '2026-12-23'],
      ]),
      deleted('2026-12-24T16:06:00.140Z'),
    ])
    expect(rest).toEqual([])
    expect(removal).toMatchObject({ brand: 'REMETTE', name: 'Steed' })
    expect(removal.activity).toEqual([
      // The purchase date, as the map showed it before the knife was deleted.
      {
        type: 'created',
        occurredAt: '2026-12-23T12:00:00.000Z',
        dateOnly: true,
      },
      { type: 'updated', occurredAt: '2026-12-07T09:47:21.864Z' },
      { type: 'updated', occurredAt: '2026-12-23T12:23:46.908Z' },
    ])
    expect(knifeRemovalHref(removal)).toBe(
      '/logs?knife=steed&at=2026-12-24T16%3A06%3A00.140Z',
    )
  })

  it('follows care that was logged, moved to another day or deleted', () => {
    const [removal] = buildKnifeRemovals([
      event('updated', 'Maintenance', '2026-12-05T08:00:00.000Z', [
        ['Maintenance date', 'Not logged', '2026-12-01'],
      ]),
      event('updated', 'MCP / add_maintenance_event', '2026-12-05T09:00:00Z', [
        ['Maintenance date', 'Not logged', '2026-12-02'],
      ]),
      event('updated', 'Maintenance', '2026-12-05T10:00:00.000Z', [
        ['Maintenance date', '2026-12-01', '2026-12-03'],
      ]),
      event('updated', 'Maintenance', '2026-12-05T11:00:00.000Z', [
        ['Notes', 'Not set', 'Oiled'],
      ]),
      event('deleted', 'Maintenance', '2026-12-05T12:00:00.000Z', [
        ['Maintenance date', '2026-12-02', 'Deleted'],
      ]),
      deleted('2026-12-06T08:00:00.000Z', [['Added', '2026-06-20', '']]),
    ])
    expect(removal.activity).toEqual([
      // Older than History, so the date comes from the deletion itself.
      {
        type: 'created',
        occurredAt: '2026-06-20T12:00:00.000Z',
        dateOnly: true,
      },
      {
        type: 'maintained',
        occurredAt: '2026-12-03T12:00:00.000Z',
        dateOnly: true,
      },
    ])
  })

  it('is not misled by custom fields named like its own', () => {
    const [removal] = buildKnifeRemovals([
      deleted('2026-12-06T08:00:00.000Z', [
        ['Added', '2026-06-20', ''],
        ['Wishlist only', 'true', ''],
        ['Added', '2020-01-01', ''],
      ]),
    ])
    expect(removal.activity).toMatchObject([
      { type: 'created', occurredAt: '2026-06-20T12:00:00.000Z' },
    ])
  })

  it('leaves out dropped plans and starts over when an id is reused', () => {
    const removals = buildKnifeRemovals([
      event('created', 'Manual entry', '2026-12-01T08:00:00.000Z'),
      event('updated', 'MCP / update_knife', '2026-12-02T08:00:00.000Z', [
        ['wishlistOnly', 'false', 'true'],
      ]),
      deleted('2026-12-03T08:00:00.000Z'),
      event('created', 'Manual entry', '2026-12-04T08:00:00.000Z'),
      deleted('2026-12-05T08:00:00.000Z', [
        ['Wishlist only', 'true', 'Deleted'],
      ]),
      event('created', 'Manual entry', '2026-12-06T08:00:00.000Z'),
      deleted('2026-12-07T08:00:00.000Z'),
      event('created', 'Manual entry', '2026-12-08T08:00:00.000Z'),
    ])
    expect(removals).toHaveLength(1)
    expect(removals[0].activity).toEqual([
      { type: 'created', occurredAt: '2026-12-06T08:00:00.000Z' },
    ])
  })
})
