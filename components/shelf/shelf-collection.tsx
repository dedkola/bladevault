'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Dialog } from '@base-ui/react/dialog'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Heart,
} from 'lucide-react'
import { useKnives } from '@/components/providers/knives-provider'
import { useCare } from '@/components/providers/care-provider'
import { useMarketFilter } from '@/components/providers/market-provider'
import { KnifePhoto } from '@/components/lumen/knife-photo'
import {
  useLumenCollection,
  useLumenKnifeActions,
} from '@/components/lumen/use-lumen-collection'
import { useKnifeDetail } from '@/components/lumen/use-knife-detail'
import { InspectorTabs } from '@/components/inspector-tabs'
import { CollectionChipFilter } from '@/components/collection-chip-filter'
import type { Knife } from '@/lib/data'
import { formatDimension, formatWeight } from '@/lib/measurements'
import { buildChipFilterFields } from '@/lib/chip-filter-fields'
import { CARE_KIND_PARAM, careKindChip } from '@/lib/maintenance-due'
import {
  countAddedByMonth,
  countFacet,
  formatCollectionPrice,
  formatMoney,
  formatMoneyTotal,
  formatShortDate,
  LUMEN_STATUS_PARAM,
  sortLumenKnives,
  summarizeCollectionValue,
} from '@/lib/lumen-collection'

const SHELF_SIZE = 12
const HERO_INTERVAL_MS = 7000

type Shelf = { title: string; knives: Knife[]; href: string }

function allHref(key?: string, value?: string) {
  const params = new URLSearchParams({ all: '1' })
  if (key && value) params.set(key, value)
  return `/collection?${params}`
}

export function ShelfCollection() {
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const collection = useLumenCollection()
  const focusId = params.get('focus')
  const isAll = params.get('all') === '1'

  // The focus view steps through the sorted list (filtered on All knives).
  const context = collection.filtered
  const focusIndex = context.findIndex((knife) => knife.id === focusId)
  const focusKnife =
    focusIndex >= 0
      ? context[focusIndex]
      : (collection.knives.find((knife) => knife.id === focusId) ?? null)

  const focusHref = (id: string) => {
    const next = new URLSearchParams(params.toString())
    next.set('focus', id)
    return `/collection?${next}`
  }

  const setFocus = (id: string | null) => {
    const next = new URLSearchParams(params.toString())
    if (id) next.set('focus', id)
    else next.delete('focus')
    const query = next.toString()
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false })
  }

  return (
    <>
      {isAll ? (
        <ShelfAllKnives collection={collection} focusHref={focusHref} />
      ) : (
        <ShelfHome
          knives={collection.listedKnives}
          wishlistKnives={collection.wishlistKnives}
          isLoading={collection.isLoading}
          focusHref={focusHref}
        />
      )}
      <ShelfFocus
        knife={focusKnife}
        hasPrevious={focusIndex > 0}
        hasNext={focusIndex >= 0 && focusIndex < context.length - 1}
        onStep={(delta) => {
          const next = context[focusIndex + delta]
          if (next) setFocus(next.id)
        }}
        onClose={() => setFocus(null)}
      />
    </>
  )
}

type FocusHref = (id: string) => string

function ShelfHome({
  knives,
  wishlistKnives,
  isLoading,
  focusHref,
}: {
  knives: Knife[]
  wishlistKnives: Knife[]
  isLoading: boolean
  focusHref: FocusHref
}) {
  const { collectionCurrency } = useKnives()
  const newest = useMemo(
    () => sortLumenKnives(knives, 'newest', false),
    [knives],
  )
  // The hero and the numbers are about knives you own; the rails below may
  // also list planned purchases when Settings shows them in Collection.
  const owned = useMemo(
    () => knives.filter((knife) => !knife.wishlistOnly),
    [knives],
  )
  const ownedNewest = useMemo(
    () => newest.filter((knife) => !knife.wishlistOnly),
    [newest],
  )
  const featured = useMemo(() => {
    const pinned = ownedNewest.filter((knife) => knife.pinned)
    return (pinned.length ? pinned : ownedNewest).slice(0, 6)
  }, [ownedNewest])
  const value = useMemo(
    () =>
      summarizeCollectionValue(
        knives.filter((knife) => !knife.sold && !knife.wishlistOnly),
        collectionCurrency,
      ),
    [knives, collectionCurrency],
  )
  const valueTotal = value && formatMoneyTotal(value.total, value.currency)
  const valueTitle = value
    ? formatMoney(value.total, value.currency)
    : undefined
  const topBrand = useMemo(
    () => countFacet(owned, (knife) => knife.brand)[0]?.value,
    [owned],
  )
  const newestSteel = ownedNewest.find((knife) =>
    knife.specs.bladeMaterial?.trim(),
  )?.specs.bladeMaterial
  const months = useMemo(() => countAddedByMonth(owned, 7), [owned])
  const steels = useMemo(
    () => countFacet(owned, (knife) => knife.specs.bladeMaterial),
    [owned],
  )
  const shelves = useMemo(() => {
    const result: Shelf[] = [
      { title: 'Recently added', knives: newest, href: allHref() },
    ]
    const pinned = newest.filter((knife) => knife.pinned)
    if (pinned.length > 1)
      result.push({
        title: 'Pinned',
        knives: pinned,
        href: allHref('view', 'pinned'),
      })
    // Everything on the Wishlist page, whatever Settings shows in Collection.
    if (wishlistKnives.length)
      result.push({
        title: 'Wishlist',
        knives: sortLumenKnives(wishlistKnives, 'newest', false),
        href: allHref('view', 'wishlist'),
      })
    const groups: [string, string, (knife: Knife) => string | undefined][] = [
      ['lockingMechanism', 'lock', (knife) => knife.specs.lockingMechanism],
      ['brand', 'brand', (knife) => knife.brand],
      ['bladeStyle', 'style', (knife) => knife.bladeStyle],
    ]
    for (const [key, kind, getValue] of groups) {
      const top = countFacet(knives, getValue)[0]
      if (!top || top.count < 2 || top.count === knives.length) continue
      result.push({
        title:
          kind === 'lock'
            ? /lock/i.test(top.value)
              ? `${top.value}s`
              : `${top.value} locks`
            : kind === 'style'
              ? `${top.value} blades`
              : top.value,
        knives: newest.filter((knife) => getValue(knife)?.trim() === top.value),
        href: allHref(key, top.value),
      })
    }
    return result
  }, [knives, newest, wishlistKnives])

  if (isLoading) {
    return (
      <div data-shelf-wrap>
        <div data-shelf-hero data-loading aria-busy="true">
          <div data-shelf-hero-art />
        </div>
      </div>
    )
  }

  if (knives.length === 0) {
    return (
      <div data-shelf-wrap>
        <h1 className="sr-only">Home</h1>
        <section data-shelf-empty>
          <p data-shelf-eyebrow>Your vault</p>
          <h2>Start your collection.</h2>
          <p>Add a knife by hand or import it from a product page.</p>
          <Link href="/add" data-shelf-button="accent">
            Add your first knife
          </Link>
        </section>
      </div>
    )
  }

  const maxMonth = Math.max(1, ...months.map((month) => month.count))
  return (
    <div data-shelf-wrap>
      <h1 className="sr-only">Home</h1>
      <ShelfHero featured={featured} focusHref={focusHref} />
      <section data-shelf-band aria-label="Collection at a glance">
        <div>
          <b>{owned.length}</b>
          <span>Knives in vault</span>
        </div>
        <div>
          <b title={valueTitle}>
            {valueTotal ? (
              <>
                {valueTotal.value}
                {/* "CHF 12,500" would not fit the band; show "12,500 CHF". */}
                {valueTotal.code && <small> {valueTotal.code}</small>}
              </>
            ) : (
              '—'
            )}
          </b>
          <span>Estimated value</span>
        </div>
        <div>
          <b>{topBrand ?? '—'}</b>
          <span>Most collected brand</span>
        </div>
        <div>
          <b>{newestSteel ?? '—'}</b>
          <span>Newest steel added</span>
        </div>
        <div>
          <div
            data-shelf-spark
            role="img"
            aria-label={`Additions per month: ${months
              .map((month) => `${month.label} ${month.count}`)
              .join(', ')}`}
          >
            {months.map((month, index) => (
              <i
                key={month.label}
                data-current={index === months.length - 1 || undefined}
                style={{
                  height: `${Math.max(8, (month.count / maxMonth) * 100)}%`,
                }}
              />
            ))}
          </div>
          <span>Additions, last 7 months</span>
        </div>
      </section>
      {shelves.map((shelf, index) => (
        <ShelfRail
          key={shelf.title}
          shelf={shelf}
          eager={index === 0}
          focusHref={focusHref}
        />
      ))}
      {steels.length > 0 && (
        <section data-shelf-section aria-labelledby="shelf-steels">
          <div data-shelf-section-head>
            <h2 id="shelf-steels">Browse by steel</h2>
          </div>
          <div data-shelf-tags>
            {steels.map((steel) => (
              <Link
                key={steel.value}
                href={allHref('bladeMaterial', steel.value)}
              >
                {steel.value}
                <small>{steel.count}</small>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

function ShelfHero({
  featured,
  focusHref,
}: {
  featured: Knife[]
  focusHref: FocusHref
}) {
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const current = featured[Math.min(index, featured.length - 1)]

  useEffect(() => {
    if (paused || featured.length < 2) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const timer = window.setInterval(
      () => setIndex((value) => (value + 1) % featured.length),
      HERO_INTERVAL_MS,
    )
    return () => window.clearInterval(timer)
  }, [featured.length, paused])

  if (!current) return null
  return (
    <section
      data-shelf-hero
      aria-roledescription="carousel"
      aria-label="Featured knives"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div data-shelf-hero-media>
        <Link
          href={focusHref(current.id)}
          scroll={false}
          data-shelf-hero-art
          aria-label={`View ${current.name}`}
        >
          <KnifePhoto
            key={current.id}
            knife={current}
            sizes="(max-width: 860px) 100vw, 58vw"
            priority
          />
        </Link>
        {featured.length > 1 && (
          <div data-shelf-dots role="group" aria-label="Choose featured knife">
            {featured.map((knife, dot) => (
              <button
                key={knife.id}
                type="button"
                aria-label={`Show ${knife.name}`}
                aria-pressed={dot === index}
                onClick={() => setIndex(dot)}
              />
            ))}
          </div>
        )}
      </div>
      <div data-shelf-hero-text aria-live={paused ? 'polite' : 'off'}>
        <p data-shelf-eyebrow>
          {current.pinned ? 'Pinned · in rotation' : 'Recently added'}
        </p>
        <h2>{current.name}</h2>
        <p data-shelf-by>
          {[current.brand, current.bladeStyle].filter(Boolean).join(' · ')}
        </p>
        <HeroStrip knife={current} />
        <div data-shelf-actions>
          <Link
            href={focusHref(current.id)}
            scroll={false}
            data-shelf-button="accent"
          >
            View knife
          </Link>
          <Link
            href={`/collection/${encodeURIComponent(current.id)}?edit=1`}
            data-shelf-button
          >
            Edit
          </Link>
          <CompareButton knife={current} />
        </div>
      </div>
    </section>
  )
}

function HeroStrip({ knife }: { knife: Knife }) {
  const { dimensionUnit, collectionCurrency } = useKnives()
  return (
    <dl data-shelf-strip>
      <div>
        <dt>Steel</dt>
        <dd>{knife.specs.bladeMaterial || '—'}</dd>
      </div>
      <div>
        <dt>Blade</dt>
        <dd>
          {formatDimension(knife.specs.bladeLength, dimensionUnit) || '—'}
        </dd>
      </div>
      <div>
        <dt>Weight</dt>
        <dd>{formatWeight(knife.specs.weight, dimensionUnit) || '—'}</dd>
      </div>
      <div>
        <dt>Value</dt>
        <dd>
          {knife.specs.price
            ? formatCollectionPrice(knife.specs.price, collectionCurrency)
            : '—'}
        </dd>
      </div>
    </dl>
  )
}

function CompareButton({ knife }: { knife: Knife }) {
  const actions = useLumenKnifeActions()
  const inCompare = actions.isInCompare(knife.id)
  return (
    <button
      type="button"
      data-shelf-button
      aria-pressed={inCompare}
      disabled={actions.compareUnavailable}
      onClick={() => void actions.compare([knife.id])}
    >
      {inCompare ? 'In comparison' : 'Compare'}
    </button>
  )
}

function ShelfCard({
  knife,
  eager,
  focusHref,
}: {
  knife: Knife
  eager?: boolean
  focusHref: FocusHref
}) {
  const { collectionCurrency } = useKnives()
  return (
    <Link
      href={focusHref(knife.id)}
      scroll={false}
      data-shelf-card
      data-knife-card={knife.id}
    >
      <span data-shelf-card-photo>
        {knife.sold ? (
          <span data-shelf-badge="sold">Sold</span>
        ) : knife.wishlistOnly ? (
          <span
            data-shelf-badge="wishlist"
            role="img"
            aria-label="On your wishlist"
            title="On your wishlist, not bought yet"
          >
            <Heart aria-hidden="true" />
          </span>
        ) : (
          knife.pinned && <span data-shelf-badge>Pinned</span>
        )}
        <KnifePhoto
          knife={knife}
          sizes="(max-width: 860px) 62vw, 240px"
          priority={eager}
        />
      </span>
      <span data-shelf-card-title>{knife.name}</span>
      <span data-shelf-card-sub>
        <span>{knife.brand}</span>
        {knife.specs.price && (
          <b>{formatCollectionPrice(knife.specs.price, collectionCurrency)}</b>
        )}
      </span>
    </Link>
  )
}

function ShelfRail({
  shelf,
  eager,
  focusHref,
}: {
  shelf: Shelf
  eager: boolean
  focusHref: FocusHref
}) {
  const railRef = useRef<HTMLDivElement>(null)
  const id = `shelf-${shelf.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
  const scroll = (direction: number) =>
    railRef.current?.scrollBy({
      left: direction * Math.max(240, railRef.current.clientWidth * 0.8),
      behavior: 'smooth',
    })
  return (
    <section data-shelf-section aria-labelledby={id}>
      <div data-shelf-section-head>
        <h2 id={id}>{shelf.title}</h2>
        <span data-shelf-count>{shelf.knives.length}</span>
        <Link href={shelf.href} data-shelf-more>
          See all →
        </Link>
        <span data-shelf-arrows>
          <button
            type="button"
            aria-label={`Scroll ${shelf.title} left`}
            onClick={() => scroll(-1)}
          >
            <ChevronLeft aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={`Scroll ${shelf.title} right`}
            onClick={() => scroll(1)}
          >
            <ChevronRight aria-hidden="true" />
          </button>
        </span>
      </div>
      <div data-shelf-rail ref={railRef}>
        {shelf.knives.slice(0, SHELF_SIZE).map((knife, index) => (
          <ShelfCard
            key={knife.id}
            knife={knife}
            eager={eager && index < 4}
            focusHref={focusHref}
          />
        ))}
        {shelf.knives.length > SHELF_SIZE && (
          <Link href={shelf.href} data-shelf-card data-shelf-card-more>
            <span data-shelf-card-photo>
              +{shelf.knives.length - SHELF_SIZE}
            </span>
            <span data-shelf-card-title>See all</span>
          </Link>
        )}
      </div>
    </section>
  )
}

function ShelfAllKnives({
  collection,
  focusHref,
}: {
  collection: ReturnType<typeof useLumenCollection>
  focusHref: FocusHref
}) {
  const { knives, filtered, getValues, isWishlistView } = collection
  const { customFieldDefinitions, dimensionUnit } = useKnives()
  const { reminders: careReminders, statusById: careStatusById } = useCare()
  const marketFilter = useMarketFilter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const inputRef = useRef<HTMLInputElement>(null)
  const [visible, setVisible] = useState(48)
  const fields = useMemo(
    () =>
      buildChipFilterFields(
        knives,
        customFieldDefinitions,
        careReminders.enabled ? careStatusById : undefined,
        marketFilter,
      ),
    [
      knives,
      customFieldDefinitions,
      careReminders.enabled,
      careStatusById,
      marketFilter,
    ],
  )
  const styles = useMemo(
    () => countFacet(knives, (knife) => knife.bladeStyle).slice(0, 8),
    [knives],
  )
  const activeStyles = getValues('bladeStyle')
  const knifeType = getValues('knifeType')[0]
  const status = getValues(LUMEN_STATUS_PARAM)[0]
  const careKind = careReminders.enabled
    ? careKindChip(getValues(CARE_KIND_PARAM)[0])
    : null
  // Filters the chip bar has no field for, so they still show and clear.
  const extraChips = [
    ...(getValues('view')[0] === 'pinned'
      ? [{ key: 'view', label: 'Pinned' }]
      : isWishlistView
        ? [{ key: 'view', label: 'Wishlist' }]
        : []),
    ...(status === 'sold' || status === 'owned' || status === 'wishlist'
      ? [
          {
            key: LUMEN_STATUS_PARAM,
            label:
              status === 'sold'
                ? 'Sold'
                : status === 'wishlist'
                  ? 'Wishlist'
                  : 'Owned',
          },
        ]
      : []),
    ...(knifeType === 'fixed' || knifeType === 'folding'
      ? [
          {
            key: 'knifeType',
            label: knifeType === 'fixed' ? 'Fixed blades' : 'Folding knives',
          },
        ]
      : []),
    ...(getValues('missingSpecs')[0] === '1'
      ? [{ key: 'missingSpecs', label: 'Missing specifications' }]
      : []),
    ...(careKind ? [careKind] : []),
  ]

  // Like Lumen's bar: start from the live URL so quick picks and typed text
  // never overwrite each other, and skip a router round trip per keystroke.
  const apply = (update: (params: URLSearchParams) => void) => {
    const next = new URLSearchParams(window.location.search)
    update(next)
    next.delete('smart')
    window.history.replaceState(null, '', `${pathname}?${next}`)
    setVisible(48)
  }
  const clear = () =>
    apply((params) => {
      for (const key of [...params.keys()])
        if (key !== 'all' && key !== 'focus') params.delete(key)
    })
  const toggleStyle = (value: string) =>
    apply((params) => {
      const current = params.getAll('bladeStyle')
      params.delete('bladeStyle')
      const next = current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value]
      next.forEach((item) => params.append('bladeStyle', item))
    })

  // "/" jumps to the search bar, as on the other collection layouts.
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (
        event.key !== '/' ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.defaultPrevented ||
        target?.closest('input, textarea, select, [contenteditable="true"]') ||
        target?.closest('[role="dialog"]')
      )
        return
      event.preventDefault()
      inputRef.current?.focus()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [])

  return (
    <div data-shelf-wrap>
      <section data-shelf-all-head>
        <div>
          <p data-shelf-eyebrow>Collection</p>
          <h1>
            {isWishlistView ? 'Wishlist' : 'All knives'}{' '}
            <small>{filtered.length}</small>
          </h1>
        </div>
      </section>
      <div data-shelf-all-search>
        <CollectionChipFilter
          fields={fields}
          params={new URLSearchParams(searchParams.toString())}
          apply={apply}
          extraChips={extraChips}
          lengthUnit={dimensionUnit}
          onClearAll={clear}
          summary={
            filtered.length !== knives.length
              ? `${filtered.length} of ${knives.length}`
              : undefined
          }
          inputRef={inputRef}
        />
      </div>
      {styles.length > 0 && (
        <div data-shelf-tags role="group" aria-label="Blade style">
          {styles.map((style) => (
            <button
              key={style.value}
              type="button"
              aria-pressed={activeStyles.includes(style.value)}
              onClick={() => toggleStyle(style.value)}
            >
              {style.value}
              <small>{style.count}</small>
            </button>
          ))}
        </div>
      )}
      {filtered.length === 0 ? (
        <section data-shelf-empty>
          <p>No knives match these filters.</p>
          <button type="button" data-shelf-button onClick={clear}>
            Clear filters
          </button>
        </section>
      ) : (
        <>
          <div data-shelf-grid>
            {filtered.slice(0, visible).map((knife, index) => (
              <ShelfCard
                key={knife.id}
                knife={knife}
                eager={index < 6}
                focusHref={focusHref}
              />
            ))}
          </div>
          {visible < filtered.length && (
            <div data-shelf-more-row>
              <button
                type="button"
                data-shelf-button
                onClick={() => setVisible((count) => count + 48)}
              >
                Show more ({filtered.length - visible} left)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function ShelfFocus({
  knife: summary,
  hasPrevious,
  hasNext,
  onStep,
  onClose,
}: {
  knife: Knife | null
  hasPrevious: boolean
  hasNext: boolean
  onStep: (delta: number) => void
  onClose: () => void
}) {
  const { dimensionUnit, collectionCurrency } = useKnives()
  const actions = useLumenKnifeActions()
  const knife = useKnifeDetail(summary)
  const [photo, setPhoto] = useState<{ id: string; index: number } | null>(null)
  const photoIndex = photo && photo.id === knife?.id ? photo.index : 0
  const textRef = useRef<HTMLDivElement>(null)
  const knifeId = knife?.id

  // Stepping to another knife starts its details from the top.
  useEffect(() => {
    textRef.current?.scrollTo({ top: 0 })
  }, [knifeId])

  return (
    <Dialog.Root
      open={Boolean(summary)}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Popup
          data-shelf-focus
          onKeyDown={(event) => {
            // Tabs, fields and other widgets keep their own arrow keys.
            if (event.defaultPrevented || isEditableTarget(event.target)) return
            const delta =
              event.key === 'ArrowLeft' && hasPrevious
                ? -1
                : event.key === 'ArrowRight' && hasNext
                  ? 1
                  : 0
            if (!delta) return
            event.preventDefault()
            onStep(delta)
          }}
        >
          {knife && (
            <>
              <div data-shelf-focus-art>
                <Dialog.Close data-shelf-button data-shelf-focus-back>
                  <ArrowLeft aria-hidden="true" /> Back
                </Dialog.Close>
                <KnifePhoto
                  knife={knife}
                  src={knife.images[photoIndex]}
                  sizes="(max-width: 860px) 100vw, 58vw"
                  priority
                />
                {knife.images.length > 1 && (
                  <div data-shelf-dots role="group" aria-label="Photos">
                    {knife.images.slice(0, 10).map((path, index) => (
                      <button
                        key={`${path}-${index}`}
                        type="button"
                        aria-label={`Photo ${index + 1}`}
                        aria-pressed={index === photoIndex}
                        onClick={() => setPhoto({ id: knife.id, index })}
                      />
                    ))}
                  </div>
                )}
              </div>
              <div data-shelf-focus-text ref={textRef}>
                <p data-shelf-eyebrow>{knife.brand}</p>
                <Dialog.Title data-shelf-focus-title>{knife.name}</Dialog.Title>
                <p data-shelf-by>
                  {[
                    knife.bladeStyle,
                    knife.handleMaterial && `${knife.handleMaterial} handle`,
                    `added ${formatShortDate(knife.addedAt, true)}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                <dl data-shelf-focus-specs>
                  <FocusSpec
                    label="Blade steel"
                    value={knife.specs.bladeMaterial}
                  />
                  <FocusSpec
                    label="Lock"
                    value={knife.specs.lockingMechanism}
                  />
                  <FocusSpec
                    label="Blade"
                    value={formatDimension(
                      knife.specs.bladeLength,
                      dimensionUnit,
                    )}
                  />
                  <FocusSpec
                    label="Overall"
                    value={formatDimension(
                      knife.specs.overallLength,
                      dimensionUnit,
                    )}
                  />
                  <FocusSpec
                    label="Weight"
                    value={formatWeight(knife.specs.weight, dimensionUnit)}
                  />
                  <FocusSpec
                    label="Price"
                    value={
                      knife.specs.price &&
                      formatCollectionPrice(
                        knife.specs.price,
                        collectionCurrency,
                      )
                    }
                  />
                </dl>
                <div data-shelf-actions>
                  <Link
                    href={`/collection/${encodeURIComponent(knife.id)}?edit=1`}
                    data-shelf-button="accent"
                  >
                    Edit
                  </Link>
                  <button
                    type="button"
                    data-shelf-button
                    aria-pressed={knife.pinned}
                    disabled={actions.busy === `pin:${knife.id}`}
                    onClick={() => void actions.togglePin(knife)}
                  >
                    {knife.pinned ? 'Unpin' : 'Pin'}
                  </button>
                  <button
                    type="button"
                    data-shelf-button
                    aria-pressed={actions.isInCompare(knife.id)}
                    disabled={actions.compareUnavailable}
                    onClick={() => void actions.compare([knife.id])}
                  >
                    {actions.isInCompare(knife.id)
                      ? 'In comparison'
                      : 'Compare'}
                  </button>
                  <button
                    type="button"
                    data-shelf-button
                    disabled={actions.busy === `sold:${knife.id}`}
                    onClick={() => void actions.toggleSold(knife)}
                  >
                    {knife.sold ? 'Mark owned' : 'Mark sold'}
                  </button>
                  {knife.sourceUrl && (
                    <a
                      href={knife.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      data-shelf-button
                    >
                      Source page <ExternalLink aria-hidden="true" />
                    </a>
                  )}
                  <Link
                    href={`/collection/${encodeURIComponent(knife.id)}`}
                    data-shelf-button
                  >
                    Full page
                  </Link>
                </div>
                <div data-shelf-focus-tabs>
                  {/* The focus view already shows the maker, steel, lock,
                      sizes and price, so use the compact overview. */}
                  <InspectorTabs
                    knife={knife}
                    variant="atrium"
                    dimensionUnit={dimensionUnit}
                    currency={collectionCurrency}
                  />
                </div>
                <div data-shelf-focus-nav>
                  <button
                    type="button"
                    data-shelf-button
                    disabled={!hasPrevious}
                    onClick={() => onStep(-1)}
                  >
                    <ChevronLeft aria-hidden="true" /> Previous
                  </button>
                  <span>
                    {knife.images.length}{' '}
                    {knife.images.length === 1 ? 'photo' : 'photos'} · ← → to
                    move between knives
                  </span>
                  <button
                    type="button"
                    data-shelf-button
                    disabled={!hasNext}
                    onClick={() => onStep(1)}
                  >
                    Next <ChevronRight aria-hidden="true" />
                  </button>
                </div>
              </div>
            </>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function isEditableTarget(target: EventTarget) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.matches('input, textarea, select, [role="slider"]'))
  )
}

function FocusSpec({ label, value }: { label: string; value?: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value?.trim() || '—'}</dd>
    </div>
  )
}
