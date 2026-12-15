'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Heart,
  Maximize2,
  Pencil,
  Pin,
  X,
  type LucideIcon,
} from 'lucide-react'
import { CompareIcon } from '@/components/icons/compare-icon'
import { KnifePhoto } from '@/components/lumen/knife-photo'
import { useKnifeDetail } from '@/components/lumen/use-knife-detail'
import { useLumenKnifeActions } from '@/components/lumen/use-lumen-collection'
import { useKnives } from '@/components/providers/knives-provider'
import { useMarket } from '@/components/providers/market-provider'
import { useCardWishlistHeart } from '@/components/wishlist/wishlist-toggle-button'
import { useBenchWorkspace } from '@/components/bench/bench-workspace'
import {
  benchKnifeKind,
  benchScale,
  longestOverallMm,
} from '@/lib/bench-collection'
import type { Knife } from '@/lib/data'
import { getKnifeFamilyKey } from '@/lib/knife-families'
import { formatCollectionPrice } from '@/lib/lumen-collection'
import { formatDimension, formatWeight } from '@/lib/measurements'
import { formatMoney } from '@/lib/price-monitor/money'
import { revealFocusedItem } from '@/lib/reveal-focused-item'
import { hasServerRuntime } from '@/lib/runtime-capabilities'

/** Family cards shown before "Show all". */
const FAMILY_PREVIEW = 4
/** Characters of notes that fit the preview; longer ones get "Show all". */
const NOTES_PREVIEW = 240

/** The open knife: photos, proportions, specifications and its family. */
export function BenchKnife({
  id,
  knife: summary,
}: {
  id: string
  knife: Knife
}) {
  const { knives, dimensionUnit, collectionCurrency } = useKnives()
  const { close } = useBenchWorkspace()
  const actions = useLumenKnifeActions()
  const wishlist = useCardWishlistHeart(summary)
  const knife = useKnifeDetail(summary) ?? summary
  const [photo, setPhoto] = useState(0)
  const image = knife.images[photo] ?? knife.images[0]
  const photos = knife.images.length
  const turnPhoto = (delta: 1 | -1) =>
    setPhoto((current) => (current + delta + photos) % photos)
  const href = `/collection/${encodeURIComponent(knife.id)}`
  const compared = actions.isInCompare(knife.id)
  const subtitle = [
    knife.brand,
    knife.specs.modelNumber,
    benchKnifeKind(knife),
  ].filter((value) => value?.trim())

  const specs: [string, string | undefined][] = [
    ['Steel', knife.specs.bladeMaterial],
    ['Hardness', knife.specs.hardness],
    ['Finish', knife.specs.bladeCoating],
    ['Lock', knife.specs.lockingMechanism],
    ['Blade style', knife.bladeStyle],
    ['Thickness', formatDimension(knife.specs.bladeThickness, dimensionUnit)],
    ['Weight', formatWeight(knife.specs.weight, dimensionUnit)],
    ['Handle', knife.handleMaterial],
    ['Designer', knife.specs.designer],
    // With price monitoring the Market column shows the regular price.
    ...(hasServerRuntime()
      ? []
      : ([
          [
            'Price',
            knife.specs.price &&
              formatCollectionPrice(knife.specs.price, collectionCurrency),
          ],
        ] as [string, string | undefined][])),
  ]

  return (
    <section id={id} data-bench-knife aria-label="Knife">
      <div data-bench-knife-screen>
        <header data-bench-knife-head>
          <button type="button" data-bench-back onClick={close}>
            <ArrowLeft aria-hidden="true" /> All knives
          </button>
          <div>
            <h2>
              {knife.name}
              {knife.sold && <span data-bench-tag>Sold</span>}
              {knife.wishlistOnly && <span data-bench-tag>Wishlist</span>}
            </h2>
            <p>{subtitle.join(' · ')}</p>
          </div>
          <div data-bench-knife-actions>
            {wishlist.available && (
              <ActionButton
                icon={Heart}
                label={wishlist.title}
                pressed={wishlist.pressed}
                filled={wishlist.filled}
                hasPopup={wishlist.hasPopup}
                disabled={wishlist.disabled}
                onClick={wishlist.onClick}
              />
            )}
            <ActionButton
              icon={Pin}
              label={knife.pinned ? 'Unpin' : 'Pin'}
              pressed={knife.pinned}
              filled={knife.pinned}
              disabled={actions.busy === `pin:${knife.id}`}
              onClick={() => void actions.togglePin(knife)}
            />
            <ActionButton
              icon={CompareIcon}
              label={compared ? 'Remove from comparison' : 'Add to comparison'}
              pressed={compared}
              disabled={actions.compareUnavailable}
              onClick={() => void actions.compare([knife.id])}
            />
            <Link
              href={`${href}?edit=1`}
              aria-label="Edit knife"
              title="Edit knife"
            >
              <Pencil aria-hidden="true" />
            </Link>
            <Link
              href={href}
              aria-label="Open full page"
              title="Open full page"
            >
              <Maximize2 aria-hidden="true" />
            </Link>
            <button
              type="button"
              data-bench-close
              aria-label="Close knife"
              title="Close knife"
              onClick={close}
            >
              <X aria-hidden="true" />
            </button>
          </div>
        </header>
        {wishlist.dialog}
        <div data-bench-photo>
          <KnifePhoto
            knife={knife}
            src={image}
            sizes="(max-width: 1023px) 100vw, 50vw"
            priority
          />
          {photos > 1 && (
            <>
              <button
                type="button"
                aria-label="Previous photo"
                onClick={() => turnPhoto(-1)}
              >
                <ChevronLeft aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Next photo"
                onClick={() => turnPhoto(1)}
              >
                <ChevronRight aria-hidden="true" />
              </button>
            </>
          )}
        </div>
        {photos > 1 && (
          <BenchThumbs knife={knife} current={photo} onPick={setPhoto} />
        )}
        <BenchLengths knife={knife} knives={knives} />
        <dl data-bench-specs>
          {specs.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd title={value?.trim() || undefined}>{value?.trim() || '—'}</dd>
            </div>
          ))}
        </dl>
        <BenchFamily knife={knife} knives={knives} />
      </div>
      <BenchNotes text={knife.description.trim()} />
    </section>
  )
}

/**
 * The knife's description. Store texts run long, so it opens on request and
 * never pushes the market far down where the columns stack.
 */
function BenchNotes({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false)
  if (!text) return null
  const long = text.length > NOTES_PREVIEW || text.split('\n').length > 4
  return (
    <div data-bench-notes>
      <h3>Notes</h3>
      <p data-clamped={(long && !expanded) || undefined}>{text}</p>
      {long && (
        <button
          type="button"
          data-bench-more
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? 'Show less' : 'Show all'}
        </button>
      )}
    </div>
  )
}

/** Every photo on one line that scrolls, so a big gallery stays small. */
function BenchThumbs({
  knife,
  current,
  onPick,
}: {
  knife: Knife
  current: number
  onPick: (index: number) => void
}) {
  const stripRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const strip = stripRef.current
    const thumb = strip?.children[current]
    if (!strip || !(thumb instanceof HTMLElement)) return
    // Scrolls only the strip; scrollIntoView would move the column too.
    const start = thumb.offsetLeft
    const end = start + thumb.offsetWidth
    if (start < strip.scrollLeft) strip.scrollLeft = start
    else if (end > strip.scrollLeft + strip.clientWidth)
      strip.scrollLeft = end - strip.clientWidth
  }, [current])
  return (
    <div
      ref={stripRef}
      data-bench-thumbs
      role="group"
      aria-label="Photos"
      onFocus={revealFocusedItem}
    >
      {knife.images.map((path, index) => (
        <button
          key={`${path}-${index}`}
          type="button"
          aria-label={`Photo ${index + 1} of ${knife.images.length}`}
          aria-pressed={index === current}
          onClick={() => onPick(index)}
        >
          <KnifePhoto knife={knife} src={path} sizes="64px" />
        </button>
      ))}
    </div>
  )
}

function ActionButton({
  icon: Icon,
  label,
  pressed,
  filled = false,
  hasPopup,
  disabled,
  onClick,
}: {
  icon: LucideIcon | typeof CompareIcon
  label: string
  pressed?: boolean
  filled?: boolean
  hasPopup?: 'dialog'
  disabled?: boolean
  onClick: (event: React.MouseEvent) => void
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      aria-haspopup={hasPopup}
      data-filled={filled || undefined}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon aria-hidden="true" />
    </button>
  )
}

/** Blade and handle as a bar drawn to one scale for the whole vault. */
function BenchLengths({ knife, knives }: { knife: Knife; knives: Knife[] }) {
  const { dimensionUnit } = useKnives()
  const longest = useMemo(() => longestOverallMm(knives), [knives])
  const scale = benchScale(knife, longest)
  const lengths: [string, string][] = [
    ['Blade', formatDimension(knife.specs.bladeLength, dimensionUnit)],
    ['Handle', formatDimension(knife.specs.handleLength, dimensionUnit)],
    ['Overall', formatDimension(knife.specs.overallLength, dimensionUnit)],
  ]
  if (lengths.every(([, value]) => !value)) return null
  return (
    <div data-bench-lengths>
      {scale && (
        <div
          data-bench-scale
          aria-hidden="true"
          title="Drawn to scale: the full width is the longest knife in the vault"
        >
          <span style={{ width: `${scale.blade}%` }} />
          <span style={{ width: `${scale.handle}%` }} />
        </div>
      )}
      <dl>
        {lengths.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value || '—'}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/** Other records of the same model, one click away. */
function BenchFamily({ knife, knives }: { knife: Knife; knives: Knife[] }) {
  const { open } = useBenchWorkspace()
  const { byId: market } = useMarket()
  const [expanded, setExpanded] = useState(false)
  const family = useMemo(() => {
    const key = getKnifeFamilyKey(knife)
    return knives.filter(
      (item) => item.id !== knife.id && getKnifeFamilyKey(item) === key,
    )
  }, [knife, knives])
  if (!family.length) return null
  const shown = expanded ? family : family.slice(0, FAMILY_PREVIEW)
  return (
    <div data-bench-family>
      <h3>In the family</h3>
      <ul>
        {shown.map((item) => {
          const summary = market.get(item.id)
          const price =
            summary && summary.bestPriceMinor !== null && summary.currency
              ? formatMoney(summary.bestPriceMinor, summary.currency)
              : null
          return (
            <li key={item.id}>
              <button type="button" onClick={() => open(item.id)}>
                <span aria-hidden="true">
                  <KnifePhoto knife={item} sizes="64px" />
                </span>
                <span>
                  <b>{item.name}</b>
                  <small>
                    {[
                      item.specs.modelNumber,
                      item.specs.bladeMaterial,
                      item.handleMaterial,
                    ]
                      .map((value) => value?.trim())
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </span>
                {price && <em>{price}</em>}
              </button>
            </li>
          )
        })}
      </ul>
      {family.length > shown.length && (
        <button type="button" data-bench-more onClick={() => setExpanded(true)}>
          Show all {family.length}
        </button>
      )}
    </div>
  )
}
