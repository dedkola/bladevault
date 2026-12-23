'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import Link from 'next/link'
import { Heart } from 'lucide-react'
import Image from '@/components/vault-image'
import { money } from '@/components/price-drops/price-format'
import { useKnives } from '@/components/providers/knives-provider'
import { useWishlist } from '@/components/providers/wishlist-provider'
import { readJsonResponse } from '@/lib/api-response'
import { getImageUrl, type Knife } from '@/lib/data'
import { getHourCycle } from '@/lib/time-format'
import { getVaultClientState } from '@/lib/vault-client-state'
import type { WishlistNews, WishlistNewsItem } from '@/lib/wishlist-news'
import './wishlist-news.css'

/**
 * Loads the news when the page opens, each time the tab comes back into view,
 * and with every wishlist refresh. While the page is in view that records the
 * visit (POST); in a background tab, or while a restore keeps the vault
 * read-only, it only reads (GET).
 */
function useWishlistNews(): { news: WishlistNews | null; failed: boolean } {
  const { trends } = useWishlist()
  const [news, setNews] = useState<WishlistNews | null>(null)
  const [failed, setFailed] = useState(false)
  const [shown, setShown] = useState(0)

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') setShown((count) => count + 1)
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  useEffect(() => {
    const recordVisit =
      document.visibilityState === 'visible' && !getVaultClientState().readOnly
    const controller = new AbortController()
    void (async () => {
      try {
        const response = await fetch('/api/wishlist/news', {
          method: recordVisit ? 'POST' : 'GET',
          cache: 'no-store',
          signal: controller.signal,
        })
        const data = await readJsonResponse<WishlistNews & { error?: string }>(
          response,
        )
        if (controller.signal.aborted) return
        if (!response.ok) throw new Error(data.error)
        setNews(data)
        setFailed(false)
      } catch {
        // News already on the page stays until a later refresh succeeds.
        if (!controller.signal.aborted) setFailed(true)
      }
    })()
    return () => controller.abort()
  }, [trends, shown])

  return { news, failed }
}

/** "today, 09:12", "yesterday, 14:30", "Sat, Dec 19, 14:30". */
function visitTime(iso: string, hourCycle: 'h12' | 'h23'): string {
  const date = new Date(iso),
    now = new Date(),
    yesterday = new Date()
  yesterday.setDate(now.getDate() - 1)
  const time = date.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle,
  })
  if (date.toDateString() === now.toDateString()) return `today, ${time}`
  if (date.toDateString() === yesterday.toDateString())
    return `yesterday, ${time}`
  const day = date.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  })
  return `${day}, ${time}`
}

/** "A4501 · 154CM": tells knives with the same name apart. */
function knifeVariant(knife: Knife): string {
  const { modelNumber, bladeMaterial } = knife.specs
  return [modelNumber, bladeMaterial?.split(',')[0]]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(' · ')
}

function reasonText({ reason, store }: WishlistNewsItem): string {
  switch (reason) {
    case 'best_at':
      return `at ${store}`
    case 'sold_out':
      return `${store} sold out`
    case 'no_price':
      return `${store} stopped showing a price`
    case 'was_at':
      return `was at ${store}`
  }
}

/** The change in words, for screen readers. */
function changeText(item: WishlistNewsItem): string {
  const was = money(item.wasMinor, item.currency),
    now = money(item.nowMinor, item.currency)
  if (item.kind === 'out') return `sold out, was ${was}`
  if (item.kind === 'back') return `back in stock for ${now}`
  return `price ${item.kind === 'drop' ? 'down' : 'up'} from ${was} to ${now}`
}

function NewsTile({ item, knife }: { item: WishlistNewsItem; knife: Knife }) {
  const image = knife.images[0]
  const variant = knifeVariant(knife)
  const title = [knife.brand, knife.name, variant].filter(Boolean).join(' ')
  const reason = reasonText(item)
  return (
    <li>
      <Link
        href={`/price-drops?knife=${encodeURIComponent(knife.id)}`}
        data-wishlist-news-tile={item.kind}
        aria-label={`${title}: ${changeText(item)}, ${reason}. See store prices`}
      >
        <span data-wishlist-thumb="sm" data-photo-stage>
          {image ? (
            <Image src={getImageUrl(image)} alt="" width={160} height={100} />
          ) : (
            <Heart aria-hidden className="size-5 opacity-30" />
          )}
        </span>
        <span className="min-w-0">
          <span data-wishlist-news-name>{knife.name}</span>
          {variant && <span data-wishlist-news-sub>{variant}</span>}
          <span data-wishlist-news-price>
            {item.wasMinor !== null && (
              <s>{money(item.wasMinor, item.currency)}</s>
            )}
            {item.nowMinor !== null && (
              <b>{money(item.nowMinor, item.currency)}</b>
            )}
            <span data-wishlist-news-move>
              {item.kind === 'back'
                ? 'Back in stock'
                : item.kind === 'out'
                  ? 'Sold out'
                  : `${item.kind === 'drop' ? '↓' : '↑'} ${Math.round(Math.abs(item.changePct ?? 0))}%`}
            </span>
          </span>
          <span data-wishlist-news-sub>{reason}</span>
        </span>
      </Link>
    </li>
  )
}

/** Tiles shown before "Show N more" (wishlist-news.css hides the rest). */
const TILE_LIMITS = { wide: 8, medium: 4, narrow: 3 } as const

/**
 * "New since …" below the summary on the Wishlist: one tile per knife whose best
 * price or stock changed since the last visit, or one quiet line when
 * nothing did. `knives` are the ones the page shows (its brand tab).
 */
export function WishlistNewsStrip({ knives }: { knives: Knife[] }) {
  const { timeFormat } = useKnives()
  const { news, failed } = useWishlistNews()
  const [showWeek, setShowWeek] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const tilesRef = useRef<HTMLUListElement>(null)
  const knivesById = useMemo(
    () => new Map(knives.map((knife) => [knife.id, knife])),
    [knives],
  )

  // The first visit has nothing to compare with, so it shows the week.
  const week = showWeek || news?.since === null
  const since = news?.since
    ? visitTime(news.since, getHourCycle(timeFormat))
    : null
  const changes = (week ? news?.week : news?.items) ?? []
  const tiles = changes.flatMap((item) => {
    const knife = knivesById.get(item.knifeId)
    return knife ? [{ item, knife }] : []
  })
  const count = tiles.length

  let status: string
  if (!news)
    status = failed
      ? 'Could not check what’s new. It will try again when you come back to this page.'
      : 'Checking what’s new…'
  else if (count)
    status = `${count} ${count === 1 ? 'knife' : 'knives'} changed`
  else
    status = week
      ? 'Nothing changed in the last 7 days'
      : `Nothing new since ${since}`

  // The button goes away, so focus moves to the first tile it revealed.
  const showMore = (limit: number) => {
    flushSync(() => setShowAll(true))
    tilesRef.current?.children[limit]?.querySelector('a')?.focus()
  }

  return (
    <section data-wishlist-news aria-label="What’s new">
      <div data-wishlist-news-head>
        {count > 0 && <h2>{week ? 'Last 7 days' : `New since ${since}`}</h2>}
        {/* Stays mounted so screen readers hear each new result. */}
        <span key="status" data-wishlist-news-sub role="status">
          {status}
        </span>
        {news && news.since !== null && (showWeek || !count) && (
          <button
            type="button"
            data-wishlist-news-link
            onClick={() => {
              setShowWeek(!showWeek)
              setShowAll(false)
            }}
          >
            {showWeek ? 'Back to new only' : 'Last 7 days'}
          </button>
        )}
      </div>
      {count > 0 && (
        <ul
          ref={tilesRef}
          data-wishlist-news-tiles
          data-all={showAll || undefined}
        >
          {tiles.map(({ item, knife }) => (
            <NewsTile key={knife.id} item={item} knife={knife} />
          ))}
        </ul>
      )}
      {!showAll &&
        Object.entries(TILE_LIMITS).map(
          ([width, limit]) =>
            count > limit && (
              <button
                key={width}
                type="button"
                data-wishlist-news-more={width}
                onClick={() => showMore(limit)}
              >
                Show {count - limit} more
              </button>
            ),
        )}
    </section>
  )
}
