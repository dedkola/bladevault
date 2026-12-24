import {
  AuditLogEvent,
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
} from '@/lib/data'
import type { CarryChange, CarryEntry } from '@/lib/carry'
import type { ValidatedKnifeChange } from '@/lib/knife-fields'
import type {
  KnifeCareStatus,
  MaintenanceLatestEntry,
} from '@/lib/maintenance-due'
import type {
  CareNotification,
  CareNotificationAction,
} from '@/lib/care-notifications'

export type CreateKnifeInput = Omit<
  Knife,
  'id' | 'addedAt' | 'updatedAt' | 'images' | 'customFields' | 'wishlistOnly'
> & {
  imageUrls: string[]
  /** Planned purchase, not owned yet; joins the Wishlist when set. */
  wishlistOnly?: boolean
  customFields?: Partial<Knife['customFields']>
}

export interface ImageData {
  buffer: Buffer
  contentType: string
}

export interface ImageStream {
  stream: ReadableStream<Uint8Array>
  contentType: string
}

export type KnifeMutationContext = {
  operationId: string
  source: 'mcp'
  transport: 'stdio' | 'http'
  changes: ValidatedKnifeChange[]
  /** MCP tool that made the change (audit source); default update_knife. */
  tool?: string
  /** Audit summary; defaults to the metadata-update wording. */
  summary?: string
}

export type KnifeCreateOptions = {
  /** Set when an MCP client creates the knife, for its audit entry. */
  mutation?: Omit<KnifeMutationContext, 'changes'>
}

export type KnifeUpdateOptions = {
  expectedUpdatedAt?: string
  mutation?: KnifeMutationContext
}

export type MaintenanceEventOptions = {
  actor?: string
  source?: string
}

export type BulkKnifeUpdateItem = {
  id: string
  updates: KnifeUpdates
  expectedUpdatedAt: string
  changes: ValidatedKnifeChange[]
}

export type MarkKnifeBoughtInput = {
  /** ISO date or date-time of the purchase; defaults to now. */
  purchasedAt?: string
  /** Price paid, stored next to the regular price; not recorded when empty. */
  price?: string
}

export interface Storage {
  getAllKnives(): Promise<Knife[]>
  getKnifeActivity(): Promise<KnifeActivityEvent[]>
  /** Deleted knives that were in the collection, oldest first. */
  getKnifeRemovals(): Promise<KnifeRemoval[]>
  getKnifeById(id: string): Promise<Knife | undefined>
  createKnife(
    input: CreateKnifeInput,
    options?: KnifeCreateOptions,
  ): Promise<Knife>
  updateKnife(
    id: string,
    updates: KnifeUpdates,
    options?: KnifeUpdateOptions,
  ): Promise<Knife>
  bulkUpdateKnives(
    ids: string[],
    updates: KnifeUpdates,
    expectedUpdatedAt?: Record<string, string>,
  ): Promise<Knife[]>
  bulkUpdateKnifeItems(
    items: BulkKnifeUpdateItem[],
    context: Omit<KnifeMutationContext, 'changes'>,
  ): Promise<Knife[]>
  /**
   * Moves a wishlist-only knife into the collection: clears the flag, dates
   * it to the purchase, optionally records the price paid (the regular price
   * stays), and takes it off the Wishlist. A knife already owned comes back unchanged.
   */
  markKnifeBought(id: string, input?: MarkKnifeBoughtInput): Promise<Knife>
  deleteKnife(id: string): Promise<void>
  getImage(path: string): Promise<ImageData>
  getImageStream?(path: string): Promise<ImageStream>
  init?(): Promise<void>
  getCompareList(): Promise<string[]>
  addToCompare(id: string): Promise<void>
  removeFromCompare(id: string): Promise<void>
  clearCompareList(): Promise<void>
  getAuditLog(): Promise<AuditLogEvent[]>
  getMaintenanceEvents(knifeId: string): Promise<MaintenanceEvent[]>
  /** Latest event date per knife and maintenance type, for derived care status. */
  getMaintenanceLatest(): Promise<MaintenanceLatestEntry[]>
  /** Every maintenance event in the vault, newest first. */
  getAllMaintenanceEvents(): Promise<MaintenanceEvent[]>
  addMaintenanceEvent(
    knifeId: string,
    input: MaintenanceEventInput,
    options?: MaintenanceEventOptions,
  ): Promise<MaintenanceEvent>
  updateMaintenanceEvent(
    eventId: number,
    input: MaintenanceEventUpdate,
    options?: MaintenanceEventOptions,
  ): Promise<MaintenanceEvent>
  deleteMaintenanceEvent(
    eventId: number,
    options?: MaintenanceEventOptions,
  ): Promise<void>
  /** Every carry in the vault, oldest day first. */
  getCarryDays(): Promise<CarryEntry[]>
  /** Logs or removes one knife on one day; repeating a change is harmless. */
  setCarryDay(change: CarryChange): Promise<void>
  getCareNotifications(): Promise<CareNotification[]>
  /** Brings the care inbox in line with current care status, atomically. */
  syncCareNotifications(
    statuses: ReadonlyMap<string, KnifeCareStatus>,
    now: Date,
  ): Promise<CareNotification[]>
  updateCareNotifications(
    action: CareNotificationAction,
    now: Date,
  ): Promise<CareNotification[]>
  getKnifeNotes(knifeId: string): Promise<KnifeNote[]>
  /** Every knife's notes, newest first. */
  getAllKnifeNotes(): Promise<KnifeNote[]>
  addKnifeNote(knifeId: string, input: KnifeNoteInput): Promise<KnifeNote>
  updateKnifeNote(noteId: number, input: KnifeNoteUpdate): Promise<KnifeNote>
  deleteKnifeNote(noteId: number): Promise<void>
}
