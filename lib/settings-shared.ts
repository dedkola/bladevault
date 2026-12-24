export const APP_THEMES = ['light', 'dark'] as const
export const THEME_STYLES = [
  'classic',
  'modern',
  'alloy',
  'forge',
  'titanium',
  'field',
  'lumen',
  'espresso',
  'phosphor',
  'atrium',
  'ledger',
  'bench',
] as const
/**
 * These styles reuse the Modern workspace layout and only change its look;
 * Atrium, Ledger and Bench also bring their own shell. The DOM exposes them
 * as `data-theme-style="modern"` plus a `data-theme-variant`, so every Modern
 * layout rule keeps applying.
 */
export const MODERN_THEME_VARIANTS = [
  'forge',
  'titanium',
  'field',
  'lumen',
  'espresso',
  'phosphor',
  'atrium',
  'ledger',
  'bench',
] as const
/** Display names for each style, shown in Settings and under the app logo. */
export const THEME_STYLE_NAMES: Record<(typeof THEME_STYLES)[number], string> =
  {
    classic: 'Classic',
    modern: 'Modern',
    alloy: 'Alloy',
    forge: 'Forge',
    titanium: 'Titanium',
    field: 'Field',
    lumen: 'Lumen',
    espresso: 'Espresso',
    phosphor: 'Phosphor',
    atrium: 'Atrium',
    ledger: 'Ledger',
    bench: 'Bench',
  }
/** Styles that always render light and ignore the dark color mode. */
export const LIGHT_ONLY_THEME_STYLES = [
  'lumen',
  'espresso',
  'atrium',
  'bench',
] as const
/**
 * Styles that use Lumen's white, grey and orange palette. Lumen itself keeps
 * the Modern layout; the others bring their own shell. The root carries
 * `data-theme-palette="lumen"` so the Lumen colors apply to all of them.
 */
export const LUMEN_PALETTE_THEME_STYLES = ['lumen', 'atrium', 'bench'] as const
/** Styles that always render dark and ignore the light color mode. */
export const DARK_ONLY_THEME_STYLES = ['phosphor'] as const
export const START_PAGES = [
  'insights',
  'studio',
  'collection',
  'wishlist',
  'price-drops',
] as const
export type StartPage = (typeof START_PAGES)[number]

export const TIME_FORMATS = ['12h', '24h'] as const
export const DIMENSION_UNITS = ['in', 'mm', 'both'] as const
export type DimensionUnit = (typeof DIMENSION_UNITS)[number]
/**
 * Currencies a collector can show their collection in. Display only: prices
 * are never converted, and price monitoring always works in US dollars.
 */
export const COLLECTION_CURRENCIES = [
  'USD',
  'EUR',
  'GBP',
  'CHF',
  'CAD',
  'AUD',
  'NZD',
  'JPY',
  'CNY',
  'HKD',
  'TWD',
  'KRW',
  'SGD',
  'INR',
  'SEK',
  'NOK',
  'DKK',
  'PLN',
  'CZK',
  'HUF',
  'TRY',
  'ILS',
  'ZAR',
  'MXN',
  'BRL',
  'UAH',
  'RUB',
] as const
export type CollectionCurrency = (typeof COLLECTION_CURRENCIES)[number]

export type AppTheme = (typeof APP_THEMES)[number]
export type ThemeStyle = (typeof THEME_STYLES)[number]
export type ModernThemeVariant = (typeof MODERN_THEME_VARIANTS)[number]
export type ThemeFamily = 'classic' | 'modern' | 'alloy'
export type TimeFormat = (typeof TIME_FORMATS)[number]

/**
 * Styles the footer's theme quick switcher lists: every style, in the order
 * Modern, its variants, Classic, Alloy.
 */
export const QUICK_SWITCH_THEME_STYLES: readonly ThemeStyle[] = [
  'modern',
  ...MODERN_THEME_VARIANTS,
  'classic',
  'alloy',
]

export const CARD_FIELDS = [
  'bladeStyle',
  'handleMaterial',
  'specs.modelNumber',
  'specs.designer',
  'specs.country',
  'specs.price',
  'specs.bladeMaterial',
  'specs.bladeCoating',
  'specs.lockingMechanism',
  'specs.hardness',
  'specs.overallLength',
  'specs.bladeLength',
  'specs.bladeThickness',
  'specs.handleLength',
  'specs.weight',
  'care',
  'market',
] as const

export type BuiltInCardField = (typeof CARD_FIELDS)[number]
export type CardField = BuiltInCardField | `custom:${string}`

export const DEFAULT_CARD_FIELDS = [
  'bladeStyle',
  'handleMaterial',
] as const satisfies readonly CardField[]

export const DEFAULT_PINNED_CARD_FIELDS = [
  'specs.bladeMaterial',
  'specs.bladeLength',
] as const satisfies readonly CardField[]

export const CUSTOM_FIELD_TYPES = ['text', 'number', 'date'] as const

export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number]

export type CustomField = {
  id: string
  name: string
  type: CustomFieldType
}

export const COLLECTION_COLUMNS = [
  'maker',
  'steel',
  'blade',
  'weight',
  'status',
  'name',
  'modelNumber',
  'designer',
  'country',
  'price',
  'bladeStyle',
  'bladeCoating',
  'hardness',
  'lockingMechanism',
  'handleMaterial',
  'handleLength',
  'overallLength',
  'bladeThickness',
  'description',
  'sourceUrl',
  'pinned',
  'sold',
  'addedAt',
  'updatedAt',
  'images',
  'care',
  'market',
] as const
export type CollectionColumn =
  (typeof COLLECTION_COLUMNS)[number] | `custom:${string}`
export type CollectionColumnSort = {
  /** A collection column key, or `knife` for the name column. */
  key: string
  direction: 'asc' | 'desc'
}
export type CollectionDisplay = {
  columns: CollectionColumn[]
  columnWidths: Record<string, number>
  view: 'list' | 'grid'
  sort: 'newest' | 'model' | 'brand'
  density: 'gallery' | 'compact' | 'table'
  /** Table header sort; overrides `sort` while the table is shown. */
  columnSort: CollectionColumnSort | null
  /**
   * Also list wishlist-only knives (planned purchases) in the Collection,
   * marked as such. They never count toward totals, Insights or achievements.
   */
  showWishlistItems: boolean
}
export const DEFAULT_COLLECTION_DISPLAY: CollectionDisplay = {
  columns: ['maker', 'steel', 'blade', 'weight', 'status'],
  columnWidths: {},
  view: 'list',
  sort: 'newest',
  density: 'gallery',
  columnSort: null,
  showWishlistItems: false,
}

function isColumnKey(key: unknown): key is string {
  return (
    typeof key === 'string' &&
    (key === 'knife' ||
      (COLLECTION_COLUMNS as readonly string[]).includes(key) ||
      (key.startsWith('custom:') && key.length > 'custom:'.length))
  )
}

function normalizeColumnSort(value: unknown): CollectionColumnSort | null {
  if (!value || typeof value !== 'object') return null
  const { key, direction } = value as Partial<CollectionColumnSort>
  if (!isColumnKey(key) || (direction !== 'asc' && direction !== 'desc'))
    return null
  return { key, direction }
}

export function normalizeCollectionDisplay(
  value: unknown,
  fallback: CollectionDisplay = DEFAULT_COLLECTION_DISPLAY,
): CollectionDisplay {
  const input =
    value && typeof value === 'object'
      ? (value as Partial<CollectionDisplay>)
      : {}
  return {
    columns: Array.isArray(input.columns)
      ? [
          ...new Set(
            input.columns.filter(
              (column): column is CollectionColumn =>
                typeof column === 'string' &&
                ((COLLECTION_COLUMNS as readonly string[]).includes(column) ||
                  (column.startsWith('custom:') &&
                    column.length > 'custom:'.length)),
            ),
          ),
        ]
      : [...fallback.columns],
    columnWidths:
      input.columnWidths &&
      typeof input.columnWidths === 'object' &&
      !Array.isArray(input.columnWidths)
        ? Object.fromEntries(
            Object.entries(input.columnWidths)
              .filter(
                ([key, width]) =>
                  (key === 'knife' ||
                    (COLLECTION_COLUMNS as readonly string[]).includes(key) ||
                    (key.startsWith('custom:') && key.length > 7)) &&
                  typeof width === 'number' &&
                  Number.isFinite(width),
              )
              .map(([key, width]) => [
                key,
                Math.round(
                  Math.min(800, Math.max(key === 'knife' ? 140 : 48, width)),
                ),
              ]),
          )
        : { ...fallback.columnWidths },
    view:
      input.view === 'list' || input.view === 'grid'
        ? input.view
        : fallback.view,
    sort:
      input.sort === 'newest' ||
      input.sort === 'model' ||
      input.sort === 'brand'
        ? input.sort
        : fallback.sort,
    density:
      input.density === 'gallery' ||
      input.density === 'compact' ||
      input.density === 'table'
        ? input.density
        : fallback.density,
    columnSort: !('columnSort' in input)
      ? fallback.columnSort
      : normalizeColumnSort(input.columnSort),
    showWishlistItems:
      typeof input.showWishlistItems === 'boolean'
        ? input.showWishlistItems
        : fallback.showWishlistItems,
  }
}

/** Maintenance types that carry a reminder interval. */
export const CARE_TRACKS = ['sharpening', 'cleaning', 'lubrication'] as const
export type CareTrack = (typeof CARE_TRACKS)[number]

export const CARE_TRACK_NAMES: Record<CareTrack, string> = {
  sharpening: 'Sharpening',
  cleaning: 'Cleaning',
  lubrication: 'Lubrication',
}

/** Short imperative verb for badges: "Sharpen overdue · 4d". */
export const CARE_TRACK_VERBS: Record<CareTrack, string> = {
  sharpening: 'Sharpen',
  cleaning: 'Clean',
  lubrication: 'Lube',
}

/** Past participle for missing-care labels: "Not yet cleaned or lubed". */
export const CARE_TRACK_PAST: Record<CareTrack, string> = {
  sharpening: 'sharpened',
  cleaning: 'cleaned',
  lubrication: 'lubed',
}

export type MaintenanceReminderSettings = {
  /** Master switch for badges, the care filter and the Insights card. */
  enabled: boolean
  /** Days between events per track; null switches the track off. */
  intervals: Record<CareTrack, number | null>
  /** Days before the deadline a knife turns "due soon". */
  dueSoonDays: number
  /** A stropping entry resets the sharpening timer. */
  stroppingCountsAsSharpening: boolean
  skipSoldKnives: boolean
}

export const DEFAULT_MAINTENANCE_REMINDERS: MaintenanceReminderSettings = {
  enabled: true,
  intervals: { sharpening: 90, cleaning: 60, lubrication: 180 },
  dueSoonDays: 14,
  stroppingCountsAsSharpening: true,
  skipSoldKnives: true,
}

export const CARE_INTERVAL_MAX_DAYS = 3650

/**
 * Per-knife interval overrides, keyed by knife id. A missing track falls back
 * to the global interval; an explicit null switches that track off for the
 * knife.
 */
export type CareIntervalOverrides = Record<
  string,
  Partial<Record<CareTrack, number | null>>
>

/**
 * Care the user pushed back, keyed by knife id and then track. `until` is the
 * local date (YYYY-MM-DD) the job is rescheduled to; `after` is the latest
 * logged date of that care when it was pushed back, so logging the care again
 * retires the deferral.
 */
export type CareDeferral = { until: string; after: string }
export type CareDeferrals = Record<
  string,
  Partial<Record<CareTrack, CareDeferral>>
>

function normalizeCareIntervalDays(value: unknown): number | null | undefined {
  if (value === null) return null
  if (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 1 &&
    value <= CARE_INTERVAL_MAX_DAYS
  ) {
    return Math.round(value)
  }
  return undefined
}

export function normalizeMaintenanceReminders(
  value: unknown,
  fallback: MaintenanceReminderSettings = DEFAULT_MAINTENANCE_REMINDERS,
): MaintenanceReminderSettings {
  if (!value || typeof value !== 'object') {
    return {
      ...fallback,
      intervals: { ...fallback.intervals },
    }
  }
  const record = value as Record<string, unknown>
  const intervalsInput =
    record.intervals && typeof record.intervals === 'object'
      ? (record.intervals as Record<string, unknown>)
      : {}
  const intervals = {} as Record<CareTrack, number | null>
  for (const track of CARE_TRACKS) {
    const normalized =
      track in intervalsInput
        ? normalizeCareIntervalDays(intervalsInput[track])
        : undefined
    intervals[track] =
      normalized === undefined ? fallback.intervals[track] : normalized
  }
  const dueSoonDays =
    typeof record.dueSoonDays === 'number' &&
    Number.isFinite(record.dueSoonDays) &&
    record.dueSoonDays >= 0 &&
    record.dueSoonDays <= 365
      ? Math.round(record.dueSoonDays)
      : fallback.dueSoonDays
  const bool = (key: keyof MaintenanceReminderSettings) =>
    typeof record[key] === 'boolean'
      ? (record[key] as boolean)
      : (fallback[key] as boolean)
  return {
    enabled: bool('enabled'),
    intervals,
    dueSoonDays,
    stroppingCountsAsSharpening: bool('stroppingCountsAsSharpening'),
    skipSoldKnives: bool('skipSoldKnives'),
  }
}

export function normalizeCareIntervalOverrides(
  value: unknown,
): CareIntervalOverrides {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const overrides: CareIntervalOverrides = {}
  for (const [knifeId, entry] of Object.entries(
    value as Record<string, unknown>,
  )) {
    if (!knifeId || !entry || typeof entry !== 'object') continue
    const tracks: Partial<Record<CareTrack, number | null>> = {}
    for (const track of CARE_TRACKS) {
      if (!(track in (entry as Record<string, unknown>))) continue
      const normalized = normalizeCareIntervalDays(
        (entry as Record<string, unknown>)[track],
      )
      if (normalized !== undefined) tracks[track] = normalized
    }
    if (Object.keys(tracks).length > 0) overrides[knifeId] = tracks
  }
  return overrides
}

export function normalizeCareDeferrals(value: unknown): CareDeferrals {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const deferrals: CareDeferrals = {}
  for (const [knifeId, entry] of Object.entries(
    value as Record<string, unknown>,
  )) {
    if (!knifeId || !entry || typeof entry !== 'object') continue
    const tracks: Partial<Record<CareTrack, CareDeferral>> = {}
    for (const track of CARE_TRACKS) {
      const item = (entry as Record<string, unknown>)[track]
      if (!item || typeof item !== 'object') continue
      const { until, after } = item as Record<string, unknown>
      if (
        typeof until === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(until) &&
        typeof after === 'string'
      ) {
        tracks[track] = { until, after }
      }
    }
    if (Object.keys(tracks).length > 0) deferrals[knifeId] = tracks
  }
  return deferrals
}

/** How often each monitored link is checked: every 6, 12 or 24 hours. */
export const PRICE_ROUND_HOURS = [6, 12, 24] as const
export type PriceRoundHours = (typeof PRICE_ROUND_HOURS)[number]

/** [startHour, endHour) in server local time; start > end wraps midnight. */
export type ActiveHours = [number, number]

export const PRICE_MONITOR_SCOPE_KINDS = [
  'wishlist',
  'everything',
  'selected',
] as const
export type PriceMonitorScopeKind = (typeof PRICE_MONITOR_SCOPE_KINDS)[number]

/** Knives a scope can list; far above any real collection. */
export const PRICE_MONITOR_SCOPE_MAX_IDS = 20_000

/**
 * A filter on top of each knife's own mode (Auto, Always monitor, Off):
 * - wishlist (default): knives on the Wishlist, read live, so a knife added
 *   to it later is monitored too.
 * - everything: the Wishlist first; at each store the rest of the collection
 *   comes after it, at most once a day, and notifies only about a super sale.
 * - selected (Wishlist + selected): the Wishlist, read live, plus
 *   `knifeIds`. Chosen knives are checked like the Wishlist; those off the
 *   Wishlist notify only about a super sale.
 * Knives outside the scope are not checked on schedule, even with Always
 * monitor; their sources, history and modes stay as they are.
 */
export type PriceMonitorScope = {
  kind: PriceMonitorScopeKind
  knifeIds: string[]
}

export const DEFAULT_PRICE_MONITOR_SCOPE: PriceMonitorScope = {
  kind: 'wishlist',
  knifeIds: [],
}

export type PriceMonitoringSettings = {
  /** Scheduled checks; Check now works either way. */
  enabled: boolean
  /** Auto mode skips sold knives; Always monitor still covers them. */
  skipSoldKnives: boolean
  /**
   * No out-of-stock alerts for the knife's own product link (its official
   * store). Only the alert is quieted: the link is checked on schedule,
   * counts and shows as out of stock, and a restock still notifies.
   */
  ignoreOfficialOutOfStock: boolean
  /** Which knives scheduled monitoring covers; Check now works for any. */
  scope: PriceMonitorScope
  /** When the rest of the collection notifies (scope `everything`). */
  collectionPass: PriceCollectionPassSettings
  /**
   * Price checks run around the clock, store by store (store-queue.ts):
   * every monitored link is checked about every `intervalHours`, spread
   * evenly over that time.
   */
  schedule: {
    intervalHours: PriceRoundHours
    /**
     * Pages out of stock for two weeks or more are checked at most once a
     * day, so a restock is still caught within a day.
     */
    slowOutOfStock: boolean
  }
  /** Pacing per store. */
  pacing: {
    /**
     * The floor between two requests at one store; raised automatically
     * when a store slows down. Stores never wait for each other.
     */
    minGapSeconds: number
  }
  /** Which detected changes create an Inbox notification. */
  notify: PriceNotifyCategories
  /**
   * Price changes notify when they move by at least `minPercent` of the
   * previous price; 0 notifies on every price change. Stock changes ignore
   * the threshold.
   */
  thresholds: {
    /** Percent of the previous price, 0–100. */
    minPercent: number
  }
  /** Optional OpenAI-compatible AI; monitoring works without it. */
  ai: PriceAiSettings
  /** AI looks for monitored knives on other stores (needs AI connected). */
  otherStores: PriceOtherStoresSettings
}

/** Stores AI can search for monitored knives, in search order. */
export const OTHER_STORE_IDS = [
  'bladehq',
  'smkw',
  'dlttrading',
  'knifejoy',
  'northwestknives',
  'whitemountainknives',
  'amazon',
] as const
export type OtherStoreId = (typeof OTHER_STORE_IDS)[number]

export const OTHER_STORE_LABELS: Record<OtherStoreId, string> = {
  bladehq: 'Blade HQ',
  smkw: 'SMKW',
  dlttrading: 'DLT Trading',
  knifejoy: 'KnifeJoy',
  northwestknives: 'Northwest Knives',
  whitemountainknives: 'White Mountain Knives',
  amazon: 'Amazon',
}

export type PriceOtherStoresSettings = {
  /** Let AI find, verify and add monitored knives on the stores below. */
  enabled: boolean
  stores: Record<OtherStoreId, boolean>
}

/**
 * The API key is not part of these settings: it lives in a private file in
 * the vault's control folder (never in backups), see price-monitor/secrets.
 */
export type PriceAiSettings = {
  enabled: boolean
  /** OpenAI-compatible base URL, e.g. https://api.openai.com/v1 or a local Ollama. */
  baseUrl: string
  /** Model id from Discover models, or typed. */
  model: string
  /**
   * Extra HTTP headers sent with every AI request, for gateways that route
   * by header (e.g. OpenCode Go's `x-opencode-session`). Not a secret store:
   * put keys in the API key field.
   */
  headers: Record<string, string>
  /** Read the price with AI when the page parsers find none. */
  extractionFallback: boolean
  /** Let AI review store pacing (statistics and store host names only). */
  advisor: boolean
  /**
   * Let AI solve failed checks: work the page in the monitoring browser to
   * reach the price (price-monitor/solver) and choose how to recover from
   * errors within fixed limits (price-monitor/troubleshoot).
   */
  resolveErrors: boolean
  /** The model reads images: the solver may read a price from a screenshot. */
  vision: boolean
  /**
   * With resolveErrors: when a product page moved (a redirect to a category
   * or home page) or is gone (404, 410, a "not found" page), AI searches the
   * same store for the product and proposes its new link in the Inbox.
   */
  findMovedPages: boolean
  /**
   * Apply a new link AI found without asking, when the page shows the
   * knife's exact model number. Off: every new link is a question.
   */
  autoRelink: boolean
  /**
   * With resolveErrors: when the page shows another variant than the one the
   * source tracks, AI picks the right variant before the price is read.
   */
  fixVariants: boolean
  /**
   * With resolveErrors: after a bot check, one more try with fresh cookies
   * and the store's own product data. AI never solves the bot check.
   */
  retryBlocked: boolean
  /**
   * Before a price change notifies (or an implausible jump is stored), AI
   * checks it against the page; a confident rejection skips the
   * notification (price-monitor/verify).
   */
  confirmChanges: boolean
  /**
   * Unlimited mode only: AI also checks the parser's readings on a source's
   * first check and whenever the price changes; a confident mismatch marks
   * the source as needing review.
   */
  spotCheck: boolean
  /** Once a day, AI writes a short Inbox summary (price-monitor/digest). */
  dailyDigest: boolean
  /**
   * How much of a product page (KB of cleaned HTML) AI may read when it
   * reads a price. Large-context models can take most of a page.
   */
  maxPageKb: number
  /**
   * Answer ceiling (max_tokens) for models that reason before they answer.
   * It limits the answer only, not the page sent; a value above the model's
   * own answer limit is lowered automatically when the endpoint refuses it.
   */
  maxAnswerTokens: number
  /** How much AI may be used: a daily budget, or unlimited. */
  usage: PriceAiUsage
  /**
   * The AI supervisor: off, observe (plans and journals actions without
   * applying them) or act (applies them within fixed limits).
   */
  agentMode: PriceAgentMode
  /** The Chat page: same connection, its own model choice and budget. */
  chat: PriceAiChatSettings
}

export const PRICE_AI_CHAT_TOOL_MODES = ['auto', 'native', 'json'] as const
export type PriceAiChatToolMode = (typeof PRICE_AI_CHAT_TOOL_MODES)[number]

/**
 * How much a chat model may reason before it answers. Off asks endpoints
 * that support it (OpenCode) to answer right away; Low, Medium and High
 * send `reasoning_effort`, which an endpoint that refuses it does without.
 */
export const PRICE_AI_CHAT_REASONING = ['off', 'low', 'medium', 'high'] as const
export type PriceAiChatReasoning = (typeof PRICE_AI_CHAT_REASONING)[number]

export function isPriceAiChatReasoning(
  value: unknown,
): value is PriceAiChatReasoning {
  return (PRICE_AI_CHAT_REASONING as readonly unknown[]).includes(value)
}

/**
 * The Chat page. It uses the AI connection above. Each chat picks its own
 * model and reasoning on the Chat page, and new chats start with the last
 * pick; `model` and `reasoning` here are only where the first chat starts
 * (model '' = the same model). Tool mode: `native` sends the
 * vault tools as function calls, `json` asks for one JSON action per step
 * (for models without function calling), `auto` starts native and switches
 * to JSON when the endpoint refuses tools. In Limited mode chat has its own
 * daily caps (0 = no cap) and never counts against monitoring's budget.
 */
export type PriceAiChatSettings = {
  model: string
  toolMode: PriceAiChatToolMode
  /**
   * Reasoning for the first chat. Not shown in Settings: it keeps the old
   * "Let the model think" switch (on = medium).
   */
  reasoning: PriceAiChatReasoning
  dailyCalls: number
  dailyTokens: number
}

export const PRICE_AGENT_MODES = ['off', 'observe', 'act'] as const
export type PriceAgentMode = (typeof PRICE_AGENT_MODES)[number]

export const PRICE_AI_USAGE_MODES = ['limited', 'unlimited'] as const
export type PriceAiUsageMode = (typeof PRICE_AI_USAGE_MODES)[number]

/**
 * Limited: at most `dailyCalls` requests and `dailyTokens` tokens per day
 * (0 = no cap for that one), and each source uses AI at most once per
 * `sourceCooldownHours`. Unlimited: no daily caps and no per-source wait,
 * for cheap or local models that can run all day; only a source failing
 * several checks in a row waits a day before AI tries it again.
 */
export type PriceAiUsage = {
  mode: PriceAiUsageMode
  dailyCalls: number
  dailyTokens: number
  sourceCooldownHours: number
}

export type PriceCollectionPassSettings = {
  /** Percent below the regular price that counts as a super sale. */
  superSalePercent: number
}

/** The rest of the collection is checked too, after the Wishlist. */
export function isCollectionPassOn(
  settings: Partial<Pick<PriceMonitoringSettings, 'scope'>>,
): boolean {
  return settings.scope?.kind === 'everything'
}

/**
 * Some monitored knives are off the Wishlist and notify only about a super
 * sale: the rest of the collection (Everything) or the chosen knives
 * (Wishlist + selected).
 */
export function isSuperSaleRuleOn(
  settings: Partial<Pick<PriceMonitoringSettings, 'scope'>>,
): boolean {
  const kind = settings.scope?.kind
  return kind === 'everything' || kind === 'selected'
}

export type PriceNotifyCategories = {
  drop: boolean
  increase: boolean
  outOfStock: boolean
  backInStock: boolean
}

export const PRICE_MONITORING_LIMITS = {
  minGapSeconds: [30, 3600],
  minPercent: [0, 100],
  superSalePercent: [20, 90],
} as const

export const DEFAULT_PRICE_MONITORING: PriceMonitoringSettings = {
  enabled: true,
  skipSoldKnives: true,
  ignoreOfficialOutOfStock: false,
  scope: DEFAULT_PRICE_MONITOR_SCOPE,
  collectionPass: { superSalePercent: 50 },
  schedule: {
    intervalHours: 24,
    slowOutOfStock: true,
  },
  pacing: { minGapSeconds: 60 },
  notify: { drop: true, increase: false, outOfStock: false, backInStock: true },
  thresholds: { minPercent: 5 },
  ai: {
    enabled: false,
    baseUrl: '',
    model: '',
    headers: {},
    extractionFallback: true,
    advisor: true,
    resolveErrors: true,
    vision: false,
    findMovedPages: true,
    autoRelink: false,
    fixVariants: true,
    retryBlocked: true,
    confirmChanges: true,
    spotCheck: true,
    dailyDigest: true,
    maxPageKb: 200,
    maxAnswerTokens: 16_384,
    usage: {
      mode: 'limited',
      dailyCalls: 200,
      dailyTokens: 2_000_000,
      sourceCooldownHours: 24,
    },
    agentMode: 'off',
    chat: {
      model: '',
      toolMode: 'auto',
      reasoning: 'off',
      dailyCalls: 100,
      dailyTokens: 1_000_000,
    },
  },
  otherStores: {
    enabled: false,
    // New stores start off: turning one on is the user's choice.
    stores: {
      bladehq: true,
      smkw: false,
      dlttrading: false,
      knifejoy: false,
      northwestknives: false,
      whitemountainknives: false,
      amazon: false,
    },
  },
}

export const PRICE_AI_LIMITS = {
  baseUrlLength: 500,
  modelLength: 200,
  headerCount: 20,
  headerNameLength: 100,
  headerValueLength: 1000,
  maxPageKb: [8, 1000],
  maxAnswerTokens: [1024, 131_072],
  dailyCalls: [0, 1_000_000],
  dailyTokens: [0, 10_000_000_000],
  sourceCooldownHours: [1, 168],
} as const

/**
 * Headers BladeVault sets itself or that HTTP manages; custom headers may not
 * replace them (the key belongs in the API key field).
 */
const RESERVED_AI_HEADERS = new Set([
  'authorization',
  'proxy-authorization',
  'host',
  'content-length',
  'content-type',
  'connection',
  'transfer-encoding',
  'cookie',
])

/**
 * Custom AI request headers from a JSON object of string values. Returns
 * the cleaned headers, or an error message for the settings field.
 */
export function parseAiHeaders(
  value: unknown,
):
  { ok: true; headers: Record<string, string> } | { ok: false; error: string } {
  let record: unknown = value
  if (typeof value === 'string') {
    if (!value.trim()) return { ok: true, headers: {} }
    try {
      record = JSON.parse(value)
    } catch {
      return {
        ok: false,
        error: 'Enter a JSON object, e.g. {"X-Org": "acme"}.',
      }
    }
  }
  if (!record || typeof record !== 'object' || Array.isArray(record))
    return { ok: false, error: 'Enter a JSON object, e.g. {"X-Org": "acme"}.' }
  const entries = Object.entries(record as Record<string, unknown>)
  if (entries.length > PRICE_AI_LIMITS.headerCount)
    return {
      ok: false,
      error: `Use at most ${PRICE_AI_LIMITS.headerCount} headers.`,
    }
  const headers: Record<string, string> = {}
  const seen = new Set<string>()
  for (const [rawName, rawValue] of entries) {
    const name = rawName.trim()
    if (
      !name ||
      name.length > PRICE_AI_LIMITS.headerNameLength ||
      !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)
    )
      return { ok: false, error: `"${rawName}" is not a valid header name.` }
    const lower = name.toLowerCase()
    if (RESERVED_AI_HEADERS.has(lower))
      return {
        ok: false,
        error:
          lower === 'authorization'
            ? 'Put the key in the API key field instead of an Authorization header.'
            : `BladeVault sets ${name} itself.`,
      }
    if (seen.has(lower))
      return { ok: false, error: `${name} appears more than once.` }
    seen.add(lower)
    if (typeof rawValue !== 'string')
      return { ok: false, error: `The value of ${name} must be a string.` }
    const text = rawValue.trim()
    if (
      text.length > PRICE_AI_LIMITS.headerValueLength ||
      /[\u0000-\u001f\u007f]/.test(text) ||
      // fetch only sends Latin-1 header values.
      /[^\u0000-\u00ff]/.test(text)
    )
      return { ok: false, error: `The value of ${name} is not allowed.` }
    headers[name] = text
  }
  return { ok: true, headers }
}

/** Headers as shown in the settings field: compact JSON, empty when none. */
export function formatAiHeaders(headers: Record<string, string>): string {
  return Object.keys(headers).length ? JSON.stringify(headers) : ''
}

/**
 * An http(s) base URL without credentials, query or fragment, and without a
 * trailing slash; null when it is not usable. Local addresses are allowed on
 * purpose (Ollama, LM Studio).
 */
export function normalizeAiBaseUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > PRICE_AI_LIMITS.baseUrlLength) return null
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (url.username || url.password || url.search || url.hash) return null
  return url.toString().replace(/\/+$/, '')
}

/** A model id: printable, without spaces at either end. */
export function normalizeAiModel(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed.length > PRICE_AI_LIMITS.modelLength) return null
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return null
  return trimmed
}

function headersOrFallback(
  value: unknown,
  fallback: Record<string, string>,
): Record<string, string> {
  if (value === undefined) return { ...fallback }
  const parsed = parseAiHeaders(value)
  return parsed.ok ? parsed.headers : { ...fallback }
}

function normalizePriceAi(
  value: unknown,
  fallback: PriceAiSettings,
): PriceAiSettings {
  const record = plainObject(value)
  const flag = (
    key:
      | 'enabled'
      | 'extractionFallback'
      | 'advisor'
      | 'resolveErrors'
      | 'vision'
      | 'findMovedPages'
      | 'autoRelink'
      | 'fixVariants'
      | 'retryBlocked'
      | 'confirmChanges'
      | 'spotCheck'
      | 'dailyDigest',
  ) =>
    typeof record[key] === 'boolean' ? (record[key] as boolean) : fallback[key]
  let baseUrl = fallback.baseUrl
  if (typeof record.baseUrl === 'string')
    baseUrl = record.baseUrl.trim()
      ? (normalizeAiBaseUrl(record.baseUrl) ?? fallback.baseUrl)
      : ''
  return {
    enabled: flag('enabled'),
    baseUrl,
    model: normalizeAiModel(record.model) ?? fallback.model,
    headers: headersOrFallback(record.headers, fallback.headers),
    extractionFallback: flag('extractionFallback'),
    advisor: flag('advisor'),
    resolveErrors: flag('resolveErrors'),
    vision: flag('vision'),
    findMovedPages: flag('findMovedPages'),
    autoRelink: flag('autoRelink'),
    fixVariants: flag('fixVariants'),
    retryBlocked: flag('retryBlocked'),
    confirmChanges: flag('confirmChanges'),
    spotCheck: flag('spotCheck'),
    dailyDigest: flag('dailyDigest'),
    maxPageKb: boundedInteger(
      record.maxPageKb,
      PRICE_AI_LIMITS.maxPageKb,
      fallback.maxPageKb,
    ),
    maxAnswerTokens: boundedInteger(
      record.maxAnswerTokens,
      PRICE_AI_LIMITS.maxAnswerTokens,
      fallback.maxAnswerTokens,
    ),
    usage: normalizePriceAiUsage(record.usage, fallback.usage),
    agentMode: (PRICE_AGENT_MODES as readonly unknown[]).includes(
      record.agentMode,
    )
      ? (record.agentMode as PriceAgentMode)
      : fallback.agentMode,
    chat: normalizePriceAiChat(record.chat, fallback.chat),
  }
}

function normalizePriceAiChat(
  value: unknown,
  fallback: PriceAiChatSettings,
): PriceAiChatSettings {
  const record = plainObject(value)
  let model = fallback.model
  if (typeof record.model === 'string')
    model = record.model.trim()
      ? (normalizeAiModel(record.model) ?? fallback.model)
      : ''
  return {
    model,
    toolMode: (PRICE_AI_CHAT_TOOL_MODES as readonly unknown[]).includes(
      record.toolMode,
    )
      ? (record.toolMode as PriceAiChatToolMode)
      : fallback.toolMode,
    reasoning: isPriceAiChatReasoning(record.reasoning)
      ? record.reasoning
      : typeof record.allowThinking === 'boolean'
        ? record.allowThinking
          ? 'medium'
          : 'off'
        : fallback.reasoning,
    dailyCalls: boundedInteger(
      record.dailyCalls,
      PRICE_AI_LIMITS.dailyCalls,
      fallback.dailyCalls,
    ),
    dailyTokens: boundedInteger(
      record.dailyTokens,
      PRICE_AI_LIMITS.dailyTokens,
      fallback.dailyTokens,
    ),
  }
}

function normalizePriceAiUsage(
  value: unknown,
  fallback: PriceAiUsage,
): PriceAiUsage {
  const record = plainObject(value)
  return {
    mode: (PRICE_AI_USAGE_MODES as readonly unknown[]).includes(record.mode)
      ? (record.mode as PriceAiUsageMode)
      : fallback.mode,
    dailyCalls: boundedInteger(
      record.dailyCalls,
      PRICE_AI_LIMITS.dailyCalls,
      fallback.dailyCalls,
    ),
    dailyTokens: boundedInteger(
      record.dailyTokens,
      PRICE_AI_LIMITS.dailyTokens,
      fallback.dailyTokens,
    ),
    sourceCooldownHours: boundedInteger(
      record.sourceCooldownHours,
      PRICE_AI_LIMITS.sourceCooldownHours,
      fallback.sourceCooldownHours,
    ),
  }
}

function normalizeOtherStores(
  value: unknown,
  fallback: PriceOtherStoresSettings,
): PriceOtherStoresSettings {
  const record = plainObject(value)
  const stores = plainObject(record.stores)
  return {
    enabled:
      typeof record.enabled === 'boolean' ? record.enabled : fallback.enabled,
    stores: Object.fromEntries(
      OTHER_STORE_IDS.map((id) => [
        id,
        typeof stores[id] === 'boolean' ? stores[id] : fallback.stores[id],
      ]),
    ) as Record<OtherStoreId, boolean>,
  }
}

const PRICE_NOTIFY_KEYS = [
  'drop',
  'increase',
  'outOfStock',
  'backInStock',
] as const satisfies readonly (keyof PriceNotifyCategories)[]

function boundedInteger(
  value: unknown,
  [min, max]: readonly [number, number],
  fallback: number,
): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : fallback
}

/** Clamps to the range and rounds to `decimals` places. */
function boundedDecimal(
  value: unknown,
  [min, max]: readonly [number, number],
  decimals: number,
  fallback: number,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  const factor = 10 ** decimals
  return Math.min(max, Math.max(min, Math.round(value * factor) / factor))
}

function plainObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

/** The nearest of 6, 12 and 24 hours; a tie goes to the shorter. */
function nearestRoundHours(hours: number): PriceRoundHours {
  return PRICE_ROUND_HOURS.reduce((best, option) =>
    Math.abs(option - hours) < Math.abs(best - hours) ? option : best,
  )
}

/**
 * The round interval. Settings saved before rounds named a mode: Once daily
 * becomes 24 hours, Twice daily and Every 12 hours 12, Custom the nearest of
 * 6, 12 and 24, and Set times the nearest by runs per day.
 */
function normalizeRoundHours(
  schedule: Record<string, unknown>,
  fallback: PriceRoundHours,
): PriceRoundHours {
  switch (schedule.mode) {
    case 'daily':
      return 24
    case 'twice_daily':
    case 'every_12h':
      return 12
    case 'custom':
      return typeof schedule.intervalHours === 'number' &&
        Number.isFinite(schedule.intervalHours) &&
        schedule.intervalHours > 0
        ? nearestRoundHours(schedule.intervalHours)
        : fallback
    case 'slots': {
      const runs = Array.isArray(schedule.slotHours)
        ? new Set(schedule.slotHours).size
        : 0
      return runs > 0 ? nearestRoundHours(24 / runs) : fallback
    }
  }
  return (PRICE_ROUND_HOURS as readonly unknown[]).includes(
    schedule.intervalHours,
  )
    ? (schedule.intervalHours as PriceRoundHours)
    : fallback
}

function uniqueIds(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return fallback
  const ids = new Set<string>()
  for (const item of value) {
    if (typeof item !== 'string') continue
    const id = item.trim()
    if (id) ids.add(id)
    if (ids.size >= PRICE_MONITOR_SCOPE_MAX_IDS) break
  }
  return [...ids]
}

export function normalizePriceMonitorScope(
  value: unknown,
  fallback: PriceMonitorScope = DEFAULT_PRICE_MONITOR_SCOPE,
): PriceMonitorScope {
  const record = plainObject(value)
  // Whole collection (up to 2.6.4) became Everything, Wishlist first.
  const kind = record.kind === 'all' ? 'everything' : record.kind
  return {
    kind: (PRICE_MONITOR_SCOPE_KINDS as readonly unknown[]).includes(kind)
      ? (kind as PriceMonitorScopeKind)
      : fallback.kind,
    knifeIds: uniqueIds(record.knifeIds, fallback.knifeIds),
  }
}

export function normalizePriceMonitoring(
  value: unknown,
  fallback: PriceMonitoringSettings = DEFAULT_PRICE_MONITORING,
): PriceMonitoringSettings {
  const record = plainObject(value)
  const schedule = plainObject(record.schedule)
  const pacing = plainObject(record.pacing)
  const notify = plainObject(record.notify)
  const thresholds = plainObject(record.thresholds)
  const collectionPass = plainObject(record.collectionPass)
  let scope =
    'scope' in record
      ? normalizePriceMonitorScope(record.scope, fallback.scope)
      : fallback.scope
  let enabled =
    typeof record.enabled === 'boolean' ? record.enabled : fallback.enabled
  // Settings saved up to 2.6.4: the rest of the collection was a switch of
  // its own, now part of Everything. Next to Wishlist + selected it is dropped.
  if (scope.kind === 'wishlist' && collectionPass.enabled === true)
    scope = { ...scope, kind: 'everything' }
  // Stop monitoring all (up to 2.6.4) saved an empty selection.
  if (scope.kind === 'selected' && !scope.knifeIds.length) {
    scope = { ...scope, kind: 'wishlist' }
    enabled = false
  }
  return {
    enabled,
    skipSoldKnives:
      typeof record.skipSoldKnives === 'boolean'
        ? record.skipSoldKnives
        : fallback.skipSoldKnives,
    ignoreOfficialOutOfStock:
      typeof record.ignoreOfficialOutOfStock === 'boolean'
        ? record.ignoreOfficialOutOfStock
        : fallback.ignoreOfficialOutOfStock,
    scope,
    collectionPass: {
      superSalePercent: boundedInteger(
        collectionPass.superSalePercent,
        PRICE_MONITORING_LIMITS.superSalePercent,
        fallback.collectionPass.superSalePercent,
      ),
    },
    schedule: {
      intervalHours: normalizeRoundHours(
        schedule,
        fallback.schedule.intervalHours,
      ),
      slowOutOfStock:
        typeof schedule.slowOutOfStock === 'boolean'
          ? schedule.slowOutOfStock
          : fallback.schedule.slowOutOfStock,
    },
    pacing: {
      minGapSeconds: boundedInteger(
        pacing.minGapSeconds,
        PRICE_MONITORING_LIMITS.minGapSeconds,
        fallback.pacing.minGapSeconds,
      ),
    },
    notify: Object.fromEntries(
      PRICE_NOTIFY_KEYS.map((key) => [
        key,
        typeof notify[key] === 'boolean' ? notify[key] : fallback.notify[key],
      ]),
    ) as PriceNotifyCategories,
    thresholds: {
      minPercent: boundedDecimal(
        thresholds.minPercent,
        PRICE_MONITORING_LIMITS.minPercent,
        1,
        fallback.thresholds.minPercent,
      ),
    },
    ai: normalizePriceAi(record.ai, fallback.ai),
    otherStores: normalizeOtherStores(record.otherStores, fallback.otherStores),
  }
}

export type AchievementSettings = {
  /** Master switch: tracking, the Insights trophy case and the Inbox tab. */
  enabled: boolean
  /** On-screen toast (with confetti for Gold and Platinum) on each unlock. */
  celebrate: boolean
  /** Keep a note of each unlock in the Inbox. */
  inbox: boolean
  /** List secret achievements as "???" until unlocked instead of hiding them. */
  showSecret: boolean
}

export const DEFAULT_ACHIEVEMENTS: AchievementSettings = {
  enabled: true,
  celebrate: true,
  inbox: true,
  showSecret: true,
}

export function normalizeAchievementSettings(
  value: unknown,
  fallback: AchievementSettings = DEFAULT_ACHIEVEMENTS,
): AchievementSettings {
  const record =
    value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const flag = (key: keyof AchievementSettings) =>
    typeof record[key] === 'boolean' ? (record[key] as boolean) : fallback[key]
  return {
    enabled: flag('enabled'),
    celebrate: flag('celebrate'),
    inbox: flag('inbox'),
    showSecret: flag('showSecret'),
  }
}

export type BackupNotificationSettings = {
  /** Inbox message when a Google Drive backup finishes. */
  backup: boolean
  /** Inbox message when the vault was restored from Google Drive. */
  restore: boolean
}

export const DEFAULT_BACKUP_NOTIFICATIONS: BackupNotificationSettings = {
  backup: false,
  restore: false,
}

export function normalizeBackupNotificationSettings(
  value: unknown,
  fallback: BackupNotificationSettings = DEFAULT_BACKUP_NOTIFICATIONS,
): BackupNotificationSettings {
  const record =
    value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const flag = (key: keyof BackupNotificationSettings) =>
    typeof record[key] === 'boolean' ? (record[key] as boolean) : fallback[key]
  return { backup: flag('backup'), restore: flag('restore') }
}

export type PopupNotificationSettings = {
  /**
   * Master switch: new Inbox messages slide in at the top right. Off also
   * hides achievement celebrations, so nothing appears over the page.
   */
  enabled: boolean
  /** Price drops, increases and stock changes. */
  price: boolean
  /** Care reminders that become due. */
  care: boolean
  /** System messages such as failed backups and AI supervisor notes. */
  system: boolean
}

export const DEFAULT_POPUP_NOTIFICATIONS: PopupNotificationSettings = {
  enabled: true,
  price: true,
  care: true,
  system: true,
}

export function normalizePopupNotificationSettings(
  value: unknown,
  fallback: PopupNotificationSettings = DEFAULT_POPUP_NOTIFICATIONS,
): PopupNotificationSettings {
  const record =
    value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const flag = (key: keyof PopupNotificationSettings) =>
    typeof record[key] === 'boolean' ? (record[key] as boolean) : fallback[key]
  return {
    enabled: flag('enabled'),
    price: flag('price'),
    care: flag('care'),
    system: flag('system'),
  }
}

export type AppSettings = {
  collectionDisplay: CollectionDisplay
  theme: AppTheme
  themeStyle: ThemeStyle
  timeFormat: TimeFormat
  dimensionUnit: DimensionUnit
  /** Currency the collection's own prices are shown in (display only). */
  collectionCurrency: CollectionCurrency
  startPage: StartPage
  pinnedItemsFirst: boolean
  cardFields: CardField[]
  pinnedCardFields: CardField[]
  driveAutoBackupEnabled: boolean
  mcpEnabled: boolean
  mcpWriteEnabled: boolean
  /** Restrict MCP image downloads to `mcpImageHostAllowlist` when on. */
  mcpImageHostAllowlistEnabled: boolean
  mcpImageHostAllowlist: string[]
  customFields: CustomField[]
  maintenanceReminders: MaintenanceReminderSettings
  careIntervalOverrides: CareIntervalOverrides
  careDeferrals: CareDeferrals
  priceMonitoring: PriceMonitoringSettings
  achievements: AchievementSettings
  backupNotifications: BackupNotificationSettings
  popupNotifications: PopupNotificationSettings
  /** Ask in the Inbox once a day which knife is carried. */
  carryQuestion: boolean
  /** Width in px of the info panel beside the knife gallery; null = default. */
  knifeDetailPanelWidth: number | null
}

export const DEFAULT_SETTINGS: AppSettings = {
  collectionDisplay: DEFAULT_COLLECTION_DISPLAY,
  theme: 'light',
  themeStyle: 'classic',
  timeFormat: '12h',
  dimensionUnit: 'in',
  collectionCurrency: 'USD',
  startPage: 'insights',
  pinnedItemsFirst: true,
  cardFields: [...DEFAULT_CARD_FIELDS],
  pinnedCardFields: [...DEFAULT_PINNED_CARD_FIELDS],
  driveAutoBackupEnabled: false,
  mcpEnabled: true,
  mcpWriteEnabled: false,
  mcpImageHostAllowlistEnabled: false,
  mcpImageHostAllowlist: [],
  customFields: [],
  maintenanceReminders: DEFAULT_MAINTENANCE_REMINDERS,
  careIntervalOverrides: {},
  careDeferrals: {},
  priceMonitoring: DEFAULT_PRICE_MONITORING,
  achievements: DEFAULT_ACHIEVEMENTS,
  backupNotifications: DEFAULT_BACKUP_NOTIFICATIONS,
  popupNotifications: DEFAULT_POPUP_NOTIFICATIONS,
  carryQuestion: true,
  knifeDetailPanelWidth: null,
}

const MAX_IMAGE_HOSTS = 200

/**
 * Normalize an image host allowlist: accepts hosts or URLs (one per entry,
 * or a comma/newline separated string), lowercases them, drops schemes,
 * paths, ports and a leading "*.", and removes invalid or repeated entries.
 */
export function normalizeImageHostList(value: unknown): string[] {
  const entries =
    typeof value === 'string'
      ? value.split(/[\s,]+/)
      : Array.isArray(value)
        ? value.filter((entry): entry is string => typeof entry === 'string')
        : []
  const hosts: string[] = []
  for (const entry of entries) {
    const host = entry
      .trim()
      .toLowerCase()
      .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
      .replace(/[/?#].*$/, '')
      .replace(/:\d+$/, '')
      .replace(/^\*\./, '')
      .replace(/\.$/, '')
    if (
      /^(?=.{1,253}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) &&
      !hosts.includes(host)
    )
      hosts.push(host)
    if (hosts.length >= MAX_IMAGE_HOSTS) break
  }
  return hosts
}

export const KNIFE_DETAIL_PANEL_MIN = 320
export const KNIFE_DETAIL_PANEL_MAX = 960

/**
 * Accepts a finite pixel width (rounded and clamped), or an explicit null to
 * reset to the layout default. Anything else keeps the fallback.
 */
export function normalizeKnifeDetailPanelWidth(
  value: unknown,
  fallback: number | null = null,
): number | null {
  if (value === null) return null
  const width = typeof value === 'string' ? Number(value) : value
  if (typeof width !== 'number' || !Number.isFinite(width)) return fallback
  return Math.min(
    KNIFE_DETAIL_PANEL_MAX,
    Math.max(KNIFE_DETAIL_PANEL_MIN, Math.round(width)),
  )
}

export function normalizeStartPage(
  value: unknown,
  fallback: StartPage = DEFAULT_SETTINGS.startPage,
): StartPage {
  return typeof value === 'string' && START_PAGES.includes(value as StartPage)
    ? (value as StartPage)
    : fallback
}

export function normalizeThemeStyle(
  value: unknown,
  fallback: ThemeStyle = DEFAULT_SETTINGS.themeStyle,
): ThemeStyle {
  // Espresso was called Amber before it was redesigned.
  if (value === 'amber') return 'espresso'
  return typeof value === 'string' && THEME_STYLES.includes(value as ThemeStyle)
    ? (value as ThemeStyle)
    : fallback
}

export function getModernThemeVariant(
  themeStyle: ThemeStyle,
): ModernThemeVariant | undefined {
  return MODERN_THEME_VARIANTS.includes(themeStyle as ModernThemeVariant)
    ? (themeStyle as ModernThemeVariant)
    : undefined
}

/** Next style in the footer's quick-switch cycle. */
export function getNextThemeStyle(themeStyle: ThemeStyle): ThemeStyle {
  const index = QUICK_SWITCH_THEME_STYLES.indexOf(themeStyle)
  return QUICK_SWITCH_THEME_STYLES[
    (index + 1) % QUICK_SWITCH_THEME_STYLES.length
  ]
}

/** Layout family for a style: Forge, Titanium and Field use Modern's layout. */
export function getThemeFamily(themeStyle: ThemeStyle): ThemeFamily {
  return getModernThemeVariant(themeStyle)
    ? 'modern'
    : (themeStyle as ThemeFamily)
}

export function isModernThemeFamily(themeStyle: ThemeStyle): boolean {
  return getThemeFamily(themeStyle) === 'modern'
}

/** Browser chrome color (meta theme-color) for each style and mode. */
export const THEME_COLORS: Record<ThemeStyle, { light: string; dark: string }> =
  {
    classic: { light: '#fcfcfb', dark: '#18150f' },
    modern: { light: '#f5f5f7', dark: '#0d0d0f' },
    alloy: { light: '#101010', dark: '#080808' },
    forge: { light: '#f3f2ef', dark: '#0a0a0b' },
    titanium: { light: '#f4f3f6', dark: '#0c0b0f' },
    field: { light: '#ecebe4', dark: '#0f100d' },
    lumen: { light: '#ffffff', dark: '#ffffff' },
    espresso: { light: '#f8f2e7', dark: '#f8f2e7' },
    phosphor: { light: '#0d0b08', dark: '#0d0b08' },
    atrium: { light: '#ffffff', dark: '#ffffff' },
    ledger: { light: '#123d2c', dark: '#0a120e' },
    bench: { light: '#ffffff', dark: '#ffffff' },
  }

export function isLightOnlyThemeStyle(themeStyle: ThemeStyle): boolean {
  return (LIGHT_ONLY_THEME_STYLES as readonly ThemeStyle[]).includes(themeStyle)
}

export function isLumenPaletteThemeStyle(themeStyle: ThemeStyle): boolean {
  return (LUMEN_PALETTE_THEME_STYLES as readonly ThemeStyle[]).includes(
    themeStyle,
  )
}

/** Value for the root's `data-theme-palette`, or undefined for none. */
export function getThemePalette(themeStyle: ThemeStyle): 'lumen' | undefined {
  return isLumenPaletteThemeStyle(themeStyle) ? 'lumen' : undefined
}

export function isDarkOnlyThemeStyle(themeStyle: ThemeStyle): boolean {
  return (DARK_ONLY_THEME_STYLES as readonly ThemeStyle[]).includes(themeStyle)
}

/** Styles locked to one mode, where the light/dark choice does nothing. */
export function hasFixedColorMode(themeStyle: ThemeStyle): boolean {
  return isLightOnlyThemeStyle(themeStyle) || isDarkOnlyThemeStyle(themeStyle)
}

/** Whether the root should carry the `dark` class for a mode and style. */
export function isDarkThemeActive(
  theme: AppTheme,
  themeStyle: ThemeStyle,
): boolean {
  if (isDarkOnlyThemeStyle(themeStyle)) return true
  return theme === 'dark' && !isLightOnlyThemeStyle(themeStyle)
}

/**
 * Records the chosen color mode on the root and applies the `dark` class.
 * Light-only and dark-only styles keep the saved mode but render in their
 * fixed mode.
 */
export function applyThemeModeToElement(element: HTMLElement, theme: AppTheme) {
  element.dataset.themeMode = theme
  element.classList.toggle(
    'dark',
    isDarkThemeActive(theme, readThemeStyleFromElement(element)),
  )
}

/** Writes the theme style to the root element's data attributes. */
export function applyThemeStyleToElement(
  element: HTMLElement,
  themeStyle: ThemeStyle,
) {
  element.dataset.themeStyle = getThemeFamily(themeStyle)
  const variant = getModernThemeVariant(themeStyle)
  if (variant) element.dataset.themeVariant = variant
  else delete element.dataset.themeVariant
  const palette = getThemePalette(themeStyle)
  if (palette) element.dataset.themePalette = palette
  else delete element.dataset.themePalette
  // Re-apply the saved mode: a light-only style drops the `dark` class and a
  // dark-only style adds it.
  const mode = element.dataset.themeMode
  if (mode === 'light' || mode === 'dark') {
    element.classList.toggle('dark', isDarkThemeActive(mode, themeStyle))
  }
}

/** Reads the theme style back from the root element's data attributes. */
export function readThemeStyleFromElement(element: HTMLElement): ThemeStyle {
  return normalizeThemeStyle(
    element.dataset.themeVariant ?? element.dataset.themeStyle,
  )
}

export function normalizeTimeFormat(
  value: unknown,
  fallback: TimeFormat = DEFAULT_SETTINGS.timeFormat,
): TimeFormat {
  return typeof value === 'string' && TIME_FORMATS.includes(value as TimeFormat)
    ? (value as TimeFormat)
    : fallback
}

export function normalizeDimensionUnit(
  value: unknown,
  fallback: DimensionUnit = DEFAULT_SETTINGS.dimensionUnit,
): DimensionUnit {
  return typeof value === 'string' &&
    DIMENSION_UNITS.includes(value as DimensionUnit)
    ? (value as DimensionUnit)
    : fallback
}

export function normalizeCollectionCurrency(
  value: unknown,
  fallback: CollectionCurrency = DEFAULT_SETTINGS.collectionCurrency,
): CollectionCurrency {
  return typeof value === 'string' &&
    COLLECTION_CURRENCIES.includes(value as CollectionCurrency)
    ? (value as CollectionCurrency)
    : fallback
}

export function normalizeCardFields(
  value: unknown,
  fallback: readonly CardField[] = DEFAULT_CARD_FIELDS,
): CardField[] {
  if (!Array.isArray(value)) return [...fallback]

  const builtInFields = new Set<string>(CARD_FIELDS)
  const normalized: CardField[] = []
  const seen = new Set<string>()

  for (const item of value) {
    if (
      typeof item !== 'string' ||
      seen.has(item) ||
      (!builtInFields.has(item) &&
        !(item.startsWith('custom:') && item.length > 'custom:'.length))
    ) {
      continue
    }

    normalized.push(item as CardField)
    seen.add(item)
  }

  return normalized
}

export const SETTINGS_UPDATED_EVENT = 'bladevault-settings-change'
