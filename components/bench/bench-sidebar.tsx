'use client'

import { useCallback, useEffect, useMemo, useRef } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  GalleryVertical,
  Heart,
  History,
  LayoutDashboard,
  Library,
  Mail,
  MessageSquare,
  Pin,
  PocketKnife,
  Search,
  TrendingDown,
  Wrench,
  X,
} from 'lucide-react'
import { CompareIcon } from '@/components/icons/compare-icon'
import { OPEN_GLOBAL_SEARCH_EVENT } from '@/components/global-knife-search'
import { KnifePhoto } from '@/components/lumen/knife-photo'
import {
  CarryNavBadge,
  carryNavLabel,
  useCarryNavState,
} from '@/components/carry/carry-nav-count'
import { useCareInbox } from '@/components/providers/care-inbox-provider'
import { useComparisons } from '@/components/providers/comparisons-provider'
import { useKnives } from '@/components/providers/knives-provider'
import { useMarket } from '@/components/providers/market-provider'
import {
  formatNavCount,
  useWishlistNavCounts,
  wishlistCountLabel,
} from '@/components/wishlist/wishlist-nav-count'
import { useBenchWorkspace } from '@/components/bench/bench-workspace'
import {
  BENCH_SORT_LABELS,
  benchChange,
  type BenchSort,
} from '@/lib/bench-collection'
import type { Knife } from '@/lib/data'
import { isEditableKeyTarget } from '@/lib/keyboard-targets'
import { formatCollectionPrice } from '@/lib/lumen-collection'
import type { KnifeMarketSummary } from '@/lib/market-status'
import { formatMoney } from '@/lib/price-monitor/money'
import { hasServerRuntime } from '@/lib/runtime-capabilities'

const sections = [
  { href: '/insights', label: 'Insights', icon: LayoutDashboard },
  { href: '/inbox', label: 'Inbox', icon: Mail },
  { href: '/collection', label: 'Collection', icon: Library },
  { href: '/carry', label: 'Carry', icon: PocketKnife },
  { href: '/studio', label: 'Studio', icon: GalleryVertical },
  { href: '/compare', label: 'Compare', icon: CompareIcon },
  { href: '/wishlist', label: 'Wishlist', icon: Heart },
  { href: '/price-drops', label: 'Price Drops', icon: TrendingDown },
  { href: '/chat', label: 'Chat', icon: MessageSquare },
  { href: '/maintenance', label: 'Maintenance', icon: Wrench },
  { href: '/logs', label: 'History', icon: History },
] as const
/** Pages that need the server, which the static app does not have. */
const SERVER_ONLY: readonly string[] = ['/wishlist', '/price-drops', '/chat']

/** The workspace sections as one row of icons. */
export function BenchSections() {
  const pathname = usePathname()
  const { collectionHref } = useBenchWorkspace()
  const { active } = useComparisons()
  const compareCount = active?.ids.length ?? 0
  const wishlist = useWishlistNavCounts()
  const carryLabel = carryNavLabel(useCarryNavState())
  const { visible: inboxVisible, unreadCount: inboxUnread } = useCareInbox()
  return (
    <nav aria-label="Main navigation" data-bench-sections>
      {sections
        .filter(({ href }) => !SERVER_ONLY.includes(href) || hasServerRuntime())
        .filter(({ href }) => href !== '/inbox' || inboxVisible)
        .map(({ href, label, icon: Icon }) => {
          const selected = pathname === href || pathname.startsWith(href + '/')
          const detail =
            href === '/compare' && compareCount > 0
              ? `${compareCount} in comparison`
              : href === '/inbox' && inboxUnread > 0
                ? `${inboxUnread} unread`
                : href === '/wishlist' && wishlist.total > 0
                  ? wishlistCountLabel(wishlist.total, wishlist.onSale)
                  : href === '/carry'
                    ? carryLabel
                    : null
          const text = detail ? `${label}, ${detail}` : label
          return (
            <Link
              key={href}
              href={href === '/collection' ? collectionHref : href}
              aria-label={text}
              title={text}
              aria-current={selected ? 'page' : undefined}
            >
              <Icon aria-hidden="true" />
              {href === '/compare' && compareCount > 0 && (
                <small aria-hidden="true">{formatNavCount(compareCount)}</small>
              )}
              {href === '/carry' && <CarryNavBadge as="small" />}
              {href === '/inbox' && inboxUnread > 0 && (
                <small aria-hidden="true" data-bench-unread>
                  {inboxUnread > 9 ? '9+' : inboxUnread}
                </small>
              )}
            </Link>
          )
        })}
    </nav>
  )
}

/**
 * The knife list that drives Bench: search, type filters, sort order and one
 * row per knife with its best price and 30-day change. It stays on the left
 * of every page; opening a knife shows it beside its market.
 */
export function BenchSidebar() {
  const workspace = useBenchWorkspace()
  const {
    isLoading,
    onCollection,
    listed,
    shown,
    query,
    setQuery,
    filters,
    linkFilters,
    updateFilters,
    clearFilters,
    openKnife,
    open,
    close,
    step,
    hrefFor,
  } = workspace
  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const listLinkRef = useRef<HTMLAnchorElement>(null)
  /** Phones hide the field away from the list; focus it once it shows. */
  const focusWhenShown = useRef(false)
  /** The arrows already picked a knife, so Enter must not jump to the top. */
  const stepped = useRef(false)
  const openId = openKnife?.id ?? null

  const focusSearch = useCallback(() => {
    const input = searchRef.current
    if (!input) return
    if (input.offsetParent === null) {
      focusWhenShown.current = true
      if (onCollection) close()
      else listLinkRef.current?.click()
      return
    }
    input.focus()
    input.select()
  }, [close, onCollection])

  useEffect(() => {
    if (!focusWhenShown.current) return
    const input = searchRef.current
    if (!input || input.offsetParent === null) return
    focusWhenShown.current = false
    input.focus()
  }, [onCollection, openId])

  // This style has no floating search: ⌘K, / and the footer's Search button
  // all land in the sidebar.
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey) return
      const command =
        (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k'
      const slash =
        event.key === '/' &&
        !event.metaKey &&
        !event.ctrlKey &&
        !isEditableKeyTarget(event.target)
      if (!command && !slash) return
      // An open dialog or menu keeps the keyboard.
      if (
        event.target instanceof Element &&
        event.target.closest('[role="dialog"], [role="menu"], [role="listbox"]')
      )
        return
      event.preventDefault()
      focusSearch()
    }
    window.addEventListener('keydown', handleKey)
    window.addEventListener(OPEN_GLOBAL_SEARCH_EVENT, focusSearch)
    return () => {
      window.removeEventListener('keydown', handleKey)
      window.removeEventListener(OPEN_GLOBAL_SEARCH_EVENT, focusSearch)
    }
  }, [focusSearch])

  // Opening a knife from the price feed or closing one removes the button
  // that had the focus; its row takes it over, so the keyboard stays put.
  const lastOpen = useRef({ openId, isLoading })
  useEffect(() => {
    const last = lastOpen.current
    lastOpen.current = { openId, isLoading }
    if (last.isLoading || last.openId === openId) return
    if (document.activeElement !== document.body) return
    const row = listRef.current?.querySelector<HTMLElement>(
      `[data-bench-row="${CSS.escape(openId ?? last.openId ?? '')}"]`,
    )
    if (row) row.focus()
    // Filtered out of the list. A phone would open its keyboard for this.
    else if (window.matchMedia('(min-width: 768px)').matches)
      searchRef.current?.focus()
  }, [openId, isLoading])

  // Keep the open knife's row in sight while stepping through the list.
  useEffect(() => {
    if (!openId) return
    listRef.current
      ?.querySelector(`[data-bench-row="${CSS.escape(openId)}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  }, [openId])

  const params = useMemo(() => new URLSearchParams(filters), [filters])
  const type = params.get('knifeType')
  const pinned = params.get('view') === 'pinned'
  const setType = (value: 'folding' | 'fixed' | null) =>
    updateFilters((next) => {
      if (value && next.get('knifeType') !== value) next.set('knifeType', value)
      else next.delete('knifeType')
    })
  const togglePinned = () =>
    updateFilters((next) => {
      if (next.get('view') === 'pinned') next.delete('view')
      else next.set('view', 'pinned')
    })
  const chips = [
    {
      label: 'All',
      on: !type && !pinned,
      toggle: () =>
        updateFilters((next) => {
          next.delete('knifeType')
          if (next.get('view') === 'pinned') next.delete('view')
        }),
    },
    {
      label: 'Folding',
      on: type === 'folding',
      toggle: () => setType('folding'),
    },
    { label: 'Fixed', on: type === 'fixed', toggle: () => setType('fixed') },
    { label: 'Pinned', on: pinned, toggle: togglePinned },
  ]
  const count =
    shown.length === listed.length
      ? `${listed.length} ${listed.length === 1 ? 'knife' : 'knives'}`
      : `${shown.length} of ${listed.length}`

  return (
    <aside aria-label="Find a knife" data-bench-sidebar>
      <BenchSections />
      {/* Phones show the list only on Collection; ⌘K goes there by this link,
          which a form with unsaved changes can stop like any other. */}
      <Link
        ref={listLinkRef}
        href={hrefFor(null)}
        prefetch={false}
        hidden
        tabIndex={-1}
      >
        All knives
      </Link>
      <div data-bench-find>
        <div data-bench-search role="search">
          <Search aria-hidden="true" />
          <input
            ref={searchRef}
            type="text"
            value={query}
            aria-label="Search knives"
            aria-keyshortcuts="/ Meta+K Control+K"
            placeholder="Model, maker, steel, lock…"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              stepped.current = false
              setQuery(event.target.value)
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return
              if (event.key === 'Escape') {
                if (query) setQuery('')
                else event.currentTarget.blur()
              } else if (event.key === 'Enter') {
                // Clicks the row's link, so a form with unsaved changes on
                // this page can still ask before it is left.
                if (!stepped.current)
                  listRef.current
                    ?.querySelector<HTMLElement>('[data-bench-row]')
                    ?.click()
              } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault()
                if (!onCollection) return
                stepped.current = true
                step(event.key === 'ArrowDown' ? 1 : -1)
              }
            }}
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setQuery('')
                searchRef.current?.focus()
              }}
            >
              <X aria-hidden="true" />
            </button>
          )}
        </div>
        <div data-bench-chips role="group" aria-label="Quick filters">
          {chips.map((chip) => (
            <button
              key={chip.label}
              type="button"
              aria-pressed={chip.on}
              onClick={chip.toggle}
            >
              {chip.label}
            </button>
          ))}
          {linkFilters.map((chip) => (
            <button
              key={`${chip.key}:${chip.value}`}
              type="button"
              data-removable
              aria-label={`Remove filter: ${chip.label}`}
              title={`Remove filter: ${chip.label}`}
              onClick={() =>
                updateFilters((next) => next.delete(chip.key, chip.value))
              }
            >
              <span>{chip.label}</span>
              <X aria-hidden="true" />
            </button>
          ))}
        </div>
        <div data-bench-listhead>
          <span role="status">{isLoading ? 'Loading…' : count}</span>
          <select
            aria-label="Sort knives"
            value={workspace.sort}
            onChange={(event) =>
              workspace.setSort(event.target.value as BenchSort)
            }
          >
            {workspace.sorts.map((value) => (
              <option key={value} value={value}>
                {BENCH_SORT_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <ul data-bench-list ref={listRef}>
        {shown.map((knife) => (
          <li key={knife.id}>
            <BenchRow
              knife={knife}
              selected={knife.id === openId}
              href={hrefFor(knife.id)}
              change={workspace.changes.knives.get(knife.id)}
              onOpen={() => open(knife.id)}
            />
          </li>
        ))}
        {!isLoading && shown.length === 0 && (
          <li data-bench-empty>
            {listed.length === 0 ? (
              <>
                <p>No knives here yet.</p>
                <Link href="/add">Add a knife</Link>
              </>
            ) : (
              <>
                <p>No knives match this search.</p>
                <button type="button" onClick={clearFilters}>
                  Clear search and filters
                </button>
              </>
            )}
          </li>
        )}
      </ul>
    </aside>
  )
}

function BenchRow({
  knife,
  selected,
  href,
  change,
  onOpen,
}: {
  knife: Knife
  selected: boolean
  href: string
  change: number | undefined
  onOpen: () => void
}) {
  const { byId: market } = useMarket()
  const meta = [knife.brand, knife.specs.modelNumber, knife.specs.bladeMaterial]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join(' · ')
  return (
    <Link
      href={href}
      prefetch={false}
      data-bench-row={knife.id}
      data-sold={knife.sold || undefined}
      aria-current={selected || undefined}
      onClick={(event) => {
        // A modified click still opens a new tab or window.
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          return
        event.preventDefault()
        onOpen()
      }}
    >
      <span data-bench-thumb aria-hidden="true">
        <KnifePhoto knife={knife} sizes="64px" />
      </span>
      <span data-bench-row-text>
        <b>
          <span>{knife.name}</span>
          {knife.pinned && (
            <>
              <Pin aria-hidden="true" />
              <span className="sr-only">pinned</span>
            </>
          )}
          {knife.wishlistOnly && (
            <>
              <Heart aria-hidden="true" />
              <span className="sr-only">on the wishlist, not bought yet</span>
            </>
          )}
        </b>
        <small>{meta}</small>
      </span>
      <BenchRowPrice
        knife={knife}
        market={market.get(knife.id)}
        change={change}
      />
    </Link>
  )
}

/** Best store price with its 30-day change, or the knife's recorded price. */
function BenchRowPrice({
  knife,
  market,
  change,
}: {
  knife: Knife
  market: KnifeMarketSummary | undefined
  change: number | undefined
}) {
  const { collectionCurrency } = useKnives()
  if (knife.sold)
    return (
      <span data-bench-row-price>
        <small>Sold</small>
      </span>
    )
  if (market?.outOfStock)
    return (
      <span data-bench-row-price>
        <small data-tone="stock">Out of stock</small>
      </span>
    )
  if (market && market.bestPriceMinor !== null && market.currency) {
    const moved = benchChange(change)
    return (
      <span data-bench-row-price>
        <b>{formatMoney(market.bestPriceMinor, market.currency)}</b>
        {moved ? (
          <small data-tone={moved.direction}>
            <span aria-hidden="true">{moved.text}</span>
            <span className="sr-only">{moved.spoken}</span>
          </small>
        ) : (
          <small title="No change in 30 days">
            <span aria-hidden="true">–</span>
            <span className="sr-only">no change in 30 days</span>
          </small>
        )}
      </span>
    )
  }
  const recorded = knife.specs.price?.trim()
  if (!recorded) return null
  return (
    <span data-bench-row-price data-recorded>
      <b>{formatCollectionPrice(recorded, collectionCurrency)}</b>
      {market && <small>Regular</small>}
    </span>
  )
}
