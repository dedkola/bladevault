'use client'

import { useRef, type CSSProperties } from 'react'
import { Menu } from '@base-ui/react/menu'
import { ChevronDown } from 'lucide-react'
import { money } from '@/components/price-drops/price-format'
import { useMinuteClock } from '@/components/price-drops/price-ui'
import { storeColor } from '@/components/price-drops/row-price-chart-model'
import { isOldPrice, type WishlistStorePrice } from '@/lib/wishlist'
import {
  LEFT_OUT_REASONS,
  type LeftOutReason,
  type OrderStore,
  type StoreOrder,
} from '@/lib/wishlist-order'

/** "1 knife", "20 knives". */
function knivesText(count: number): string {
  return `${count} ${count === 1 ? 'knife' : 'knives'}`
}

/** The store's colour, as in the row's store list and on its chart. */
export function StoreDot({ storeKey }: { storeKey: string }) {
  return (
    <i
      data-wishlist-store-dot
      aria-hidden
      style={
        {
          '--store-light': storeColor(storeKey),
          '--store-dark': storeColor(storeKey, true),
        } as CSSProperties
      }
    />
  )
}

/**
 * "Any store ▾" beside the brand tabs: picks the store to order from. Each
 * store shows how many of the listed knives it has and how much more they
 * cost there than at their best prices.
 */
export function StorePicker({
  stores,
  active,
  currency,
  onChange,
}: {
  stores: OrderStore[]
  active: OrderStore | null
  currency: string
  onChange: (storeKey: string | null) => void
}) {
  if (!stores.length && !active) return null
  return (
    <Menu.Root>
      <Menu.Trigger
        data-wishlist-store-pick
        data-active={active ? true : undefined}
        aria-label={`Order from one store: ${active?.label ?? 'Any store'}`}
      >
        {active ? (
          <>
            <StoreDot storeKey={active.key} />
            {active.label}
            <span data-wishlist-sub>{active.count + active.otherCurrency}</span>
          </>
        ) : (
          'Any store'
        )}
        <ChevronDown aria-hidden className="size-3" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner
          side="bottom"
          align="end"
          sideOffset={6}
          className="isolate z-50"
        >
          <Menu.Popup
            data-wishlist-store-menu
            className="max-h-[min(28rem,var(--available-height))] w-[360px] max-w-[calc(100vw-2rem)] overflow-auto rounded-xl border border-[var(--bladevault-line)] bg-popover p-1.5 text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none"
          >
            <div data-wishlist-store-menu-head aria-hidden>
              <span />
              <span>Order from one store</span>
              <span>In stock</span>
              <span>Over best</span>
            </div>
            <Menu.RadioGroup
              value={active?.key ?? null}
              onValueChange={(key: string | null) => onChange(key)}
            >
              <Menu.RadioItem
                value={null}
                closeOnClick
                data-wishlist-store-option
              >
                <span />
                <span>Any store</span>
              </Menu.RadioItem>
              {stores.map((store) => {
                const count = store.count + store.otherCurrency
                const extra = money(store.extraMinor, currency)
                return (
                  <Menu.RadioItem
                    key={store.key}
                    value={store.key}
                    closeOnClick
                    data-wishlist-store-option
                    label={store.label}
                    aria-label={`${store.label}: ${knivesText(count)} in stock${
                      store.count
                        ? store.extraMinor
                          ? `, ${extra} over best prices`
                          : ', all at the best price'
                        : ''
                    }`}
                  >
                    <StoreDot storeKey={store.key} />
                    <span>{store.label}</span>
                    <span>{count}</span>
                    <span
                      data-extra={
                        store.count && !store.extraMinor ? 'none' : ''
                      }
                    >
                      {store.count
                        ? store.extraMinor
                          ? `+${extra}`
                          : `±${extra}`
                        : '—'}
                    </span>
                  </Menu.RadioItem>
                )
              })}
            </Menu.RadioGroup>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}

/**
 * Stays at the bottom of the window while a store is chosen: what the order
 * costs there and how much more that is than the best prices. Counts every
 * listed knife until some are ticked, then only those.
 */
export function OrderBar({
  store,
  order,
  currency,
  listed,
  ticked,
  prices,
  onClear,
}: {
  store: { key: string; label: string }
  order: StoreOrder
  currency: string
  /** Knives on the page. */
  listed: number
  /** Ticked ones among them; 0 orders them all. */
  ticked: number
  /** The prices in the total. */
  prices: readonly WishlistStorePrice[]
  onClear: () => void
}) {
  const now = useMinuteClock()
  const barRef = useRef<HTMLElement>(null)
  const oldPrices = prices.filter((price) =>
    isOldPrice(price.seenAt, now),
  ).length
  const total = money(order.totalMinor, currency)
  const scope = ticked
    ? `${ticked} of ${knivesText(listed)} ticked`
    : listed === 1
      ? '1 knife'
      : `All ${knivesText(listed)}`
  const difference = !order.count
    ? ''
    : order.extraMinor
      ? `+${money(order.extraMinor, currency)} over best prices`
      : order.count === 1
        ? 'At its best price'
        : 'Every knife at its best price'
  return (
    <section
      ref={barRef}
      data-wishlist-order-bar
      aria-label={`Order from ${store.label}`}
      tabIndex={-1}
    >
      {/* Read out as one sentence when a tick changes the total. */}
      <p className="sr-only" role="status">
        {`${store.label}: ${scope}, ${total}${difference && `, ${difference}`}`}
      </p>
      <div>
        <div data-wishlist-order-store>
          <StoreDot storeKey={store.key} />
          {store.label}
        </div>
        <div data-wishlist-sub>
          {scope}
          {ticked ? (
            <>
              {' · '}
              <button
                type="button"
                data-wishlist-stores
                aria-label="Clear ticked knives"
                onClick={() => {
                  // The button goes away: keep focus on the bar.
                  barRef.current?.focus({ preventScroll: true })
                  onClear()
                }}
              >
                Clear
              </button>
            </>
          ) : (
            listed > 1 && (
              <span data-wishlist-order-hint>
                {' '}
                · tick rows to order only some
              </span>
            )
          )}
        </div>
      </div>
      <div data-wishlist-order-total>{total}</div>
      <div>
        <div
          data-wishlist-order-extra
          data-extra={order.extraMinor > 0 || undefined}
        >
          {difference}
        </div>
        <div data-wishlist-sub>
          Before shipping and tax
          {oldPrices > 0 && (
            <>
              {' · '}
              <span data-old>
                {oldPrices} {oldPrices === 1 ? 'price' : 'prices'} older than 3
                days
              </span>
            </>
          )}
          {order.otherCurrency > 0 &&
            ` · ${knivesText(order.otherCurrency)} not priced in ${currency} left out`}
        </div>
      </div>
    </section>
  )
}

const LEFT_OUT_TEXT: Record<LeftOutReason, string> = {
  sold_out: 'sold out',
  no_price: 'with no price now',
  other_currency: 'priced in another currency',
  paused: 'paused',
  variant: 'only as another variant',
}

export type LeftOutKnife = { id: string; title: string; reason: LeftOutReason }

/** "Not in this order: 13 sold out · …", which opens the list of knives. */
export function LeftOutKnives({ knives }: { knives: LeftOutKnife[] }) {
  if (!knives.length) return null
  const groups = LEFT_OUT_REASONS.flatMap((reason) => {
    const items = knives.filter((knife) => knife.reason === reason)
    return items.length ? [{ reason, items }] : []
  })
  return (
    <details data-wishlist-left-out>
      <summary>
        Not in this order:{' '}
        {groups
          .map(
            ({ reason, items }) => `${items.length} ${LEFT_OUT_TEXT[reason]}`,
          )
          .join(' · ')}
      </summary>
      <ul>
        {groups.flatMap(({ reason, items }) =>
          items.map((knife) => (
            <li key={knife.id}>
              {knife.title}
              {groups.length > 1 && ` (${LEFT_OUT_TEXT[reason]})`}
            </li>
          )),
        )}
      </ul>
    </details>
  )
}
