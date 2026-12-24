/**
 * App events that land in the Inbox next to care reminders, such as a failed
 * cloud backup or store pages price monitoring cannot read. Each kind
 * keeps at most one open message: a repeat of the same problem updates it
 * instead of piling up new ones.
 */
export type SystemMessageKind =
  | 'backup-failed'
  /** Opt-in note that a cloud backup finished; each replaces the last. */
  | 'backup-success'
  /** Opt-in note that the vault was restored from Google Drive or Dropbox. */
  | 'restore-success'
  | 'price-attention'
  /** The daily AI summary of price monitoring; each day replaces the last. */
  | 'price-digest'
  /** An unlocked achievement; one message per badge, keyed by its id. */
  | 'achievement'
  /** Advice from the AI price supervisor about one knife. */
  | 'price-advice'
  /** A yes/no question from the AI price supervisor about one knife. */
  | 'price-question'
  /** Asks what the collector carries today; keyed by the day, one at a time. */
  | 'carry-question'
export type SystemMessageBox = 'open' | 'done'

export type PriceAdviceTopic = 'deal' | 'restock' | 'watch'
export const PRICE_ADVICE_TOPICS: readonly PriceAdviceTopic[] = [
  'deal',
  'restock',
  'watch',
]
export type PriceQuestionAsk =
  'set_target' | 'watch_closely' | 'keep_listing' | 'relink'
export const PRICE_QUESTION_ASKS: readonly PriceQuestionAsk[] = [
  'set_target',
  'watch_closely',
  'keep_listing',
  'relink',
]
export type SystemMessageAnswer = 'yes' | 'no'

/**
 * What an AI supervisor message is about. For a question it is also what
 * Yes (or, for keep_listing, No) does.
 */
export type PriceAgentNote =
  | { type: 'advice'; knifeId: string; topic: PriceAdviceTopic }
  | {
      type: 'question'
      knifeId: string
      ask: 'set_target'
      /** The suggested target price in minor units. */
      priceMinor: number
      currency: string
    }
  | {
      type: 'question'
      knifeId: string
      ask: 'watch_closely'
      hours: number
      everyHours: number
    }
  | {
      type: 'question'
      knifeId: string
      ask: 'keep_listing'
      /** A listing Other stores found; No pauses it. */
      sourceId: number
      store: string
    }
  | {
      type: 'question'
      knifeId: string
      ask: 'relink'
      /** A source whose page moved; Yes moves it to `url`. */
      sourceId: number
      store: string
      /** The product's new link AI found on the same store. */
      url: string
    }

/** A linked knife of the daily AI summary. */
export type DigestKnifeLink = { knifeId: string; label: string }

/**
 * The daily AI summary's knives: the one its title is about (null when the
 * title is not about one knife) and every knife its data named, so the Inbox
 * can link their names. Knife ids stay on the server; AI sees only labels.
 */
export type DigestLinks = {
  type: 'digest'
  headlineKnifeId: string | null
  knives: DigestKnifeLink[]
}

export type SystemMessagePayload = PriceAgentNote | DigestLinks

export type SystemMessage = {
  id: number
  kind: SystemMessageKind
  /**
   * Separates messages of one kind, e.g. each achievement. Messages without a
   * key keep the one-open-message-per-kind rule.
   */
  key: string | null
  title: string
  detail: string
  /** How many times the problem happened while this message stayed open. */
  occurrences: number
  /** When the problem last happened; repeats move the message to the top. */
  occurredAt: string
  createdAt: string
  updatedAt: string
  readAt: string | null
  dismissedAt: string | null
  /** Set when the problem went away on its own, e.g. a later backup worked. */
  resolvedAt: string | null
  /**
   * AI supervisor messages: the knife they are about, and what Yes does. The
   * daily AI summary: the knives it links.
   */
  payload?: SystemMessagePayload | null
  /** A question's answer; set when answered (the message is then resolved). */
  answer?: SystemMessageAnswer | null
}

export type SystemMessageAction =
  | { action: 'read' | 'dismiss' | 'restore'; ids: number[] }
  | { action: 'read-all' }
  | { action: 'answer'; id: number; answer: SystemMessageAnswer }

export const SYSTEM_MESSAGE_KINDS: readonly SystemMessageKind[] = [
  'backup-failed',
  'backup-success',
  'restore-success',
  'price-attention',
  'price-digest',
  'achievement',
  'price-advice',
  'price-question',
  'carry-question',
]
export const SYSTEM_MESSAGE_RETENTION_DAYS = 90

/** Asks the Inbox to reload system messages, e.g. after new achievements. */
export const SYSTEM_MESSAGES_REFRESH_EVENT =
  'bladevault:system-messages-refresh'

const DAY_MS = 86_400_000

export function isSystemMessageKind(
  value: unknown,
): value is SystemMessageKind {
  return (SYSTEM_MESSAGE_KINDS as readonly unknown[]).includes(value)
}

const positive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0

/** A stored AI supervisor payload, or null when it is not one. */
export function readPriceAgentNote(value: unknown): PriceAgentNote | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const note = value as Record<string, unknown>
  if (typeof note.knifeId !== 'string' || !note.knifeId) return null
  const knifeId = note.knifeId
  if (note.type === 'advice')
    return (PRICE_ADVICE_TOPICS as readonly unknown[]).includes(note.topic)
      ? { type: 'advice', knifeId, topic: note.topic as PriceAdviceTopic }
      : null
  if (note.type !== 'question') return null
  switch (note.ask) {
    case 'set_target':
      return Number.isSafeInteger(note.priceMinor) &&
        positive(note.priceMinor) &&
        typeof note.currency === 'string' &&
        /^[A-Z]{3}$/.test(note.currency)
        ? {
            type: 'question',
            knifeId,
            ask: 'set_target',
            priceMinor: note.priceMinor,
            currency: note.currency,
          }
        : null
    case 'watch_closely':
      return positive(note.hours) && positive(note.everyHours)
        ? {
            type: 'question',
            knifeId,
            ask: 'watch_closely',
            hours: note.hours,
            everyHours: note.everyHours,
          }
        : null
    case 'keep_listing':
      return Number.isSafeInteger(note.sourceId) &&
        positive(note.sourceId) &&
        typeof note.store === 'string'
        ? {
            type: 'question',
            knifeId,
            ask: 'keep_listing',
            sourceId: note.sourceId,
            store: note.store,
          }
        : null
    case 'relink':
      return Number.isSafeInteger(note.sourceId) &&
        positive(note.sourceId) &&
        typeof note.store === 'string' &&
        typeof note.url === 'string' &&
        /^https?:\/\//i.test(note.url)
        ? {
            type: 'question',
            knifeId,
            ask: 'relink',
            sourceId: note.sourceId,
            store: note.store,
            url: note.url,
          }
        : null
    default:
      return null
  }
}

/** The most knives one AI summary links. */
export const DIGEST_LINKS_MAX = 20

/** A stored AI summary payload, or null when it is not one. */
export function readDigestLinks(value: unknown): DigestLinks | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (record.type !== 'digest' || !Array.isArray(record.knives)) return null
  const headline =
    typeof record.headlineKnifeId === 'string' && record.headlineKnifeId
      ? record.headlineKnifeId
      : null
  if (headline === null && record.headlineKnifeId !== null) return null
  const knives: DigestKnifeLink[] = []
  for (const item of record.knives.slice(0, DIGEST_LINKS_MAX)) {
    if (!item || typeof item !== 'object') return null
    const { knifeId, label } = item as Record<string, unknown>
    if (typeof knifeId !== 'string' || !knifeId) return null
    if (typeof label !== 'string' || !label.trim()) return null
    knives.push({ knifeId, label })
  }
  return { type: 'digest', headlineKnifeId: headline, knives }
}

/** Any stored message payload, or null when it is not one. */
export function readSystemMessagePayload(
  value: unknown,
): SystemMessagePayload | null {
  return readPriceAgentNote(value) ?? readDigestLinks(value)
}

export type TextPart = { text: string; knifeId?: string }

/** Whether `name` appears in `text` as whole words, ignoring case. */
export function containsName(text: string, name: string): boolean {
  if (!name.trim()) return false
  return new RegExp(
    `(?<![\\p{L}\\p{N}])${escapeRegExp(name)}(?![\\p{L}\\p{N}])`,
    'iu',
  ).test(text)
}

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Splits an AI summary into plain text and the knife names it links, longest
 * name first so "Vosteed Raccoon TiSlim" wins over "Vosteed Raccoon". Names
 * match whole words, ignoring case.
 */
export function splitKnifeNames(
  text: string,
  knives: readonly DigestKnifeLink[],
): TextPart[] {
  const named = knives
    .filter((knife) => knife.label.trim())
    .sort((a, b) => b.label.length - a.label.length)
  if (!named.length || !text) return text ? [{ text }] : []
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}])(?:${named.map((knife) => escapeRegExp(knife.label)).join('|')})(?![\\p{L}\\p{N}])`,
    'giu',
  )
  const parts: TextPart[] = []
  let last = 0
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0
    const knife = named.find(
      (item) => item.label.toLowerCase() === match[0].toLowerCase(),
    )
    if (!knife) continue
    if (start > last) parts.push({ text: text.slice(last, start) })
    parts.push({ text: match[0], knifeId: knife.knifeId })
    last = start + match[0].length
  }
  if (last < text.length) parts.push({ text: text.slice(last) })
  return parts
}

/** An open AI question that still waits for Yes or No. */
export function isOpenPriceQuestion(message: SystemMessage): boolean {
  return (
    message.kind === 'price-question' &&
    getSystemMessageBox(message) === 'open' &&
    !message.answer &&
    message.payload?.type === 'question'
  )
}

export function getSystemMessageBox(message: SystemMessage): SystemMessageBox {
  return message.resolvedAt || message.dismissedAt ? 'done' : 'open'
}

export function isSystemMessageUnread(message: SystemMessage): boolean {
  return getSystemMessageBox(message) === 'open' && !message.readAt
}

/** When a message last changed in a way the reader cares about. */
export function systemMessageTime(message: SystemMessage): string {
  return message.resolvedAt ?? message.dismissedAt ?? message.occurredAt
}

/** Open messages newest first; done messages most recently closed first. */
export function sortSystemMessages(
  list: readonly SystemMessage[],
): SystemMessage[] {
  return [...list].sort(
    (left, right) =>
      systemMessageTime(right).localeCompare(systemMessageTime(left)) ||
      right.id - left.id,
  )
}

/** Done messages older than the retention window, ready to delete. */
export function expiredSystemMessageIds(
  list: readonly SystemMessage[],
  now: Date,
): number[] {
  const purgeBefore = now.getTime() - SYSTEM_MESSAGE_RETENTION_DAYS * DAY_MS
  return list.flatMap((row) => {
    const closedAt = row.resolvedAt ?? row.dismissedAt
    return closedAt && Date.parse(closedAt) < purgeBefore ? [row.id] : []
  })
}

export type SystemMessageReport = {
  kind: SystemMessageKind
  /** A keyed report is recorded once: repeats of the same key are ignored. */
  key?: string
  title: string
  detail: string
  payload?: SystemMessagePayload
}

export type SystemMessageChanges = {
  create: Omit<SystemMessage, 'id'>[]
  update: SystemMessage[]
  deleteIds: number[]
}

/**
 * Records a problem: refreshes the open message of that kind, reopens a
 * dismissed one as unread, or starts a new message.
 */
export function planSystemMessageReport(
  existing: readonly SystemMessage[],
  report: SystemMessageReport,
  now: Date,
): SystemMessageChanges {
  const nowIso = now.toISOString()
  const deleteIds = expiredSystemMessageIds(existing, now)
  const key = report.key ?? null
  if (
    key !== null &&
    existing.some((row) => row.kind === report.kind && row.key === key)
  ) {
    return { create: [], update: [], deleteIds }
  }
  const current =
    key === null
      ? existing.find(
          (row) =>
            row.kind === report.kind && row.key === null && !row.resolvedAt,
        )
      : undefined
  if (current) {
    return {
      create: [],
      update: [
        {
          ...current,
          title: report.title,
          detail: report.detail,
          occurrences: current.occurrences + 1,
          occurredAt: nowIso,
          updatedAt: nowIso,
          readAt: null,
          dismissedAt: null,
        },
      ],
      deleteIds,
    }
  }
  return {
    create: [
      {
        kind: report.kind,
        key,
        title: report.title,
        detail: report.detail,
        occurrences: 1,
        occurredAt: nowIso,
        createdAt: nowIso,
        updatedAt: nowIso,
        readAt: null,
        dismissedAt: null,
        resolvedAt: null,
        payload: report.payload ?? null,
        answer: null,
      },
    ],
    update: [],
    deleteIds,
  }
}

/** Closes the unresolved message of a kind once its problem has gone away. */
export function planSystemMessageResolve(
  existing: readonly SystemMessage[],
  kind: SystemMessageKind,
  now: Date,
): SystemMessageChanges {
  const nowIso = now.toISOString()
  return {
    create: [],
    update: existing
      .filter((row) => row.kind === kind && row.key === null && !row.resolvedAt)
      .map((row) => ({ ...row, resolvedAt: nowIso, updatedAt: nowIso })),
    deleteIds: expiredSystemMessageIds(existing, now),
  }
}

/**
 * Keeps one carry question, for `day`: earlier days' questions are deleted,
 * and a day is asked about once, unless a knife is already logged for it.
 * Logging a knife closes the question. Switched off, no open question stays;
 * today's answered one does, so switching back on does not ask again.
 */
export function planCarryQuestion(
  existing: readonly SystemMessage[],
  {
    day,
    enabled,
    carried,
  }: { day: string; enabled: boolean; carried: boolean },
  now: Date,
): SystemMessageChanges {
  const nowIso = now.toISOString()
  const questions = existing.filter((row) => row.kind === 'carry-question')
  const outdated = questions.filter(
    (row) =>
      (row.key ?? '') < day ||
      (!enabled && getSystemMessageBox(row) === 'open'),
  )
  const changes: SystemMessageChanges = {
    create: [],
    update: [],
    deleteIds: [
      ...new Set([
        ...expiredSystemMessageIds(existing, now),
        ...outdated.map((row) => row.id),
      ]),
    ],
  }
  if (!enabled) return changes
  const current = questions.find((row) => row.key === day)
  if (current) {
    if (carried && !current.resolvedAt)
      changes.update.push({
        ...current,
        readAt: current.readAt ?? nowIso,
        dismissedAt: null,
        resolvedAt: nowIso,
        updatedAt: nowIso,
      })
    return changes
  }
  // A device in an earlier time zone must not bring back an older day.
  const newer = questions.some((row) => (row.key ?? '') > day)
  if (carried || newer) return changes
  changes.create.push({
    kind: 'carry-question',
    key: day,
    title: 'What are you carrying today?',
    detail: 'Pick a knife to add it to your carry log.',
    occurrences: 1,
    occurredAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
    readAt: null,
    dismissedAt: null,
    resolvedAt: null,
    payload: null,
    answer: null,
  })
  return changes
}

/** Returns the messages an inbox action changes, already updated. */
export function applySystemMessageAction(
  existing: readonly SystemMessage[],
  request: SystemMessageAction,
  now: Date,
): SystemMessage[] {
  const nowIso = now.toISOString()
  if (request.action === 'read-all') {
    return existing
      .filter(isSystemMessageUnread)
      .map((row) => ({ ...row, readAt: nowIso, updatedAt: nowIso }))
  }
  if (request.action === 'answer') {
    // Answered questions close for good: no Move back to inbox.
    return existing
      .filter((row) => row.id === request.id && isOpenPriceQuestion(row))
      .map((row) => ({
        ...row,
        answer: request.answer,
        readAt: row.readAt ?? nowIso,
        resolvedAt: nowIso,
        updatedAt: nowIso,
      }))
  }
  const ids = new Set(request.ids)
  const changed: SystemMessage[] = []
  for (const row of existing) {
    if (!ids.has(row.id)) continue
    let next = row
    switch (request.action) {
      case 'read':
        if (!row.readAt) next = { ...row, readAt: nowIso }
        break
      case 'dismiss':
        if (!row.resolvedAt && !row.dismissedAt)
          next = { ...row, dismissedAt: nowIso, readAt: row.readAt ?? nowIso }
        break
      case 'restore':
        if (!row.resolvedAt && row.dismissedAt)
          next = { ...row, dismissedAt: null, readAt: null }
        break
    }
    if (next !== row) changed.push({ ...next, updatedAt: nowIso })
  }
  return changed
}

/** Applies planned changes to an in-memory list, mirroring SQLite ids. */
export function mergeSystemMessageChanges(
  list: readonly SystemMessage[],
  changes: SystemMessageChanges,
): SystemMessage[] {
  const deleted = new Set(changes.deleteIds)
  const updated = new Map(changes.update.map((row) => [row.id, row]))
  const result = list
    .filter((row) => !deleted.has(row.id))
    .map((row) => updated.get(row.id) ?? row)
  let nextId = list.reduce((max, row) => Math.max(max, row.id), 0) + 1
  for (const row of changes.create) result.push({ ...row, id: nextId++ })
  return result
}

/** Validates a PATCH body for system messages. */
export function parseSystemMessageAction(body: unknown): SystemMessageAction {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error('Request body must be an object')
  }
  const { action, ids, id, answer } = body as Record<string, unknown>
  switch (action) {
    case 'read-all':
      return { action }
    case 'answer':
      if (!Number.isSafeInteger(id) || (id as number) <= 0)
        throw new Error('id must be a message id')
      if (answer !== 'yes' && answer !== 'no')
        throw new Error('answer must be yes or no')
      return { action, id: id as number, answer }
    case 'read':
    case 'dismiss':
    case 'restore':
      if (
        !Array.isArray(ids) ||
        ids.length === 0 ||
        ids.length > 1000 ||
        !ids.every((id) => Number.isSafeInteger(id) && id > 0)
      ) {
        throw new Error('ids must be a non-empty list of message ids')
      }
      return { action, ids: ids as number[] }
    default:
      throw new Error('Unknown inbox action')
  }
}
