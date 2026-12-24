import { withVaultWrite } from '@/lib/vault-access'
import {
  getScreenshotMetadata,
  isScreenshotDraft,
  promoteScreenshotDraft,
} from '@/lib/webpage-screenshot-store'
import {
  isWebpageScreenshot,
  screenshotsLast,
} from '@/lib/webpage-screenshot-shared'
import {
  resolveLocalImageDirectory,
  resolveLocalImagePath,
} from '@/lib/local-image-path'
import {
  getComparisons,
  mutateComparison,
  ensureLegacyComparison,
} from '@/lib/comparison-storage'
import { LEGACY_COMPARISON_ID } from '@/lib/comparisons'
import fs from 'fs/promises'
import { createReadStream } from 'fs'
import path from 'path'
import { randomUUID } from 'node:crypto'
import { Readable } from 'stream'
import {
  AuditLogEvent,
  AuditLogEventChange,
  Knife,
  KnifeActivityEvent,
  KnifeRemoval,
  KnifeNote,
  KnifeNoteInput,
  KnifeNoteUpdate,
  KnifeUpdates,
  MaintenanceEvent,
  MaintenanceEventInput,
  MaintenanceEventUpdate,
  MaintenanceType,
  isMaintenanceType,
  maintenanceTypeName,
} from '@/lib/data'
import { canCarry, type CarryChange, type CarryEntry } from '@/lib/carry'
import {
  normalizeKnifeTextFields,
  normalizeSingleLineText,
} from '@/lib/knife-text'
import {
  assertKnifeOwnership,
  assertPricePaidOwnership,
  WISHLIST_ONLY_DEFAULT_LANE,
} from '@/lib/ownership'
import type {
  KnifeCareStatus,
  MaintenanceLatestEntry,
} from '@/lib/maintenance-due'
import {
  applyCareNotificationAction,
  isCareTrack,
  reconcileCareNotifications,
  type CareNotification,
  type CareNotificationAction,
  type CareNotificationChanges,
} from '@/lib/care-notifications'
import { getLocalDb } from '@/lib/local-db'
import { buildKnifeRemovals, KNIFE_DELETED_SOURCE } from '@/lib/knife-removals'
import { clearDockerImageCache } from '@/lib/docker-image-cache'
import { fetchExternalUrl, validateExternalUrl } from '@/lib/url-validation'
import {
  type BulkKnifeUpdateItem,
  type CreateKnifeInput,
  type ImageData,
  type ImageStream,
  type KnifeCreateOptions,
  type KnifeMutationContext,
  type KnifeUpdateOptions,
  type MaintenanceEventOptions,
  type MarkKnifeBoughtInput,
  type Storage,
} from './types'

async function replaceImageFile(filePath: string, buffer: Buffer) {
  // Publish complete images atomically so a background snapshot never copies a
  // partially overwritten file. The private temporary name is ignored by backups.
  const temporaryPath = path.join(
    path.dirname(filePath),
    `._bladevault-image-${randomUUID()}.tmp`,
  )
  try {
    await fs.writeFile(temporaryPath, buffer, { flag: 'wx' })
    await fs.rename(temporaryPath, filePath)
  } finally {
    await fs.rm(temporaryPath, { force: true }).catch(() => {})
  }
}

function extensionFromMimeType(contentType: string): string {
  const type = contentType.split(';')[0].trim().toLowerCase()
  const map: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/avif': 'avif',
    'image/svg+xml': 'svg',
  }
  return map[type] ?? 'jpg'
}

function extensionFromUrl(url: string): string {
  try {
    const pathname = new URL(url).pathname
    const ext = path.extname(pathname).toLowerCase().replace('.', '')
    if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'svg'].includes(ext)) {
      return ext === 'jpeg' ? 'jpg' : ext
    }
  } catch {
    // ignore
  }
  return ''
}

function extensionFromDataUrl(dataUrl: string): string {
  const match = dataUrl.match(/^data:image\/([a-z0-9+]+);base64,/i)
  if (!match) return 'jpg'
  const subtype = match[1].toLowerCase()
  if (subtype === 'jpeg' || subtype === 'jpg') return 'jpg'
  if (['png', 'webp', 'gif', 'avif', 'svg'].includes(subtype)) return subtype
  return 'jpg'
}

export function rowToKnife(row: Record<string, unknown>): Knife {
  const addedAt = String(row.added_at)
  const images = (JSON.parse(String(row.images)) as string[] | null) ?? []

  return {
    id: String(row.id),
    name: String(row.name),
    brand: String(row.brand),
    bladeStyle: String(row.blade_style),
    handleMaterial: String(row.handle_material),
    images,
    webpageScreenshot: getScreenshotMetadata(images),
    specs:
      (JSON.parse(String(row.specs)) as Knife['specs'] | null) ??
      ({} as Knife['specs']),
    customFields:
      (JSON.parse(String(row.custom_fields)) as Knife['customFields'] | null) ??
      {},
    description: String(row.description),
    addedAt,
    updatedAt:
      typeof row.updated_at === 'string' && row.updated_at.trim()
        ? row.updated_at
        : addedAt,
    sourceUrl: String(row.source_url ?? ''),
    pinned: Boolean(row.pinned),
    sold: Boolean(row.sold),
    wishlistOnly: Boolean(row.wishlist_only),
  }
}

export function generateId(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 64) || `knife-${Date.now()}`
  )
}

/** Note photos must already be in the knife's gallery; duplicates are dropped. */
function requireGalleryImages(images: string[], gallery: string[]): string[] {
  const unique = Array.from(new Set(images))
  const missing = unique.find((image) => !gallery.includes(image))
  if (missing !== undefined)
    throw new Error('Note photos must belong to the knife gallery')
  return unique
}

export function getNextImageIndex(images: string[]): number {
  let maxIndex = -1
  for (const image of images) {
    try {
      const pathname =
        image.startsWith('http://') || image.startsWith('https://')
          ? new URL(image).pathname
          : image
      const filename = path.basename(pathname)
      const match = filename.match(/^image-(\d+)\./)
      if (match) {
        maxIndex = Math.max(maxIndex, parseInt(match[1], 10) - 1)
      }
    } catch {
      // ignore invalid paths/urls
    }
  }
  return maxIndex + 1
}

function getDb() {
  return getLocalDb()
}

const PRICE_MONITORING_KNIFE_TABLES = [
  'price_watch',
  'price_sources',
  'price_snapshots',
  'price_change_events',
  'stock_events',
  'price_notifications',
  'price_check_log',
  'price_discovery',
  'price_discovery_variants',
  'price_retry_tasks',
] as const

type CareNotificationRow = {
  id: number
  knife_id: string
  track: string
  last_at: string
  due_on: string
  level: string
  created_at: string
  updated_at: string
  read_at: string | null
  snoozed_until: string | null
  dismissed_at: string | null
  resolved_at: string | null
  resolution: string | null
}

function readCareNotifications(
  database: ReturnType<typeof getDb>,
): CareNotification[] {
  const rows = database
    .prepare('SELECT * FROM care_notifications ORDER BY id')
    .all() as CareNotificationRow[]
  return rows.flatMap((row) =>
    isCareTrack(row.track) &&
    (row.level === 'due-soon' || row.level === 'overdue')
      ? [
          {
            id: row.id,
            knifeId: row.knife_id,
            track: row.track,
            lastAt: row.last_at,
            dueOn: row.due_on,
            level: row.level,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            readAt: row.read_at,
            snoozedUntil: row.snoozed_until,
            dismissedAt: row.dismissed_at,
            resolvedAt: row.resolved_at,
            resolution:
              row.resolution === 'logged' || row.resolution === 'cleared'
                ? row.resolution
                : null,
          },
        ]
      : [],
  )
}

/** Must run inside a transaction. */
function writeCareNotificationChanges(
  database: ReturnType<typeof getDb>,
  changes: CareNotificationChanges,
) {
  const insert = database.prepare(
    `INSERT INTO care_notifications
       (knife_id, track, last_at, due_on, level, created_at, updated_at,
        read_at, snoozed_until, dismissed_at, resolved_at, resolution)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
     WHERE EXISTS (SELECT 1 FROM knives WHERE id = ?)
     ON CONFLICT (knife_id, track, last_at) DO NOTHING`,
  )
  const update = database.prepare(
    `UPDATE care_notifications
     SET due_on = ?, level = ?, updated_at = ?, read_at = ?, snoozed_until = ?,
         dismissed_at = ?, resolved_at = ?, resolution = ?
     WHERE id = ?`,
  )
  const remove = database.prepare('DELETE FROM care_notifications WHERE id = ?')
  for (const row of changes.create) {
    insert.run(
      row.knifeId,
      row.track,
      row.lastAt,
      row.dueOn,
      row.level,
      row.createdAt,
      row.updatedAt,
      row.readAt,
      row.snoozedUntil,
      row.dismissedAt,
      row.resolvedAt,
      row.resolution,
      row.knifeId,
    )
  }
  for (const row of changes.update) {
    update.run(
      row.dueOn,
      row.level,
      row.updatedAt,
      row.readAt,
      row.snoozedUntil,
      row.dismissedAt,
      row.resolvedAt,
      row.resolution,
      row.id,
    )
  }
  for (const id of changes.deleteIds) remove.run(id)
}

/** A purchase date as an ISO timestamp, or null when missing or invalid. */
function normalizePurchaseDate(value: string | undefined): string | null {
  const trimmed = value?.trim()
  if (!trimmed) return null
  const parsed = new Date(
    /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T12:00:00.000Z` : trimmed,
  )
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
}

function nextUpdatedAt(previous: string): string {
  const previousTime = Date.parse(previous)
  const nextTime = Number.isFinite(previousTime)
    ? Math.max(Date.now(), previousTime + 1)
    : Date.now()
  return new Date(nextTime).toISOString()
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** A History entry's changes, without any that are damaged. */
function readAuditChanges(value: string): AuditLogEventChange[] {
  try {
    const changes: unknown = JSON.parse(value)
    return Array.isArray(changes)
      ? changes.filter(
          (change) =>
            typeof change?.field === 'string' &&
            typeof change.before === 'string' &&
            typeof change.after === 'string',
        )
      : []
  } catch {
    return []
  }
}

type AuditLogRow = {
  id: number
  operation_id: string
  event_type: AuditLogEvent['type']
  knife_id: string | null
  subject: string
  actor: string
  source: string
  summary: string
  changes: string
  occurred_at: string
}

function formatKnifeSubject(knife: { brand: string; name: string }): string {
  return `${knife.brand} · ${knife.name}`
}

function generateOperationId(): string {
  return `op_${randomUUID()}`
}

function recordAuditEvent(
  database: ReturnType<typeof getLocalDb>,
  event: {
    operationId: string
    type: AuditLogEvent['type']
    knifeId: string | null
    subject: string
    actor: string
    source: string
    summary: string
    changes: AuditLogEventChange[]
    occurredAt: string
  },
) {
  database
    .prepare(
      `INSERT INTO audit_log
       (operation_id, event_type, knife_id, subject, actor, source, summary, changes, occurred_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      event.operationId,
      event.type,
      event.knifeId,
      event.subject,
      event.actor,
      event.source,
      event.summary,
      JSON.stringify(event.changes),
      event.occurredAt,
    )
}

function formatSharpeningDetails(
  details: MaintenanceEvent['sharpeningDetails'],
): string {
  if (!details) return 'Not set'

  const fields: Array<[string, string | number | undefined]> = [
    ['Grit', details.grit],
    ['Angle', details.angle],
    ['System', details.system],
    ['Passes', details.passes],
    ['Ceramic', details.ceramic],
    ['Strop', details.strop],
    ['Compound', details.compound],
    ['Notes', details.notes],
  ]
  const summary = fields
    .filter(([, value]) => value !== undefined && value !== '')
    .map(([label, value]) => `${label}: ${value}`)
    .join(' · ')
  return summary || 'Not set'
}

function getMaintenanceUpdateChanges(
  existing: MaintenanceEvent,
  updated: MaintenanceEvent,
): AuditLogEventChange[] {
  const changes: AuditLogEventChange[] = []
  const fields = [
    {
      field: 'Maintenance',
      before: maintenanceTypeName(existing.type),
      after: maintenanceTypeName(updated.type),
    },
    {
      field: 'Maintenance date',
      before: existing.occurredAt.slice(0, 10),
      after: updated.occurredAt.slice(0, 10),
    },
    {
      field: 'Notes',
      before: existing.notes || 'Not set',
      after: updated.notes || 'Not set',
    },
    {
      field: 'Sharpening details',
      before: formatSharpeningDetails(existing.sharpeningDetails),
      after: formatSharpeningDetails(updated.sharpeningDetails),
    },
  ]

  for (const change of fields) {
    if (change.before !== change.after) changes.push(change)
  }
  return changes
}

/**
 * The short record History keeps of a deleted knife, so it can still be
 * recognized: specs, own fields, source link and dates. Photos, screenshots,
 * the description, notes and prices are not kept.
 */
function describeDeletedKnife(
  knife: Knife,
  carried: { days: number; last: string | null },
): AuditLogEventChange[] {
  const saved = computeUpdateChanges(knife, {
    ...knife,
    bladeStyle: '',
    handleMaterial: '',
    sourceUrl: '',
    sold: false,
    specs: {
      weight: '',
      overallLength: '',
      bladeLength: '',
      country: '',
      price: knife.specs.price,
      pricePaid: knife.specs.pricePaid,
    },
    customFields: {},
  })
  return [
    { field: 'Record', before: formatKnifeSubject(knife), after: 'Deleted' },
    // Tells a dropped plan from a knife that left the collection.
    ...(knife.wishlistOnly
      ? [{ field: 'Wishlist only', before: 'true', after: 'Deleted' }]
      : []),
    // Before the custom fields, which may use the same name.
    { field: 'Added', before: knife.addedAt.slice(0, 10), after: '' },
    ...saved.map((change) => ({ ...change, after: '' })),
    ...(carried.last
      ? [
          { field: 'Days carried', before: String(carried.days), after: '' },
          { field: 'Last carried', before: carried.last, after: '' },
        ]
      : []),
  ]
}

function computeUpdateChanges(
  existing: Knife,
  updated: Knife,
): AuditLogEventChange[] {
  const changes: AuditLogEventChange[] = []
  const fields: Array<{ path: keyof Knife; label: string }> = [
    { path: 'name', label: 'Model' },
    { path: 'brand', label: 'Brand / Maker' },
    { path: 'bladeStyle', label: 'Blade Style' },
    { path: 'handleMaterial', label: 'Handle Material' },
    { path: 'description', label: 'Description' },
    { path: 'sourceUrl', label: 'Source URL' },
  ]

  for (const { path: field, label } of fields) {
    const before = String(existing[field] ?? '')
    const after = String(updated[field] ?? '')
    if (before !== after) {
      changes.push({ field: label, before, after })
    }
  }

  if (existing.pinned !== updated.pinned) {
    changes.push({
      field: 'Pinned',
      before: String(existing.pinned),
      after: String(updated.pinned),
    })
  }

  if (existing.sold !== updated.sold) {
    changes.push({
      field: 'Sold',
      before: String(existing.sold),
      after: String(updated.sold),
    })
  }

  if (existing.wishlistOnly !== updated.wishlistOnly) {
    changes.push({
      field: 'Wishlist only',
      before: String(existing.wishlistOnly),
      after: String(updated.wishlistOnly),
    })
  }

  const specFields: Array<{ path: keyof Knife['specs']; label: string }> = [
    { path: 'weight', label: 'Weight' },
    { path: 'overallLength', label: 'Overall Length' },
    { path: 'bladeLength', label: 'Blade Length' },
    { path: 'bladeThickness', label: 'Blade Thickness' },
    { path: 'bladeCoating', label: 'Blade Coating / Finish' },
    { path: 'bladeMaterial', label: 'Blade Material' },
    { path: 'lockingMechanism', label: 'Locking Mechanism' },
    { path: 'designer', label: 'Designer' },
    { path: 'modelNumber', label: 'Model Number' },
    { path: 'handleLength', label: 'Handle Length' },
    { path: 'hardness', label: 'Hardness' },
    { path: 'price', label: 'Price' },
    { path: 'pricePaid', label: 'Price paid' },
    { path: 'country', label: 'Country' },
  ]

  for (const { path: field, label } of specFields) {
    const before = String(existing.specs[field] ?? '')
    const after = String(updated.specs[field] ?? '')
    if (before !== after) {
      changes.push({ field: label, before, after })
    }
  }

  const allCustomFieldKeys = new Set([
    ...Object.keys(existing.customFields),
    ...Object.keys(updated.customFields),
  ])
  for (const key of allCustomFieldKeys) {
    const before = String(existing.customFields[key] ?? '')
    const after = String(updated.customFields[key] ?? '')
    if (before !== after) {
      changes.push({ field: key, before, after })
    }
  }

  if (existing.images.length !== updated.images.length) {
    changes.push({
      field: 'Images',
      before: `${existing.images.length}`,
      after: `${updated.images.length}`,
    })
  }

  return changes
}

/**
 * Sets the planned-purchase flag of Wishlist knives inside the caller's
 * transaction: a knife added to the Wishlist becomes a planned purchase,
 * and undoing that add puts it back in the collection. Sold knives and
 * knives already in that state are left alone, and so is a knife whose
 * `updatedAt` no longer matches `expectedUpdatedAt` (changed since). Returns
 * each changed knife with its new `updatedAt`.
 */
export function setWishlistKnivesPlanned(
  database: ReturnType<typeof getLocalDb>,
  ids: readonly string[],
  planned: boolean,
  expectedUpdatedAt?: ReadonlyMap<string, string>,
): Array<{ knifeId: string; updatedAt: string }> {
  const select = database.prepare('SELECT * FROM knives WHERE id = ?')
  const update = database.prepare(
    'UPDATE knives SET wishlist_only = ?, updated_at = ? WHERE id = ?',
  )
  const activity = database.prepare(
    `INSERT INTO knife_activity (knife_id, event_type, occurred_at)
     VALUES (?, 'updated', ?)`,
  )
  const operationId = generateOperationId()
  const changed: Array<{ knifeId: string; updatedAt: string }> = []
  for (const id of new Set(ids)) {
    const row = select.get(id) as Record<string, unknown> | undefined
    if (!row) continue
    const existing = rowToKnife(row)
    if (existing.sold || existing.wishlistOnly === planned) continue
    const expected = expectedUpdatedAt?.get(id)
    if (expectedUpdatedAt && expected !== existing.updatedAt) continue
    const updated: Knife = {
      ...existing,
      wishlistOnly: planned,
      updatedAt: nextUpdatedAt(existing.updatedAt),
    }
    update.run(planned ? 1 : 0, updated.updatedAt, id)
    activity.run(id, updated.updatedAt)
    recordAuditEvent(database, {
      operationId,
      type: 'updated',
      knifeId: id,
      subject: formatKnifeSubject(updated),
      actor: 'You',
      source: 'Wishlist',
      summary: planned
        ? 'Added to the Wishlist as a planned purchase.'
        : 'Put back in the collection.',
      changes: computeUpdateChanges(existing, updated),
      occurredAt: updated.updatedAt,
    })
    changed.push({ knifeId: id, updatedAt: updated.updatedAt })
  }
  return changed
}

/**
 * Keeps a wishlist-only knife on the Wishlist, so it can always be found
 * even when the Collection hides planned purchases. Runs inside the write's
 * transaction; a knife already on the Wishlist keeps its lane and place.
 */
function keepWishlistOnlyOnWishlist(
  database: ReturnType<typeof getDb>,
  knife: Pick<Knife, 'id' | 'wishlistOnly'>,
  now: string,
): void {
  if (!knife.wishlistOnly) return
  database
    .prepare(
      `INSERT INTO wishlist_items (knife_id, lane, position, added_at, updated_at)
       SELECT ?, ?, COALESCE((SELECT MAX(position) + 1 FROM wishlist_items WHERE lane = ?), 0), ?, ?
       WHERE NOT EXISTS (SELECT 1 FROM wishlist_items WHERE knife_id = ?)`,
    )
    .run(
      knife.id,
      WISHLIST_ONLY_DEFAULT_LANE,
      WISHLIST_ONLY_DEFAULT_LANE,
      now,
      now,
      knife.id,
    )
}

function recordMutation(
  database: ReturnType<typeof getLocalDb>,
  knifeId: string,
  occurredAt: string,
  mutation: KnifeMutationContext | undefined,
) {
  if (!mutation || mutation.changes.length === 0) return

  database
    .prepare(
      `INSERT INTO knife_change_log
       (operation_id, knife_id, source, transport, changes, occurred_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(
      mutation.operationId,
      knifeId,
      mutation.source,
      mutation.transport,
      JSON.stringify(mutation.changes),
      occurredAt,
    )
}

export class LocalStorage implements Storage {
  async getAllKnives(): Promise<Knife[]> {
    const rows = getDb()
      .prepare('SELECT * FROM knives ORDER BY added_at DESC')
      .all()
    return rows.map((row) => rowToKnife(row as Record<string, unknown>))
  }

  async getKnifeActivity(): Promise<KnifeActivityEvent[]> {
    const rows = getDb()
      .prepare(
        `SELECT knife_id, event_type, occurred_at
         FROM (
           SELECT id, 0 AS source_order, knife_id, event_type, occurred_at
           FROM knife_activity
           UNION ALL
           SELECT id, 1 AS source_order, knife_id, 'maintained' AS event_type, occurred_at
           FROM maintenance_events
         )
         ORDER BY occurred_at ASC, source_order ASC, id ASC`,
      )
      .all() as Array<{
      id: number
      knife_id: string
      event_type: KnifeActivityEvent['type']
      occurred_at: string
    }>

    return rows.map((row) => ({
      knifeId: row.knife_id,
      type: row.event_type,
      occurredAt: row.occurred_at,
    }))
  }

  async getKnifeRemovals(): Promise<KnifeRemoval[]> {
    // Deleting a knife deletes its activity, but its History stays.
    const rows = getDb()
      .prepare(
        `SELECT id, operation_id, event_type, knife_id, subject, actor, source, summary, changes, occurred_at
         FROM audit_log
         WHERE knife_id IN (
           SELECT knife_id FROM audit_log
           WHERE event_type = 'deleted' AND source = ?
         )
         ORDER BY id ASC`,
      )
      .all(KNIFE_DELETED_SOURCE) as AuditLogRow[]
    return buildKnifeRemovals(
      rows.map((row) => ({
        id: row.id,
        operationId: row.operation_id,
        type: row.event_type,
        knifeId: row.knife_id,
        subject: row.subject,
        actor: row.actor,
        source: row.source,
        summary: row.summary,
        changes: readAuditChanges(row.changes),
        occurredAt: row.occurred_at,
      })),
    )
  }

  async getMaintenanceLatest(): Promise<MaintenanceLatestEntry[]> {
    const rows = getDb()
      .prepare(
        `SELECT knife_id, type, MAX(occurred_at) AS last_at
         FROM maintenance_events
         GROUP BY knife_id, type`,
      )
      .all() as Array<{ knife_id: string; type: string; last_at: string }>
    return rows
      .filter((row) => isMaintenanceType(row.type))
      .map((row) => ({
        knifeId: row.knife_id,
        type: row.type as MaintenanceType,
        lastAt: row.last_at,
      }))
  }

  async getCarryDays(): Promise<CarryEntry[]> {
    return getDb()
      .prepare(
        `SELECT knife_id AS knifeId, day
         FROM carry_days
         ORDER BY day ASC, created_at ASC, knife_id ASC`,
      )
      .all() as CarryEntry[]
  }

  async setCarryDay({ knifeId, day, carried }: CarryChange): Promise<void> {
    return withVaultWrite(async () => {
      const knife = await this.getKnifeById(knifeId)
      if (!knife) throw new Error(`Knife with id "${knifeId}" not found`)

      if (!carried) {
        getDb()
          .prepare('DELETE FROM carry_days WHERE knife_id = ? AND day = ?')
          .run(knifeId, day)
        return
      }
      if (!canCarry(knife))
        throw new Error('Only a knife you own can be logged as carried')
      getDb()
        .prepare(
          `INSERT INTO carry_days (knife_id, day, created_at)
           VALUES (?, ?, ?)
           ON CONFLICT (knife_id, day) DO NOTHING`,
        )
        .run(knifeId, day, new Date().toISOString())
    })
  }

  async getCareNotifications(): Promise<CareNotification[]> {
    return readCareNotifications(getDb())
  }

  async syncCareNotifications(
    statuses: ReadonlyMap<string, KnifeCareStatus>,
    now: Date,
  ): Promise<CareNotification[]> {
    const database = getDb()
    const changes = reconcileCareNotifications(
      readCareNotifications(database),
      statuses,
      now,
    )
    if (
      changes.create.length === 0 &&
      changes.update.length === 0 &&
      changes.deleteIds.length === 0
    ) {
      return readCareNotifications(database)
    }
    return withVaultWrite(async () => {
      // Re-plan inside the write so a concurrent request cannot be overwritten.
      database.transaction(() => {
        writeCareNotificationChanges(
          database,
          reconcileCareNotifications(
            readCareNotifications(database),
            statuses,
            now,
          ),
        )
      })()
      return readCareNotifications(database)
    })
  }

  async updateCareNotifications(
    action: CareNotificationAction,
    now: Date,
  ): Promise<CareNotification[]> {
    return withVaultWrite(async () => {
      const database = getDb()
      database.transaction(() => {
        const changed = applyCareNotificationAction(
          readCareNotifications(database),
          action,
          now,
        )
        writeCareNotificationChanges(database, {
          create: [],
          update: changed,
          deleteIds: [],
        })
      })()
      return readCareNotifications(database)
    })
  }

  async getAuditLog(): Promise<AuditLogEvent[]> {
    const rows = getDb()
      .prepare(
        `SELECT id, operation_id, event_type, knife_id, subject, actor, source, summary, changes, occurred_at
         FROM audit_log
         ORDER BY occurred_at DESC, id DESC`,
      )
      .all() as AuditLogRow[]

    return rows.map((row) => ({
      id: row.id,
      operationId: row.operation_id,
      type: row.event_type,
      knifeId: row.knife_id,
      subject: row.subject,
      actor: row.actor,
      source: row.source,
      summary: row.summary,
      changes: (JSON.parse(row.changes) as AuditLogEventChange[]) ?? [],
      occurredAt: row.occurred_at,
    }))
  }

  async getKnifeById(id: string): Promise<Knife | undefined> {
    const row = getDb().prepare('SELECT * FROM knives WHERE id = ?').get(id)
    return row ? rowToKnife(row as Record<string, unknown>) : undefined
  }

  async ensureUniqueId(id: string): Promise<string> {
    const rows = getDb()
      .prepare('SELECT id FROM knives WHERE id = ? OR id LIKE ?')
      .all(id, `${id}-%`) as Array<{ id: string }>

    if (rows.length === 0) return id
    if (!rows.some((row) => row.id === id)) return id
    const suffixPattern = new RegExp(`^${escapeRegExp(id)}-(\\d+)$`)
    const usedSuffixes = new Set<number>()
    for (const row of rows) {
      const match = row.id.match(suffixPattern)
      if (match) {
        usedSuffixes.add(Number.parseInt(match[1], 10))
      }
    }

    let counter = 2
    while (usedSuffixes.has(counter)) {
      counter += 1
    }
    return `${id}-${counter}`
  }

  async downloadImage(
    url: string,
    knifeId: string,
    index: number,
  ): Promise<string> {
    return withVaultWrite(async () => {
      const validation = await validateExternalUrl(url)
      if (!validation.ok) {
        throw new Error(validation.reason)
      }

      const response = await fetchExternalUrl(validation.url, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
          Accept: 'image/webp,image/apng,image/*,*/*;q=0.8',
          Referer: validation.url.href,
        },
      })

      if (!response.ok) {
        throw new Error(
          `Failed to download image: ${response.status} ${response.statusText}`,
        )
      }

      const contentType = response.headers.get('content-type') ?? ''
      const arrayBuffer = await response.arrayBuffer()
      const buffer = Buffer.from(arrayBuffer)

      let ext =
        extensionFromUrl(validation.url.href) ||
        extensionFromMimeType(contentType)
      if (ext === 'svg' && contentType && !contentType.includes('svg')) {
        ext = extensionFromMimeType(contentType)
      }

      const dir = resolveLocalImageDirectory(knifeId)
      await fs.mkdir(dir, { recursive: true })

      const filename = `image-${String(index + 1).padStart(2, '0')}.${ext}`
      const filePath = resolveLocalImagePath(`${knifeId}/${filename}`)
      await clearDockerImageCache()
      await replaceImageFile(filePath, buffer)

      return `${knifeId}/${filename}`
    })
  }

  async saveDataUrl(
    dataUrl: string,
    knifeId: string,
    index: number,
  ): Promise<string> {
    return withVaultWrite(async () => {
      const match = dataUrl.match(/^data:image\/([a-z0-9+]+);base64,/i)
      if (!match) {
        throw new Error('Invalid image data URL')
      }

      const base64 = dataUrl.slice(match[0].length)
      const buffer = Buffer.from(base64, 'base64')
      const ext = extensionFromDataUrl(dataUrl)

      const dir = resolveLocalImageDirectory(knifeId)
      await fs.mkdir(dir, { recursive: true })

      const filename = `image-${String(index + 1).padStart(2, '0')}.${ext}`
      const filePath = resolveLocalImagePath(`${knifeId}/${filename}`)
      await clearDockerImageCache()
      await replaceImageFile(filePath, buffer)

      return `${knifeId}/${filename}`
    })
  }

  async createKnife(
    input: CreateKnifeInput,
    options: KnifeCreateOptions = {},
  ): Promise<Knife> {
    return withVaultWrite(async () => {
      const normalizedInput = normalizeKnifeTextFields(input)
      assertKnifeOwnership({
        sold: normalizedInput.sold ?? false,
        wishlistOnly: normalizedInput.wishlistOnly ?? false,
      })
      const id = await this.ensureUniqueId(generateId(normalizedInput.name))
      const addedAt = new Date().toISOString()
      const updatedAt = addedAt

      if (normalizedInput.imageUrls.filter(isWebpageScreenshot).length > 1)
        throw new Error('Only one webpage screenshot can be saved per item.')
      const orderedImages = screenshotsLast(normalizedInput.imageUrls)
      const imagePaths: string[] = []
      for (let i = 0; i < normalizedInput.imageUrls.length; i++) {
        try {
          const src = orderedImages[i]
          let relativePath: string
          if (isScreenshotDraft(src)) {
            relativePath = await promoteScreenshotDraft(src, id)
          } else if (src.startsWith('data:image')) {
            relativePath = await this.saveDataUrl(src, id, i)
          } else {
            relativePath = await this.downloadImage(src, id, i)
          }
          imagePaths.push(relativePath)
        } catch (error) {
          if (
            isScreenshotDraft(orderedImages[i]) ||
            orderedImages[i].startsWith('data:image')
          )
            throw error
          // Skip product images that fail to download.
        }
      }

      const customFields: Knife['customFields'] = Object.fromEntries(
        Object.entries(normalizedInput.customFields ?? {}).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string',
        ),
      )

      const newKnife: Knife = {
        id,
        name: normalizedInput.name,
        brand: normalizedInput.brand,
        bladeStyle: normalizedInput.bladeStyle,
        handleMaterial: normalizedInput.handleMaterial,
        images: imagePaths,
        webpageScreenshot: getScreenshotMetadata(imagePaths),
        specs: normalizedInput.specs,
        customFields,
        description: normalizedInput.description,
        addedAt,
        updatedAt,
        sourceUrl: normalizedInput.sourceUrl ?? '',
        pinned: normalizedInput.pinned ?? false,
        sold: normalizedInput.sold ?? false,
        wishlistOnly: normalizedInput.wishlistOnly ?? false,
      }

      const database = getDb()
      const create = database.transaction(() => {
        database
          .prepare(
            `INSERT INTO knives (id, name, brand, steel, blade_style, handle_material, images, specs, custom_fields, description, added_at, updated_at, source_url, pinned, sold, wishlist_only)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            newKnife.id,
            newKnife.name,
            newKnife.brand,
            '',
            newKnife.bladeStyle,
            newKnife.handleMaterial,
            JSON.stringify(newKnife.images),
            JSON.stringify(newKnife.specs),
            JSON.stringify(newKnife.customFields),
            newKnife.description,
            newKnife.addedAt,
            newKnife.updatedAt,
            newKnife.sourceUrl,
            newKnife.pinned ? 1 : 0,
            newKnife.sold ? 1 : 0,
            newKnife.wishlistOnly ? 1 : 0,
          )
        keepWishlistOnlyOnWishlist(database, newKnife, newKnife.addedAt)
        database
          .prepare(
            `INSERT INTO knife_activity (knife_id, event_type, occurred_at)
           VALUES (?, 'created', ?)`,
          )
          .run(newKnife.id, newKnife.addedAt)
        const mcp = options.mutation
        if (mcp) {
          recordMutation(database, newKnife.id, newKnife.addedAt, {
            ...mcp,
            changes: [
              { field: 'record', previousValue: '', value: 'created' },
              {
                field: 'images',
                previousValue: '0',
                value: String(imagePaths.length),
              },
            ],
          })
        }
        recordAuditEvent(database, {
          operationId: mcp?.operationId ?? generateOperationId(),
          type: 'created',
          knifeId: newKnife.id,
          subject: formatKnifeSubject(newKnife),
          actor: mcp ? 'MCP client' : 'You',
          source: mcp ? `MCP / ${mcp.tool ?? 'add_knife'}` : 'Manual entry',
          summary: mcp
            ? (mcp.summary ?? 'Created a new record via MCP.')
            : 'Created a new record with images and source URL.',
          changes: [
            { field: 'Record', before: 'Does not exist', after: 'Created' },
            {
              field: 'Images',
              before: '0',
              after: `${imagePaths.length} downloaded`,
            },
          ],
          occurredAt: newKnife.addedAt,
        })
      })
      create()

      return newKnife
    })
  }

  async updateKnife(
    id: string,
    updates: KnifeUpdates,
    options: KnifeUpdateOptions = {},
  ): Promise<Knife> {
    return withVaultWrite(async () => {
      const existing = await this.getKnifeById(id)
      if (!existing) {
        throw new Error(`Knife with id "${id}" not found`)
      }
      if (
        options.expectedUpdatedAt &&
        options.expectedUpdatedAt !== existing.updatedAt
      ) {
        throw new Error(
          `Knife "${id}" changed after it was read; fetch it again before updating`,
        )
      }

      const normalizedUpdates = normalizeKnifeTextFields(updates)
      assertKnifeOwnership({
        sold: normalizedUpdates.sold ?? existing.sold,
        wishlistOnly: normalizedUpdates.wishlistOnly ?? existing.wishlistOnly,
      })
      if (normalizedUpdates.specs?.pricePaid !== existing.specs.pricePaid)
        assertPricePaidOwnership({
          wishlistOnly: normalizedUpdates.wishlistOnly ?? existing.wishlistOnly,
          pricePaid: normalizedUpdates.specs?.pricePaid,
        })

      const incomingImages = normalizedUpdates.images ?? existing.images
      if (incomingImages.filter(isWebpageScreenshot).length > 1)
        throw new Error('Only one webpage screenshot can be saved per item.')
      const existingExternalUrls = new Set(
        existing.images.filter(
          (src) => src.startsWith('http://') || src.startsWith('https://'),
        ),
      )

      let nextIndex = getNextImageIndex(existing.images)
      const processedImages: string[] = []

      for (const src of screenshotsLast(incomingImages)) {
        if (isScreenshotDraft(src)) {
          processedImages.push(await promoteScreenshotDraft(src, id))
          continue
        }
        if (src.startsWith('data:image')) {
          const relativePath = await this.saveDataUrl(src, id, nextIndex)
          processedImages.push(relativePath)
          nextIndex += 1
        } else if (src.startsWith('http://') || src.startsWith('https://')) {
          if (existingExternalUrls.has(src)) {
            processedImages.push(src)
          } else {
            try {
              const relativePath = await this.downloadImage(src, id, nextIndex)
              processedImages.push(relativePath)
              nextIndex += 1
            } catch {
              // Skip images that fail to download.
            }
          }
        } else {
          resolveLocalImagePath(src)
          processedImages.push(src)
        }
      }

      const updatedAt = nextUpdatedAt(existing.updatedAt)
      const updated: Knife = {
        ...existing,
        name: normalizedUpdates.name ?? existing.name,
        brand: normalizedUpdates.brand ?? existing.brand,
        bladeStyle: normalizedUpdates.bladeStyle ?? existing.bladeStyle,
        handleMaterial:
          normalizedUpdates.handleMaterial ?? existing.handleMaterial,
        description: normalizedUpdates.description ?? existing.description,
        sourceUrl: normalizedUpdates.sourceUrl ?? existing.sourceUrl,
        images: processedImages,
        webpageScreenshot: getScreenshotMetadata(processedImages),
        pinned: normalizedUpdates.pinned ?? existing.pinned,
        sold: normalizedUpdates.sold ?? existing.sold,
        wishlistOnly: normalizedUpdates.wishlistOnly ?? existing.wishlistOnly,
        updatedAt,
        specs: {
          ...existing.specs,
          ...(normalizedUpdates.specs ?? {}),
        },
        customFields: Object.fromEntries(
          Object.entries({
            ...existing.customFields,
            ...normalizedUpdates.customFields,
          }).filter(
            (entry): entry is [string, string] => typeof entry[1] === 'string',
          ),
        ),
      }

      const database = getDb()
      const update = database.transaction(() => {
        const updateStatement = database.prepare(
          `UPDATE knives
         SET name = ?, brand = ?, steel = ?, blade_style = ?, handle_material = ?, images = ?, specs = ?, custom_fields = ?, description = ?, updated_at = ?, source_url = ?, pinned = ?, sold = ?, wishlist_only = ?
         WHERE id = ?${options.expectedUpdatedAt ? ' AND updated_at = ?' : ''}`,
        )
        const parameters = [
          updated.name,
          updated.brand,
          '',
          updated.bladeStyle,
          updated.handleMaterial,
          JSON.stringify(updated.images),
          JSON.stringify(updated.specs),
          JSON.stringify(updated.customFields),
          updated.description,
          updated.updatedAt,
          updated.sourceUrl,
          updated.pinned ? 1 : 0,
          updated.sold ? 1 : 0,
          updated.wishlistOnly ? 1 : 0,
          id,
          ...(options.expectedUpdatedAt ? [existing.updatedAt] : []),
        ]
        const result = updateStatement.run(...parameters)
        if (result.changes !== 1) {
          throw new Error(
            `Knife "${id}" changed after it was read; fetch it again before updating`,
          )
        }
        database
          .prepare(
            `INSERT INTO knife_activity (knife_id, event_type, occurred_at)
           VALUES (?, 'updated', ?)`,
          )
          .run(id, updated.updatedAt)
        keepWishlistOnlyOnWishlist(database, updated, updated.updatedAt)
        recordMutation(database, id, updated.updatedAt, options.mutation)

        const mutation = options.mutation
        const mutationChanges = mutation?.changes ?? []
        if (mutation && mutationChanges.length > 0) {
          recordAuditEvent(database, {
            operationId: mutation.operationId,
            type: 'updated',
            knifeId: id,
            subject: formatKnifeSubject(updated),
            actor: 'MCP client',
            source: `MCP / ${mutation.tool ?? 'update_knife'}`,
            summary: mutation.summary ?? 'Applied metadata update via MCP.',
            changes: mutationChanges.map((change) => ({
              field: change.field,
              before: String(change.previousValue),
              after: String(change.value),
            })),
            occurredAt: updated.updatedAt,
          })
        } else {
          const manualChanges = computeUpdateChanges(existing, updated)
          if (manualChanges.length > 0) {
            recordAuditEvent(database, {
              operationId: generateOperationId(),
              type: 'updated',
              knifeId: id,
              subject: formatKnifeSubject(updated),
              actor: 'You',
              source: 'Manual entry',
              summary: 'Updated record fields.',
              changes: manualChanges,
              occurredAt: updated.updatedAt,
            })
          }
        }
      })
      update()

      for (const img of existing.images) {
        if (
          !processedImages.includes(img) &&
          !img.startsWith('http://') &&
          !img.startsWith('https://')
        ) {
          try {
            await fs.unlink(resolveLocalImagePath(img))
            getDb()
              .prepare('DELETE FROM webpage_screenshots WHERE path = ?')
              .run(img)
          } catch {
            // ignore cleanup errors
          }
        }
      }

      return updated
    })
  }

  async bulkUpdateKnives(
    ids: string[],
    updates: KnifeUpdates,
    expectedUpdatedAt?: Record<string, string>,
  ): Promise<Knife[]> {
    return withVaultWrite(async () => {
      const uniqueIds = Array.from(new Set(ids))
      if (uniqueIds.length === 0) return []

      const database = getDb()
      const selectStatement = database.prepare(
        'SELECT * FROM knives WHERE id = ?',
      )
      const rows = uniqueIds
        .map(
          (id) =>
            selectStatement.get(id) as Record<string, unknown> | undefined,
        )
        .filter((row): row is Record<string, unknown> => Boolean(row))

      if (rows.length !== uniqueIds.length) {
        throw new Error('One or more selected knives could not be found')
      }

      const normalizedUpdates = normalizeKnifeTextFields(updates)
      const updateStatement = database.prepare(
        `UPDATE knives
       SET name = ?, brand = ?, steel = ?, blade_style = ?, handle_material = ?, images = ?, specs = ?, custom_fields = ?, description = ?, updated_at = ?, source_url = ?, pinned = ?, sold = ?, wishlist_only = ?
       WHERE id = ?`,
      )
      const activityStatement = database.prepare(
        `INSERT INTO knife_activity (knife_id, event_type, occurred_at)
       VALUES (?, 'updated', ?)`,
      )

      const updateAll = database.transaction(() =>
        uniqueIds.map((id) => {
          // Re-read inside the transaction so a reviewed preview cannot overwrite
          // a record changed in another tab or by an MCP client.
          const row = selectStatement.get(id) as
            Record<string, unknown> | undefined
          const existing = row ? rowToKnife(row) : undefined
          if (!existing) {
            throw new Error(`Knife with id "${id}" not found`)
          }
          if (
            expectedUpdatedAt &&
            existing.updatedAt !== expectedUpdatedAt[id]
          ) {
            throw new Error(
              'The collection changed after this review. Reload and review it again before saving.',
            )
          }

          const updated: Knife = {
            ...existing,
            name: normalizedUpdates.name ?? existing.name,
            brand: normalizedUpdates.brand ?? existing.brand,
            bladeStyle: normalizedUpdates.bladeStyle ?? existing.bladeStyle,
            handleMaterial:
              normalizedUpdates.handleMaterial ?? existing.handleMaterial,
            description: normalizedUpdates.description ?? existing.description,
            sourceUrl: normalizedUpdates.sourceUrl ?? existing.sourceUrl,
            images: screenshotsLast(
              normalizedUpdates.images ?? existing.images,
            ),
            pinned: normalizedUpdates.pinned ?? existing.pinned,
            sold: normalizedUpdates.sold ?? existing.sold,
            wishlistOnly:
              normalizedUpdates.wishlistOnly ?? existing.wishlistOnly,
            updatedAt: nextUpdatedAt(existing.updatedAt),
            specs: {
              ...existing.specs,
              ...(normalizedUpdates.specs ?? {}),
            },
            customFields: Object.fromEntries(
              Object.entries({
                ...existing.customFields,
                ...normalizedUpdates.customFields,
              }).filter(
                (entry): entry is [string, string] =>
                  typeof entry[1] === 'string',
              ),
            ),
          }

          assertKnifeOwnership(updated)
          updateStatement.run(
            updated.name,
            updated.brand,
            '',
            updated.bladeStyle,
            updated.handleMaterial,
            JSON.stringify(updated.images),
            JSON.stringify(updated.specs),
            JSON.stringify(updated.customFields),
            updated.description,
            updated.updatedAt,
            updated.sourceUrl,
            updated.pinned ? 1 : 0,
            updated.sold ? 1 : 0,
            updated.wishlistOnly ? 1 : 0,
            id,
          )
          activityStatement.run(id, updated.updatedAt)
          keepWishlistOnlyOnWishlist(database, updated, updated.updatedAt)
          const changes = computeUpdateChanges(existing, updated)
          if (changes.length > 0) {
            recordAuditEvent(database, {
              operationId: generateOperationId(),
              type: 'updated',
              knifeId: id,
              subject: formatKnifeSubject(updated),
              actor: 'You',
              source: 'Bulk edit',
              summary: 'Applied bulk update to record fields.',
              changes,
              occurredAt: updated.updatedAt,
            })
          }

          return updated
        }),
      )

      return updateAll()
    })
  }

  async bulkUpdateKnifeItems(
    items: BulkKnifeUpdateItem[],
    context: Omit<KnifeMutationContext, 'changes'>,
  ): Promise<Knife[]> {
    return withVaultWrite(async () => {
      const ids = items.map(({ id }) => id)
      const uniqueIds = new Set(ids)
      if (items.length === 0) return []
      if (uniqueIds.size !== items.length) {
        throw new Error('Bulk updates cannot contain duplicate knife IDs')
      }

      const database = getDb()
      const selectStatement = database.prepare(
        'SELECT * FROM knives WHERE id = ?',
      )
      const updateStatement = database.prepare(
        `UPDATE knives
       SET name = ?, brand = ?, steel = ?, blade_style = ?, handle_material = ?, images = ?, specs = ?, custom_fields = ?, description = ?, updated_at = ?, source_url = ?, pinned = ?, sold = ?, wishlist_only = ?
       WHERE id = ?`,
      )
      const activityStatement = database.prepare(
        `INSERT INTO knife_activity (knife_id, event_type, occurred_at)
       VALUES (?, 'updated', ?)`,
      )

      const updateAll = database.transaction(() => {
        const rows = new Map<string, Knife>()
        for (const item of items) {
          const row = selectStatement.get(item.id) as
            Record<string, unknown> | undefined
          if (!row) {
            throw new Error(`Knife with id "${item.id}" not found`)
          }
          const existing = rowToKnife(row)
          if (existing.updatedAt !== item.expectedUpdatedAt) {
            throw new Error(
              `Knife "${item.id}" changed after preview; preview the bulk update again`,
            )
          }
          rows.set(item.id, existing)
        }

        return items.map((item) => {
          const existing = rows.get(item.id)
          if (!existing) {
            throw new Error(`Knife with id "${item.id}" not found`)
          }
          const updates = normalizeKnifeTextFields(item.updates)
          const updatedAt = nextUpdatedAt(existing.updatedAt)
          const updated: Knife = {
            ...existing,
            name: updates.name ?? existing.name,
            brand: updates.brand ?? existing.brand,
            bladeStyle: updates.bladeStyle ?? existing.bladeStyle,
            handleMaterial: updates.handleMaterial ?? existing.handleMaterial,
            description: updates.description ?? existing.description,
            sourceUrl: updates.sourceUrl ?? existing.sourceUrl,
            pinned: updates.pinned ?? existing.pinned,
            sold: updates.sold ?? existing.sold,
            wishlistOnly: updates.wishlistOnly ?? existing.wishlistOnly,
            updatedAt,
            specs: { ...existing.specs, ...(updates.specs ?? {}) },
            customFields: {
              ...existing.customFields,
              ...Object.fromEntries(
                Object.entries(updates.customFields ?? {}).filter(
                  (entry): entry is [string, string] =>
                    typeof entry[1] === 'string',
                ),
              ),
            },
          }

          assertKnifeOwnership(updated)
          updateStatement.run(
            updated.name,
            updated.brand,
            '',
            updated.bladeStyle,
            updated.handleMaterial,
            JSON.stringify(updated.images),
            JSON.stringify(updated.specs),
            JSON.stringify(updated.customFields),
            updated.description,
            updated.updatedAt,
            updated.sourceUrl,
            updated.pinned ? 1 : 0,
            updated.sold ? 1 : 0,
            updated.wishlistOnly ? 1 : 0,
            updated.id,
          )
          activityStatement.run(updated.id, updated.updatedAt)
          keepWishlistOnlyOnWishlist(database, updated, updated.updatedAt)
          recordMutation(database, updated.id, updated.updatedAt, {
            ...context,
            changes: item.changes,
          })
          if (item.changes.length > 0) {
            recordAuditEvent(database, {
              operationId: context.operationId,
              type: 'updated',
              knifeId: updated.id,
              subject: formatKnifeSubject(updated),
              actor: 'MCP client',
              source: 'MCP / bulk_update_knives',
              summary: 'Applied bulk metadata update via MCP.',
              changes: item.changes.map((change) => ({
                field: change.field,
                before: String(change.previousValue),
                after: String(change.value),
              })),
              occurredAt: updated.updatedAt,
            })
          }
          return updated
        })
      })

      return updateAll()
    })
  }

  async markKnifeBought(
    id: string,
    input: MarkKnifeBoughtInput = {},
  ): Promise<Knife> {
    return withVaultWrite(async () => {
      const database = getDb()
      const select = database.prepare('SELECT * FROM knives WHERE id = ?')
      const buy = database.transaction((): Knife => {
        const row = select.get(id) as Record<string, unknown> | undefined
        if (!row) throw new Error(`Knife with id "${id}" not found`)
        const existing = rowToKnife(row)
        if (!existing.wishlistOnly) return existing

        const now = new Date().toISOString()
        const purchasedAt = normalizePurchaseDate(input.purchasedAt) ?? now
        const pricePaid = normalizeSingleLineText(input.price ?? '')
        // The regular price stays. Without a price, one left from an earlier
        // purchase of the same record must not pass for this one.
        const specs = { ...existing.specs }
        if (pricePaid) specs.pricePaid = pricePaid
        else delete specs.pricePaid
        const updated: Knife = {
          ...existing,
          wishlistOnly: false,
          addedAt: purchasedAt,
          updatedAt: nextUpdatedAt(existing.updatedAt),
          specs,
        }

        database
          .prepare(
            `UPDATE knives SET wishlist_only = 0, added_at = ?, updated_at = ?, specs = ?
             WHERE id = ?`,
          )
          .run(
            updated.addedAt,
            updated.updatedAt,
            JSON.stringify(updated.specs),
            id,
          )
        database
          .prepare('DELETE FROM wishlist_items WHERE knife_id = ?')
          .run(id)
        // The collection's history starts on the purchase date, not on the
        // day the knife was first saved as a plan.
        database
          .prepare(
            `UPDATE knife_activity SET occurred_at = ?
             WHERE knife_id = ? AND event_type = 'created'`,
          )
          .run(updated.addedAt, id)
        database
          .prepare(
            `INSERT INTO knife_activity (knife_id, event_type, occurred_at)
             VALUES (?, 'updated', ?)`,
          )
          .run(id, updated.updatedAt)
        recordAuditEvent(database, {
          operationId: generateOperationId(),
          type: 'updated',
          knifeId: id,
          subject: formatKnifeSubject(updated),
          actor: 'You',
          source: 'Wishlist',
          summary: 'Marked as bought and moved into the collection.',
          changes: [
            ...computeUpdateChanges(existing, updated),
            ...(existing.addedAt !== updated.addedAt
              ? [
                  {
                    field: 'Added',
                    before: existing.addedAt.slice(0, 10),
                    after: updated.addedAt.slice(0, 10),
                  },
                ]
              : []),
          ],
          occurredAt: updated.updatedAt,
        })
        return updated
      })
      return buy()
    })
  }

  async deleteKnife(id: string): Promise<void> {
    return withVaultWrite(async () => {
      const knife = await this.getKnifeById(id)
      if (!knife) return

      const occurredAt = new Date().toISOString()
      const database = getDb()
      const remove = database.transaction(() => {
        const carried = database
          .prepare(
            `SELECT COUNT(*) AS days, MAX(day) AS last
             FROM carry_days WHERE knife_id = ?`,
          )
          .get(id) as { days: number; last: string | null }
        recordAuditEvent(database, {
          operationId: generateOperationId(),
          type: 'deleted',
          knifeId: id,
          subject: formatKnifeSubject(knife),
          actor: 'You',
          source: KNIFE_DELETED_SOURCE,
          summary: 'Removed the record from the collection.',
          changes: describeDeletedKnife(knife, carried),
          occurredAt,
        })
        database
          .prepare('DELETE FROM knife_change_log WHERE knife_id = ?')
          .run(id)
        database
          .prepare('DELETE FROM knife_activity WHERE knife_id = ?')
          .run(id)
        database.prepare('DELETE FROM compare_list WHERE knife_id = ?').run(id)
        database.prepare('DELETE FROM knife_notes WHERE knife_id = ?').run(id)
        database.prepare('DELETE FROM carry_days WHERE knife_id = ?').run(id)
        database
          .prepare('DELETE FROM care_notifications WHERE knife_id = ?')
          .run(id)
        // Price history belongs to the knife; store-level rollups stay.
        for (const table of PRICE_MONITORING_KNIFE_TABLES)
          database.prepare(`DELETE FROM ${table} WHERE knife_id = ?`).run(id)
        database
          .prepare(
            `UPDATE comparison_lists SET revision = revision + 1, updated_at = ?
        WHERE id IN (SELECT list_id FROM comparison_items WHERE knife_id = ?)`,
          )
          .run(occurredAt, id)
        database
          .prepare('DELETE FROM comparison_items WHERE knife_id = ?')
          .run(id)
        database
          .prepare('DELETE FROM wishlist_items WHERE knife_id = ?')
          .run(id)
        for (const image of knife.images)
          database
            .prepare('DELETE FROM webpage_screenshots WHERE path = ?')
            .run(image)
        database.prepare('DELETE FROM knives WHERE id = ?').run(id)
      })
      // It reads before it writes, so take the write lock up front.
      remove.immediate()

      try {
        const dir = resolveLocalImageDirectory(id)
        await fs.rm(dir, { recursive: true, force: true })
      } catch {
        // ignore cleanup errors
      }
    })
  }

  async getCompareList(): Promise<string[]> {
    return (
      getComparisons().find((list) => list.id === LEGACY_COMPARISON_ID)?.ids ??
      []
    )
  }

  async addToCompare(id: string): Promise<void> {
    return withVaultWrite(async () => {
      mutateComparison({
        action: 'add',
        id: ensureLegacyComparison(),
        ids: [id],
      })
    })
  }

  async removeFromCompare(id: string): Promise<void> {
    return withVaultWrite(async () => {
      if (getComparisons().some((list) => list.id === LEGACY_COMPARISON_ID))
        mutateComparison({
          action: 'remove',
          id: LEGACY_COMPARISON_ID,
          ids: [id],
        })
    })
  }

  async clearCompareList(): Promise<void> {
    return withVaultWrite(async () => {
      if (getComparisons().some((list) => list.id === LEGACY_COMPARISON_ID))
        mutateComparison({ action: 'clear', id: LEGACY_COMPARISON_ID })
    })
  }

  private rowToMaintenanceEvent(
    row: Record<string, unknown>,
  ): MaintenanceEvent {
    const sharpeningDetails = row.sharpening_details
      ? (JSON.parse(
          String(row.sharpening_details),
        ) as MaintenanceEvent['sharpeningDetails'])
      : undefined

    return {
      id: Number(row.id),
      knifeId: String(row.knife_id),
      type: String(row.type) as MaintenanceType,
      occurredAt: String(row.occurred_at),
      notes: String(row.notes ?? ''),
      sharpeningDetails,
      createdAt: String(row.created_at),
    }
  }

  async getMaintenanceEvents(knifeId: string): Promise<MaintenanceEvent[]> {
    const rows = getDb()
      .prepare(
        `SELECT id, knife_id, type, occurred_at, notes, sharpening_details, created_at
         FROM maintenance_events
         WHERE knife_id = ?
         ORDER BY occurred_at DESC, id DESC`,
      )
      .all(knifeId) as Array<Record<string, unknown>>

    return rows.map((row) => this.rowToMaintenanceEvent(row))
  }

  async getAllMaintenanceEvents(): Promise<MaintenanceEvent[]> {
    const rows = getDb()
      .prepare(
        `SELECT id, knife_id, type, occurred_at, notes, sharpening_details, created_at
         FROM maintenance_events
         ORDER BY occurred_at DESC, id DESC`,
      )
      .all() as Array<Record<string, unknown>>

    return rows
      .filter((row) => isMaintenanceType(String(row.type)))
      .map((row) => this.rowToMaintenanceEvent(row))
  }

  async addMaintenanceEvent(
    knifeId: string,
    input: MaintenanceEventInput,
    options: MaintenanceEventOptions = {},
  ): Promise<MaintenanceEvent> {
    return withVaultWrite(async () => {
      const knife = await this.getKnifeById(knifeId)
      if (!knife) {
        throw new Error(`Knife with id "${knifeId}" not found`)
      }

      if (!isMaintenanceType(input.type)) {
        throw new Error(`Invalid maintenance type: ${input.type}`)
      }

      const occurredAt = input.occurredAt.trim() || new Date().toISOString()
      const createdAt = new Date().toISOString()
      const notes = input.notes?.trim() ?? ''
      const sharpeningDetails = input.sharpeningDetails
        ? JSON.stringify(input.sharpeningDetails)
        : null

      const database = getDb()
      const insertEvent = database.transaction(() => {
        const result = database
          .prepare(
            `INSERT INTO maintenance_events
           (knife_id, type, occurred_at, notes, sharpening_details, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          )
          .run(
            knifeId,
            input.type,
            occurredAt,
            notes,
            sharpeningDetails,
            createdAt,
          )

        const maintenanceName = maintenanceTypeName(input.type)
        const changes: AuditLogEventChange[] = [
          {
            field: 'Maintenance',
            before: 'Not logged',
            after: maintenanceName,
          },
          {
            field: 'Maintenance date',
            before: 'Not logged',
            after: occurredAt.slice(0, 10),
          },
        ]
        if (notes) {
          changes.push({ field: 'Notes', before: '', after: notes })
        }

        recordAuditEvent(database, {
          operationId: generateOperationId(),
          type: 'updated',
          knifeId,
          subject: formatKnifeSubject(knife),
          actor: options.actor ?? 'You',
          source: options.source ?? 'Maintenance',
          summary: `${maintenanceName} was logged.`,
          changes,
          occurredAt: createdAt,
        })

        return Number(result.lastInsertRowid)
      })
      const eventId = insertEvent()

      const event = await this.getMaintenanceEventById(eventId)
      if (!event) {
        throw new Error('Failed to retrieve created maintenance event')
      }
      return event
    })
  }

  private getMaintenanceEventById(id: number): MaintenanceEvent | undefined {
    const row = getDb()
      .prepare('SELECT * FROM maintenance_events WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined
    return row ? this.rowToMaintenanceEvent(row) : undefined
  }

  async updateMaintenanceEvent(
    eventId: number,
    input: MaintenanceEventUpdate,
    options: MaintenanceEventOptions = {},
  ): Promise<MaintenanceEvent> {
    return withVaultWrite(async () => {
      const existing = this.getMaintenanceEventById(eventId)
      if (!existing) {
        throw new Error(`Maintenance event with id "${eventId}" not found`)
      }

      if (input.type && !isMaintenanceType(input.type)) {
        throw new Error(`Invalid maintenance type: ${input.type}`)
      }

      const knife = await this.getKnifeById(existing.knifeId)
      if (!knife) {
        throw new Error(`Knife with id "${existing.knifeId}" not found`)
      }

      const next: MaintenanceEvent = {
        ...existing,
        type: input.type ?? existing.type,
        occurredAt:
          input.occurredAt !== undefined
            ? input.occurredAt.trim() || existing.occurredAt
            : existing.occurredAt,
        notes: input.notes !== undefined ? input.notes.trim() : existing.notes,
        sharpeningDetails:
          input.sharpeningDetails !== undefined
            ? (input.sharpeningDetails ?? undefined)
            : existing.sharpeningDetails,
      }
      const changes = getMaintenanceUpdateChanges(existing, next)
      if (changes.length === 0) return existing

      const updates: string[] = []
      const values: Array<string | number | null> = []

      if (input.type) {
        updates.push('type = ?')
        values.push(input.type)
      }
      if (input.occurredAt !== undefined) {
        updates.push('occurred_at = ?')
        values.push(input.occurredAt.trim() || existing.occurredAt)
      }
      if (input.notes !== undefined) {
        updates.push('notes = ?')
        values.push(input.notes.trim())
      }
      if (input.sharpeningDetails !== undefined) {
        updates.push('sharpening_details = ?')
        values.push(
          input.sharpeningDetails
            ? JSON.stringify(input.sharpeningDetails)
            : null,
        )
      }

      if (updates.length === 0) {
        return existing
      }

      values.push(eventId)
      const database = getDb()
      const updateEvent = database.transaction(() => {
        database
          .prepare(
            `UPDATE maintenance_events SET ${updates.join(', ')} WHERE id = ?`,
          )
          .run(...values)

        recordAuditEvent(database, {
          operationId: generateOperationId(),
          type: 'updated',
          knifeId: existing.knifeId,
          subject: formatKnifeSubject(knife),
          actor: options.actor ?? 'You',
          source: options.source ?? 'Maintenance',
          summary: `${maintenanceTypeName(next.type)} entry was updated.`,
          changes,
          occurredAt: new Date().toISOString(),
        })
      })
      updateEvent()

      const updated = this.getMaintenanceEventById(eventId)
      if (!updated) {
        throw new Error('Failed to retrieve updated maintenance event')
      }
      return updated
    })
  }

  async deleteMaintenanceEvent(
    eventId: number,
    options: MaintenanceEventOptions = {},
  ): Promise<void> {
    return withVaultWrite(async () => {
      const existing = this.getMaintenanceEventById(eventId)
      if (!existing) {
        throw new Error(`Maintenance event with id "${eventId}" not found`)
      }

      const knife = await this.getKnifeById(existing.knifeId)
      if (!knife) {
        throw new Error(`Knife with id "${existing.knifeId}" not found`)
      }

      const changes: AuditLogEventChange[] = [
        {
          field: 'Maintenance',
          before: maintenanceTypeName(existing.type),
          after: 'Deleted',
        },
        {
          field: 'Maintenance date',
          before: existing.occurredAt.slice(0, 10),
          after: 'Deleted',
        },
      ]
      if (existing.notes) {
        changes.push({
          field: 'Notes',
          before: existing.notes,
          after: 'Deleted',
        })
      }

      const database = getDb()
      const deleteEvent = database.transaction(() => {
        database
          .prepare('DELETE FROM maintenance_events WHERE id = ?')
          .run(eventId)
        recordAuditEvent(database, {
          operationId: generateOperationId(),
          type: 'deleted',
          knifeId: existing.knifeId,
          subject: formatKnifeSubject(knife),
          actor: options.actor ?? 'You',
          source: options.source ?? 'Maintenance',
          summary: `${maintenanceTypeName(existing.type)} entry was deleted.`,
          changes,
          occurredAt: new Date().toISOString(),
        })
      })
      deleteEvent()
    })
  }

  private rowToKnifeNote(
    row: Record<string, unknown>,
    galleryImages?: string[],
  ): KnifeNote {
    let images: string[] = []
    try {
      const parsed = JSON.parse(String(row.images ?? '[]')) as unknown
      if (Array.isArray(parsed))
        images = parsed.filter(
          (image): image is string => typeof image === 'string',
        )
    } catch {
      // Treat unreadable photo lists as empty rather than failing the note.
    }
    // A photo removed from the gallery drops out of its note as well.
    if (galleryImages) {
      const gallery = new Set(galleryImages)
      images = images.filter((image) => gallery.has(image))
    }
    return {
      id: Number(row.id),
      knifeId: String(row.knife_id),
      body: String(row.body ?? ''),
      images,
      notedAt: String(row.noted_at),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    }
  }

  private getKnifeNoteById(
    id: number,
    galleryImages?: string[],
  ): KnifeNote | undefined {
    const row = getDb()
      .prepare('SELECT * FROM knife_notes WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined
    return row ? this.rowToKnifeNote(row, galleryImages) : undefined
  }

  async getKnifeNotes(knifeId: string): Promise<KnifeNote[]> {
    const knife = await this.getKnifeById(knifeId)
    const rows = getDb()
      .prepare(
        `SELECT * FROM knife_notes
         WHERE knife_id = ?
         ORDER BY noted_at DESC, id DESC`,
      )
      .all(knifeId) as Array<Record<string, unknown>>
    return rows.map((row) => this.rowToKnifeNote(row, knife?.images ?? []))
  }

  async getAllKnifeNotes(): Promise<KnifeNote[]> {
    const rows = getDb()
      .prepare(
        `SELECT n.*, k.images AS gallery_images
         FROM knife_notes n
         JOIN knives k ON k.id = n.knife_id
         ORDER BY n.noted_at DESC, n.id DESC`,
      )
      .all() as Array<Record<string, unknown>>
    return rows.map((row) => {
      let gallery: string[] = []
      try {
        const parsed = JSON.parse(String(row.gallery_images ?? '[]')) as unknown
        if (Array.isArray(parsed)) gallery = parsed.map(String)
      } catch {
        // Treat an unreadable gallery as empty, so the note keeps no photos.
      }
      return this.rowToKnifeNote(row, gallery)
    })
  }

  async addKnifeNote(
    knifeId: string,
    input: KnifeNoteInput,
  ): Promise<KnifeNote> {
    return withVaultWrite(async () => {
      const knife = await this.getKnifeById(knifeId)
      if (!knife) {
        throw new Error(`Knife with id "${knifeId}" not found`)
      }

      const body = input.body.trim()
      const images = requireGalleryImages(input.images ?? [], knife.images)
      if (!body && images.length === 0)
        throw new Error('Note text or a photo is required')
      const now = new Date().toISOString()
      const notedAt = input.notedAt?.trim() || now

      const database = getDb()
      const insertNote = database.transaction(() => {
        const result = database
          .prepare(
            `INSERT INTO knife_notes (knife_id, body, images, noted_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
          )
          .run(knifeId, body, JSON.stringify(images), notedAt, now, now)

        recordAuditEvent(database, {
          operationId: generateOperationId(),
          type: 'updated',
          knifeId,
          subject: formatKnifeSubject(knife),
          actor: 'You',
          source: 'Notes',
          summary: 'A note was added.',
          changes: [
            ...(body ? [{ field: 'Note', before: '', after: body }] : []),
            {
              field: 'Note date',
              before: 'Not set',
              after: notedAt.slice(0, 10),
            },
            ...(images.length > 0
              ? [
                  {
                    field: 'Note photos',
                    before: '0',
                    after: String(images.length),
                  },
                ]
              : []),
          ],
          occurredAt: now,
        })
        return Number(result.lastInsertRowid)
      })

      const note = this.getKnifeNoteById(insertNote(), knife.images)
      if (!note) throw new Error('Failed to retrieve created note')
      return note
    })
  }

  async updateKnifeNote(
    noteId: number,
    input: KnifeNoteUpdate,
  ): Promise<KnifeNote> {
    return withVaultWrite(async () => {
      const existing = this.getKnifeNoteById(noteId)
      if (!existing) throw new Error(`Note with id "${noteId}" not found`)

      const knife = await this.getKnifeById(existing.knifeId)
      if (!knife) {
        throw new Error(`Knife with id "${existing.knifeId}" not found`)
      }

      const body = input.body !== undefined ? input.body.trim() : existing.body
      const currentImages = existing.images.filter((image) =>
        knife.images.includes(image),
      )
      const images =
        input.images !== undefined
          ? requireGalleryImages(input.images, knife.images)
          : currentImages
      if (!body && images.length === 0)
        throw new Error('Note text or a photo is required')
      const notedAt = input.notedAt?.trim() || existing.notedAt

      const changes: AuditLogEventChange[] = []
      if (body !== existing.body) {
        changes.push({ field: 'Note', before: existing.body, after: body })
      }
      const imagesChanged =
        images.length !== existing.images.length ||
        images.some((image, index) => image !== existing.images[index])
      if (imagesChanged) {
        changes.push({
          field: 'Note photos',
          before: String(currentImages.length),
          after: String(images.length),
        })
      }
      if (notedAt.slice(0, 10) !== existing.notedAt.slice(0, 10)) {
        changes.push({
          field: 'Note date',
          before: existing.notedAt.slice(0, 10),
          after: notedAt.slice(0, 10),
        })
      }
      if (changes.length === 0 && notedAt === existing.notedAt)
        return { ...existing, images: currentImages }

      const now = new Date().toISOString()
      const database = getDb()
      database.transaction(() => {
        database
          .prepare(
            'UPDATE knife_notes SET body = ?, images = ?, noted_at = ?, updated_at = ? WHERE id = ?',
          )
          .run(body, JSON.stringify(images), notedAt, now, noteId)
        if (changes.length > 0) {
          recordAuditEvent(database, {
            operationId: generateOperationId(),
            type: 'updated',
            knifeId: existing.knifeId,
            subject: formatKnifeSubject(knife),
            actor: 'You',
            source: 'Notes',
            summary: 'A note was updated.',
            changes,
            occurredAt: now,
          })
        }
      })()

      const updated = this.getKnifeNoteById(noteId, knife.images)
      if (!updated) throw new Error('Failed to retrieve updated note')
      return updated
    })
  }

  async deleteKnifeNote(noteId: number): Promise<void> {
    return withVaultWrite(async () => {
      const existing = this.getKnifeNoteById(noteId)
      if (!existing) throw new Error(`Note with id "${noteId}" not found`)

      const knife = await this.getKnifeById(existing.knifeId)
      if (!knife) {
        throw new Error(`Knife with id "${existing.knifeId}" not found`)
      }

      const database = getDb()
      database.transaction(() => {
        database.prepare('DELETE FROM knife_notes WHERE id = ?').run(noteId)
        recordAuditEvent(database, {
          operationId: generateOperationId(),
          type: 'deleted',
          knifeId: existing.knifeId,
          subject: formatKnifeSubject(knife),
          actor: 'You',
          source: 'Notes',
          summary: 'A note was deleted.',
          changes: [
            { field: 'Note', before: existing.body, after: 'Deleted' },
            {
              field: 'Note date',
              before: existing.notedAt.slice(0, 10),
              after: 'Deleted',
            },
          ],
          occurredAt: new Date().toISOString(),
        })
      })()
    })
  }

  async migrateKnife(knife: Knife, images: string[]): Promise<void> {
    return withVaultWrite(async () => {
      const normalizedKnife = normalizeKnifeTextFields(knife)
      const restoredUpdatedAt =
        normalizedKnife.updatedAt?.trim() || normalizedKnife.addedAt

      const database = getDb()
      const migrate = database.transaction(() => {
        database
          .prepare(
            `INSERT OR REPLACE INTO knives (id, name, brand, steel, blade_style, handle_material, images, specs, custom_fields, description, added_at, updated_at, source_url, pinned, sold, wishlist_only)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            normalizedKnife.id,
            normalizedKnife.name,
            normalizedKnife.brand,
            '',
            normalizedKnife.bladeStyle,
            normalizedKnife.handleMaterial,
            JSON.stringify(images),
            JSON.stringify(normalizedKnife.specs),
            JSON.stringify(normalizedKnife.customFields),
            normalizedKnife.description,
            normalizedKnife.addedAt,
            restoredUpdatedAt,
            normalizedKnife.sourceUrl,
            normalizedKnife.pinned ? 1 : 0,
            normalizedKnife.sold ? 1 : 0,
            normalizedKnife.wishlistOnly ? 1 : 0,
          )
        keepWishlistOnlyOnWishlist(
          database,
          {
            id: normalizedKnife.id,
            wishlistOnly: !!normalizedKnife.wishlistOnly,
          },
          restoredUpdatedAt,
        )
        database
          .prepare(
            `INSERT INTO knife_activity (knife_id, event_type, occurred_at)
           VALUES (?, 'created', ?)`,
          )
          .run(normalizedKnife.id, normalizedKnife.addedAt)
        if (restoredUpdatedAt !== normalizedKnife.addedAt) {
          database
            .prepare(
              `INSERT INTO knife_activity (knife_id, event_type, occurred_at)
             VALUES (?, 'updated', ?)`,
            )
            .run(normalizedKnife.id, restoredUpdatedAt)
        }
      })
      migrate()
    })
  }

  async migrateCompareList(ids: string[]): Promise<void> {
    return withVaultWrite(async () => {
      for (const id of [...ids].reverse()) {
        try {
          await this.addToCompare(id)
        } catch {
          // ignore invalid compare ids during bulk restore
        }
      }
    })
  }

  async replaceAllWithSnapshot(
    knives: Knife[],
    compareIds: string[],
  ): Promise<void> {
    return withVaultWrite(async () => {
      const current = await this.getAllKnives()

      for (const knife of current) {
        await this.deleteKnife(knife.id)
      }

      for (const knife of knives) {
        const importedImages: string[] = []

        for (let index = 0; index < knife.images.length; index += 1) {
          const image = knife.images[index]

          if (image.startsWith('data:image')) {
            try {
              importedImages.push(
                await this.saveDataUrl(image, knife.id, index),
              )
            } catch {
              // ignore broken embedded images during restore
            }
            continue
          }

          if (image.startsWith('http://') || image.startsWith('https://')) {
            try {
              importedImages.push(
                await this.downloadImage(image, knife.id, index),
              )
            } catch {
              importedImages.push(image)
            }
            continue
          }

          importedImages.push(image)
        }

        await this.migrateKnife(knife, importedImages)
      }

      getDb().prepare('DELETE FROM comparison_items').run()
      getDb().prepare('DELETE FROM comparison_lists').run()
      getDb().prepare('DELETE FROM wishlist_items').run()
      // Restored planned purchases go back on the Wishlist so they stay
      // findable and monitored.
      const restoredAt = new Date().toISOString()
      for (const knife of knives)
        if (knife.wishlistOnly)
          keepWishlistOnlyOnWishlist(
            getDb(),
            { id: knife.id, wishlistOnly: true },
            restoredAt,
          )
      await this.migrateCompareList(compareIds)
    })
  }

  async getImage(relativePath: string): Promise<ImageData> {
    const { resolved, contentType } = this.resolveImage(relativePath)
    const buffer = await fs.readFile(resolved)

    return { buffer, contentType }
  }

  private resolveImage(relativePath: string): {
    resolved: string
    contentType: string
  } {
    const resolved = resolveLocalImagePath(relativePath)

    const ext = path.extname(resolved).toLowerCase()
    const contentType =
      {
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.png': 'image/png',
        '.webp': 'image/webp',
        '.gif': 'image/gif',
        '.avif': 'image/avif',
        '.svg': 'image/svg+xml',
      }[ext] ?? 'application/octet-stream'

    return { resolved, contentType }
  }

  async getImageStream(relativePath: string): Promise<ImageStream> {
    const { resolved, contentType } = this.resolveImage(relativePath)
    await fs.access(resolved)
    const stream = createReadStream(resolved)

    return {
      stream: Readable.toWeb(stream) as ReadableStream<Uint8Array>,
      contentType,
    }
  }
}
