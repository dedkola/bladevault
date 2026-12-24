import type { WebpageScreenshot } from '@/lib/webpage-screenshot-shared'
import { getVaultClientState } from '@/lib/vault-client-state'
export type Knife = {
  id: string
  name: string
  brand: string
  bladeStyle: string
  handleMaterial: string
  images: string[]
  webpageScreenshot?: WebpageScreenshot
  specs: {
    weight: string
    overallLength: string
    bladeLength: string
    bladeThickness?: string
    bladeCoating?: string
    bladeMaterial?: string
    lockingMechanism?: string
    designer?: string
    modelNumber?: string
    handleLength?: string
    hardness?: string
    /** Regular price, what stores are compared with. */
    price?: string
    /** What the knife was bought for, without tax and shipping. */
    pricePaid?: string
    country: string
  }
  customFields: Record<string, string>
  addedAt: string
  updatedAt: string
  description: string
  sourceUrl: string
  pinned: boolean
  sold: boolean
  /**
   * Planned purchase, not owned yet: kept on the Wishlist and in Price Drops
   * but left out of counts, Insights, achievements and care. Never together
   * with `sold`.
   */
  wishlistOnly: boolean
}

export type KnifeListItem = Omit<Knife, 'description' | 'images'> & {
  images: string[]
  imageCount: number
}

export function toKnifeListItem(knife: Knife): KnifeListItem {
  return {
    id: knife.id,
    name: knife.name,
    brand: knife.brand,
    bladeStyle: knife.bladeStyle,
    handleMaterial: knife.handleMaterial,
    images: knife.images.slice(0, 1),
    imageCount: knife.images.length,
    specs: knife.specs,
    customFields: knife.customFields,
    addedAt: knife.addedAt,
    updatedAt: knife.updatedAt,
    sourceUrl: knife.sourceUrl,
    pinned: knife.pinned,
    sold: knife.sold,
    wishlistOnly: knife.wishlistOnly,
  }
}

export function hydrateKnifeListItem(knife: KnifeListItem): Knife {
  return {
    ...knife,
    description: '',
    sourceUrl: knife.sourceUrl ?? '',
  }
}

export function getKnifeImageCount(
  knife: Pick<Knife, 'images'> & { imageCount?: number },
): number {
  return knife.imageCount ?? knife.images.length
}

export type KnifeActivityType = 'created' | 'updated' | 'maintained'

export type KnifeActivityEvent = {
  knifeId: string
  type: KnifeActivityType
  occurredAt: string
}

export type RemovedKnifeActivity = Omit<KnifeActivityEvent, 'knifeId'> & {
  /** History kept the day but not the hour, so the time says nothing. */
  dateOnly?: true
}

/** A knife deleted from the collection, as History remembers it. */
export type KnifeRemoval = {
  /** Id of the History entry; the knife's own id may be used again. */
  id: number
  knifeId: string | null
  name: string
  brand: string
  occurredAt: string
  /** What happened to the knife before it was deleted. */
  activity: RemovedKnifeActivity[]
}

export type AuditLogEventType = 'created' | 'updated' | 'deleted' | 'system'

export type AuditLogEventChange = {
  field: string
  before: string
  after: string
}

export type AuditLogEvent = {
  id: number
  operationId: string
  type: AuditLogEventType
  knifeId: string | null
  subject: string
  actor: string
  source: string
  summary: string
  changes: AuditLogEventChange[]
  occurredAt: string
}

/** History of care: logging, editing or deleting a maintenance entry. */
export function isMaintenanceEvent(
  event: Pick<AuditLogEvent, 'source'>,
): boolean {
  return (
    event.source === 'Maintenance' ||
    event.source === 'MCP / add_maintenance_event'
  )
}

export function isNoteEvent(event: Pick<AuditLogEvent, 'source'>): boolean {
  return event.source === 'Notes'
}

export type KnifeDraft = Omit<Knife, 'id' | 'addedAt' | 'updatedAt'>

export type KnifeUpdates = Partial<
  Omit<
    Knife,
    | 'id'
    | 'addedAt'
    | 'updatedAt'
    | 'images'
    | 'specs'
    | 'pinned'
    | 'sold'
    | 'wishlistOnly'
    | 'customFields'
  >
> & {
  specs?: Partial<Knife['specs']>
  customFields?: Partial<Knife['customFields']>
  images?: string[]
  pinned?: boolean
  sold?: boolean
  wishlistOnly?: boolean
}

export function getImageUrl(path: string): string {
  if (path.startsWith('http://') || path.startsWith('https://')) return path
  if (path.startsWith('data:image')) return path
  const generation = getVaultClientState().generation
  const url = `/api/images/${path}`
  return generation ? `${url}?vault=${encodeURIComponent(generation)}` : url
}

export function getKnifeSearchableText(knife: Knife): string {
  return knife.name.toLowerCase()
}

export function matchesKnifeSearch(knife: Knife, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true

  return getKnifeSearchableText(knife).includes(q)
}

export type GlobalKnifeSearchQuery =
  | { mode: 'model-name'; value: string }
  | { mode: 'model-number'; value: string }

export function parseGlobalKnifeSearchQuery(
  query: string,
): GlobalKnifeSearchQuery {
  const value = query.trim()
  const modelNumberCommand = /^\/model(?:\s+(.*))?$/i.exec(value)

  if (modelNumberCommand) {
    return {
      mode: 'model-number',
      value: (modelNumberCommand[1] ?? '').trim(),
    }
  }

  return { mode: 'model-name', value }
}

export function matchesGlobalKnifeSearch(knife: Knife, query: string): boolean {
  const parsedQuery = parseGlobalKnifeSearchQuery(query)

  if (parsedQuery.mode === 'model-number') {
    if (!parsedQuery.value) return false

    return (knife.specs.modelNumber ?? '')
      .toLowerCase()
      .includes(parsedQuery.value.toLowerCase())
  }

  return matchesKnifeSearch(knife, parsedQuery.value)
}

/**
 * Global search results. Every word has to be in the name, maker, model
 * number or steel, so "vosteed m390" finds Vosteed knives in M390. Knives
 * with the text in their name come first: a maker or steel that happens to
 * contain it never pushes the model down.
 */
export function searchKnives(knives: readonly Knife[], query: string): Knife[] {
  const { mode, value } = parseGlobalKnifeSearchQuery(query)
  if (!value) return []
  if (mode === 'model-number')
    return knives.filter((knife) => matchesGlobalKnifeSearch(knife, query))

  const words = value.toLowerCase().split(/\s+/)
  const byName: Knife[] = []
  const byDetails: Knife[] = []
  for (const knife of knives) {
    if (matchesKnifeSearch(knife, value)) {
      byName.push(knife)
      continue
    }
    const text = [
      knife.name,
      knife.brand,
      knife.specs.modelNumber,
      knife.specs.bladeMaterial,
    ]
      .join('\n')
      .toLowerCase()
    if (words.every((word) => text.includes(word))) byDetails.push(knife)
  }
  return [...byName, ...byDetails]
}

/**
 * The model number or steel that put a knife in the results, to show beside
 * its name; empty when the name says it.
 */
export function matchedKnifeSpec(knife: Knife, query: string): string {
  const { mode, value } = parseGlobalKnifeSearchQuery(query)
  if (mode === 'model-number') return knife.specs.modelNumber ?? ''
  const name = knife.name.toLowerCase()
  const words = value
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word && !name.includes(word))
  return (
    [knife.specs.modelNumber, knife.specs.bladeMaterial].find((spec) =>
      words.some((word) => spec?.toLowerCase().includes(word)),
    ) ?? ''
  )
}

export type MaintenanceType =
  | 'cleaning'
  | 'lubrication'
  | 'sharpening'
  | 'stropping'
  | 'disassembly'
  | 'reassembly'
  | 'hardware_replacement'
  | 'part_replacement'
  | 'other'

export const MAINTENANCE_TYPES: MaintenanceType[] = [
  'cleaning',
  'lubrication',
  'sharpening',
  'stropping',
  'disassembly',
  'reassembly',
  'hardware_replacement',
  'part_replacement',
  'other',
]

export type SharpeningDetails = {
  grit?: string
  angle?: string
  system?: string
  passes?: number
  ceramic?: string
  strop?: string
  compound?: string
  notes?: string
}

export type MaintenanceEvent = {
  id: number
  knifeId: string
  type: MaintenanceType
  occurredAt: string
  notes: string
  sharpeningDetails?: SharpeningDetails
  createdAt: string
}

export type MaintenanceEventInput = {
  type: MaintenanceType
  occurredAt: string
  notes?: string
  sharpeningDetails?: SharpeningDetails
}

export type MaintenanceEventUpdate = Partial<
  Omit<MaintenanceEventInput, 'sharpeningDetails'>
> & {
  sharpeningDetails?: SharpeningDetails | null
}

/** A dated note the collector writes about a knife, kept apart from the scraped description. */
export type KnifeNote = {
  id: number
  knifeId: string
  body: string
  /** Photo paths attached to the note; each one is also in the knife's gallery. */
  images: string[]
  notedAt: string
  createdAt: string
  updatedAt: string
}

export type KnifeNoteInput = {
  body: string
  notedAt?: string
  /**
   * Photos for the note: existing gallery paths of the same knife, or
   * `data:image` URLs, which are saved and appended to the knife's gallery.
   */
  images?: string[]
}

export type KnifeNoteUpdate = Partial<KnifeNoteInput>

export const KNIFE_NOTE_MAX_LENGTH = 10_000
export const KNIFE_NOTE_MAX_IMAGES = 12

export function isMaintenanceType(value: string): value is MaintenanceType {
  return (MAINTENANCE_TYPES as string[]).includes(value)
}

export function maintenanceTypeLabel(type: MaintenanceType): string {
  const labels: Record<MaintenanceType, string> = {
    cleaning: 'Cleaned',
    lubrication: 'Lubricated',
    sharpening: 'Sharpened',
    stropping: 'Stropped',
    disassembly: 'Disassembled',
    reassembly: 'Reassembled',
    hardware_replacement: 'Hardware replaced',
    part_replacement: 'Part replaced',
    other: 'Other',
  }
  return labels[type]
}

export function maintenanceTypeName(type: MaintenanceType): string {
  const names: Record<MaintenanceType, string> = {
    cleaning: 'Cleaning',
    lubrication: 'Lubrication',
    sharpening: 'Sharpening',
    stropping: 'Stropping',
    disassembly: 'Disassembly',
    reassembly: 'Reassembly',
    hardware_replacement: 'Hardware replacement',
    part_replacement: 'Part replacement',
    other: 'Other maintenance',
  }
  return names[type]
}

export function prioritizePinnedKnives(
  knives: Knife[],
  pinnedItemsFirst: boolean,
): Knife[] {
  if (!pinnedItemsFirst) return [...knives]

  return [...knives].sort(
    (left, right) => Number(right.pinned) - Number(left.pinned),
  )
}
