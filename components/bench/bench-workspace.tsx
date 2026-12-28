'use client'

import {
  createContext,
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useLocalPreference } from '@/components/lumen/use-local-preference'
import { useCare } from '@/components/providers/care-provider'
import { useKnives } from '@/components/providers/knives-provider'
import {
  useMarket,
  useMarketFilter,
} from '@/components/providers/market-provider'
import { useWishlistKnives } from '@/components/providers/wishlist-provider'
import {
  usePriceChanges,
  type PriceChanges,
} from '@/components/bench/use-price-changes'
import {
  BENCH_MARKET_SORTS,
  BENCH_SORTS,
  benchCollectionHref,
  benchLinkFilters,
  readBenchLocation,
  sortBenchKnives,
  type BenchFilterChip,
  type BenchSort,
} from '@/lib/bench-collection'
import type { Knife } from '@/lib/data'
import { filterLumenKnives } from '@/lib/lumen-collection'

const COLLECTION_PATH = '/collection'
const QUERY_DELAY_MS = 250

type BenchWorkspace = {
  isLoading: boolean
  onCollection: boolean
  /** Knives the list draws from before any search or filter. */
  listed: Knife[]
  /** The list as shown: searched, filtered and sorted. */
  shown: Knife[]
  query: string
  setQuery: (value: string) => void
  /** The list filters as a query string, without the open knife. */
  filters: string
  /** Filters that came with a link, each removable. */
  linkFilters: BenchFilterChip[]
  updateFilters: (update: (params: URLSearchParams) => void) => void
  clearFilters: () => void
  sort: BenchSort
  sorts: readonly BenchSort[]
  setSort: (sort: BenchSort) => void
  /** The knife open beside its market (Collection page only). */
  openKnife: Knife | null
  open: (id: string) => void
  close: () => void
  /** Opens the next or previous knife of the list. */
  step: (delta: 1 | -1) => void
  hrefFor: (knifeId: string | null) => string
  /** Where the Collection icon leads: back to the last open knife. */
  collectionHref: string
  changes: PriceChanges
}

const BenchWorkspaceContext = createContext<BenchWorkspace | null>(null)

export function useBenchWorkspace(): BenchWorkspace {
  const value = useContext(BenchWorkspaceContext)
  if (!value) throw new Error('useBenchWorkspace needs the Bench shell')
  return value
}

/** Search text that has not reached the URL yet. */
type QueryDraft = { bases: string[]; value: string }

/**
 * The knife list behind Bench's sidebar. On the Collection page the filters
 * and the open knife live in the URL, so links, reload and Back work as in
 * every style. The sidebar stays on the other pages too; there the filters
 * are kept here and reach the URL when a knife is opened.
 */
export function BenchWorkspaceProvider({
  children,
}: {
  children: React.ReactNode
}) {
  const {
    knives,
    collectionKnives,
    isLoading,
    pinnedItemsFirst,
    collectionDisplay,
  } = useKnives()
  const { reminders, statusById: careStatusById } = useCare()
  const { available: hasMarket, byId: market } = useMarket()
  const marketFilter = useMarketFilter()
  const {
    available: hasWishlist,
    knives: wishlistKnives,
    loading: wishlistLoading,
  } = useWishlistKnives()
  const changes = usePriceChanges()
  const router = useRouter()
  const pathname = usePathname()
  const search = useSearchParams().toString()
  const onCollection = pathname === COLLECTION_PATH
  const location = useMemo(() => readBenchLocation(search), [search])

  // The last Collection state, for the other pages.
  const [kept, setKept] = useState(
    onCollection ? location : { filters: '', knifeId: null },
  )
  if (
    onCollection &&
    (kept.filters !== location.filters || kept.knifeId !== location.knifeId)
  )
    setKept(location)
  const filters = onCollection ? location.filters : kept.filters

  const linkFilters = useMemo(
    () =>
      benchLinkFilters(filters, { care: reminders.enabled, market: hasMarket }),
    [filters, reminders.enabled, hasMarket],
  )

  const urlQuery = useMemo(
    () => new URLSearchParams(filters).get('q') ?? '',
    [filters],
  )
  const [draft, setDraft] = useState<QueryDraft | null>(null)
  const draftHolds = draft !== null && draft.bases.includes(urlQuery)
  // Once the URL caught up (or a link changed it), the URL leads again.
  if (draft && (!draftHolds || draft.value === urlQuery)) setDraft(null)
  const query = draft && draftHolds ? draft.value : urlQuery
  const queryTimer = useRef(0)
  /** The search `queryTimer` is about to write. */
  const pendingQuery = useRef<string | null>(null)
  useEffect(() => () => window.clearTimeout(queryTimer.current), [])

  const writeFilters = useCallback(
    (update: (params: URLSearchParams) => void) => {
      const apply = (current: string) => {
        const params = new URLSearchParams(current)
        update(params)
        return params.toString()
      }
      // A pending search can land after leaving the page, so ask the browser
      // which page this is.
      if (window.location.pathname.replace(/\/$/, '') !== COLLECTION_PATH) {
        setKept((current) => ({ ...current, filters: apply(current.filters) }))
        return
      }
      // Read the live URL, so quick changes never overwrite each other.
      const current = readBenchLocation(window.location.search)
      window.history.replaceState(
        null,
        '',
        benchCollectionHref({ ...current, filters: apply(current.filters) }),
      )
    },
    [],
  )

  /** Writes a search still waiting for its delay right away. */
  const flushQuery = useCallback(() => {
    window.clearTimeout(queryTimer.current)
    const value = pendingQuery.current
    if (value === null) return
    pendingQuery.current = null
    const next = value.trim() ? value : ''
    setDraft(
      (current) => current && { ...current, bases: [...current.bases, next] },
    )
    writeFilters((params) => {
      if (next) params.set('q', next)
      else params.delete('q')
    })
  }, [writeFilters])

  const setQuery = useCallback(
    (value: string) => {
      setDraft((current) => ({
        bases: current?.bases ?? [urlQuery],
        value,
      }))
      window.clearTimeout(queryTimer.current)
      pendingQuery.current = value
      queryTimer.current = window.setTimeout(flushQuery, QUERY_DELAY_MS)
    },
    [urlQuery, flushQuery],
  )

  const clearFilters = useCallback(() => {
    window.clearTimeout(queryTimer.current)
    pendingQuery.current = null
    setDraft(null)
    writeFilters((params) => {
      for (const key of [...params.keys()]) params.delete(key)
    })
  }, [writeFilters])

  const [sort, setSort] = useLocalPreference<BenchSort>(
    'bladevault-bench-sort',
    BENCH_SORTS,
    hasMarket ? 'drop' : collectionDisplay.sort,
  )
  const sorts = useMemo(
    () =>
      hasMarket
        ? BENCH_SORTS
        : BENCH_SORTS.filter((value) => !BENCH_MARKET_SORTS.includes(value)),
    [hasMarket],
  )
  const activeSort = sorts.includes(sort) ? sort : collectionDisplay.sort

  const deferredQuery = useDeferredValue(query)
  const view = useMemo(
    () => new URLSearchParams(filters).get('view'),
    [filters],
  )
  const isWishlistView = hasWishlist && view === 'wishlist'
  const listed = isWishlistView ? wishlistKnives : collectionKnives
  const shown = useMemo(() => {
    const params = new URLSearchParams(filters)
    if (deferredQuery.trim()) params.set('q', deferredQuery)
    else params.delete('q')
    return sortBenchKnives(
      filterLumenKnives(
        listed,
        params,
        reminders.enabled ? careStatusById : undefined,
        marketFilter,
      ),
      activeSort,
      {
        pinnedFirst: pinnedItemsFirst && view !== 'pinned',
        market,
        changes: changes.knives,
      },
    )
  }, [
    listed,
    filters,
    deferredQuery,
    view,
    reminders.enabled,
    careStatusById,
    marketFilter,
    activeSort,
    pinnedItemsFirst,
    market,
    changes.knives,
  ])

  const knifeId = onCollection ? location.knifeId : null
  const openKnife = useMemo(
    () => knives.find((knife) => knife.id === knifeId) ?? null,
    [knives, knifeId],
  )

  const hrefFor = useCallback(
    (id: string | null) => {
      const next = new URLSearchParams(filters)
      if (query.trim()) next.set('q', query)
      else next.delete('q')
      return benchCollectionHref({ filters: next.toString(), knifeId: id })
    },
    [filters, query],
  )

  const open = useCallback(
    (id: string) => {
      const href = hrefFor(id)
      // A search typed just now belongs to the entry being left, so Back
      // brings it back.
      flushQuery()
      if (!onCollection) {
        router.push(href)
        return
      }
      const current = readBenchLocation(window.location.search).knifeId
      if (current === id) return
      // Back leaves the knife view; it does not retrace every knife opened.
      if (current) window.history.replaceState(null, '', href)
      else window.history.pushState(null, '', href)
    },
    [flushQuery, hrefFor, onCollection, router],
  )

  const close = useCallback(() => {
    if (!onCollection) return
    flushQuery()
    window.history.pushState(null, '', hrefFor(null))
  }, [flushQuery, hrefFor, onCollection])

  const step = useCallback(
    (delta: 1 | -1) => {
      if (!onCollection || !shown.length) return
      const current = readBenchLocation(window.location.search).knifeId
      const index = shown.findIndex((knife) => knife.id === current)
      // Nothing open yet: the first step lands on the first knife.
      const next =
        index < 0
          ? shown[0]
          : shown[Math.min(shown.length - 1, Math.max(0, index + delta))]
      open(next.id)
    },
    [onCollection, open, shown],
  )

  const value: BenchWorkspace = {
    isLoading: isLoading || (isWishlistView && wishlistLoading),
    onCollection,
    listed,
    shown,
    query,
    setQuery,
    filters,
    linkFilters,
    updateFilters: writeFilters,
    clearFilters,
    sort: activeSort,
    sorts,
    setSort,
    openKnife,
    open,
    close,
    step,
    hrefFor,
    // From another page, back to the knife last open; on Collection itself
    // the icon closes the knife and shows the latest price changes.
    collectionHref: hrefFor(onCollection ? null : kept.knifeId),
    changes,
  }
  return (
    <BenchWorkspaceContext.Provider value={value}>
      {children}
    </BenchWorkspaceContext.Provider>
  )
}
