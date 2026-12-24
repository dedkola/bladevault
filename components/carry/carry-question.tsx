'use client'

import { useMemo, useState } from 'react'
import { Combobox } from '@base-ui/react/combobox'
import { ImageIcon, Loader2, Search } from 'lucide-react'
import Image from '@/components/vault-image'
import { useCarry } from '@/components/providers/carry-provider'
import { useKnives } from '@/components/providers/knives-provider'
import { Button } from '@/components/ui/button'
import {
  canCarry,
  carryAgo,
  daysSinceCarry,
  recentCarryLanes,
} from '@/lib/carry'
import { getImageUrl, searchKnives, type Knife } from '@/lib/data'
import { cn } from '@/lib/utils'

function fullName(knife: Pick<Knife, 'brand' | 'name'>): string {
  return `${knife.brand} ${knife.name}`.trim() || 'Untitled knife'
}

function Thumb({ knife, className }: { knife: Knife; className?: string }) {
  const image = knife.images[0]
  return (
    <span
      className={cn(
        'relative grid shrink-0 place-items-center overflow-hidden rounded',
        image ? 'bg-white' : 'bg-muted/50',
        className,
      )}
    >
      {image ? (
        <Image
          src={getImageUrl(image)}
          alt=""
          fill
          sizes="32px"
          className="object-contain"
          referrerPolicy="no-referrer"
        />
      ) : (
        <ImageIcon className="size-3.5 text-muted-foreground/60" />
      )}
    </span>
  )
}

/** The answer to a closed carry question, read from the carry log itself. */
export function CarryAnswer({
  day,
  skipped,
}: {
  day: string
  skipped: boolean
}) {
  const { entries } = useCarry()
  const { ownedKnives } = useKnives()
  const carried = new Set(
    entries.filter((entry) => entry.day === day).map((entry) => entry.knifeId),
  )
  const names = ownedKnives
    .filter((knife) => carried.has(knife.id))
    .map(fullName)
  if (names.length) return <>Carrying {names.join(', ')}</>
  return <>{skipped ? 'Not carrying a knife' : 'No knife logged'}</>
}

/**
 * Answers for the daily carry question: one tap on a knife carried lately, a
 * search over the whole collection, or no knife. Logging a knife closes the
 * question (see CareInboxProvider).
 */
export function CarryQuestion({
  day,
  compact = false,
  onSkip,
}: {
  /** The day asked about, YYYY-MM-DD. */
  day: string
  compact?: boolean
  onSkip: () => void
}) {
  const { status, entries, today, setCarriedDays } = useCarry()
  const { ownedKnives } = useKnives()
  const [savingId, setSavingId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const recent = useMemo(
    () => recentCarryLanes(ownedKnives, entries, day),
    [ownedKnives, entries, day],
  )
  const carryable = useMemo(() => ownedKnives.filter(canCarry), [ownedKnives])
  const found = useMemo(
    () => (query.trim() ? searchKnives(carryable, query) : carryable),
    [carryable, query],
  )
  const disabled = status !== 'ready' || savingId !== null

  async function pick(knife: Knife) {
    setSavingId(knife.id)
    try {
      await setCarriedDays(
        { knifeId: knife.id, days: [day], carried: true },
        fullName(knife),
      )
    } finally {
      setSavingId(null)
      setQuery('')
    }
  }

  return (
    <div
      data-carry-question
      className="mt-2 flex flex-col gap-2"
      // A pop-up opens on click and closes on Escape; answering does neither.
      // The search list is a portal, and its events bubble through here too.
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && searchOpen) event.stopPropagation()
      }}
    >
      {recent.length > 0 && (
        <ul
          aria-label="Carried in the last 30 days"
          className={cn(
            '-m-1 flex flex-wrap gap-1.5 p-1',
            compact && 'max-h-36 overflow-y-auto',
          )}
        >
          {recent.map(({ knife, lastDay }) => {
            const ago = carryAgo(daysSinceCarry(lastDay, day))
            return (
              <li key={knife.id} className="max-w-full min-w-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={disabled}
                  title={`${fullName(knife)}, carried ${ago}`}
                  onClick={() => void pick(knife)}
                  className="max-w-full pl-1.5"
                >
                  {savingId === knife.id ? (
                    <Loader2 className="mx-[5px] size-3.5 animate-spin" />
                  ) : (
                    <Thumb knife={knife} className="h-5 w-6" />
                  )}
                  <span className="truncate">
                    {knife.name || 'Untitled knife'}
                  </span>
                  <span
                    className={cn(
                      'font-normal text-muted-foreground',
                      compact ? 'sr-only' : 'max-sm:sr-only',
                    )}
                  >
                    {ago}
                  </span>
                </Button>
              </li>
            )
          })}
        </ul>
      )}
      <div
        className={cn(
          'flex gap-1.5',
          compact ? 'flex-col items-start' : 'flex-wrap items-center',
        )}
      >
        <Combobox.Root
          items={carryable}
          filteredItems={found}
          filter={null}
          value={null}
          onValueChange={(knife: Knife | null) => {
            if (knife) void pick(knife)
          }}
          itemToStringLabel={(knife: Knife) => fullName(knife)}
          inputValue={query}
          onInputValueChange={setQuery}
          open={searchOpen}
          onOpenChange={setSearchOpen}
          disabled={disabled}
          autoHighlight
        >
          <div
            className={cn(
              'relative',
              compact ? 'w-full' : 'min-w-36 flex-1 sm:max-w-64',
            )}
          >
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Combobox.Input
              data-slot="input"
              aria-label="Choose another knife"
              placeholder="Another knife…"
              className="h-7 w-full rounded-lg border border-input bg-background pr-2 pl-7 text-base text-foreground sm:text-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30"
            />
          </div>
          <Combobox.Portal>
            <Combobox.Positioner
              align="start"
              sideOffset={6}
              className="isolate z-[60]"
            >
              <Combobox.Popup className="w-[min(18rem,calc(100vw-1.5rem))] rounded-xl border border-border bg-popover text-popover-foreground shadow-lg outline-none">
                <Combobox.Empty>
                  <p className="px-3 py-4 text-center text-xs text-muted-foreground">
                    No knife found.
                  </p>
                </Combobox.Empty>
                <Combobox.List className="max-h-[min(18rem,var(--available-height))] overflow-y-auto overscroll-contain p-1 empty:p-0">
                  {(knife: Knife) => (
                    <Combobox.Item
                      key={knife.id}
                      value={knife}
                      className="group/option flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm outline-none select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                    >
                      <Thumb knife={knife} className="h-7 w-9" />
                      <span className="min-w-0">
                        <span className="block truncate font-medium">
                          {knife.name || 'Untitled knife'}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground group-data-highlighted/option:text-accent-foreground">
                          {knife.brand}
                        </span>
                      </span>
                    </Combobox.Item>
                  )}
                </Combobox.List>
              </Combobox.Popup>
            </Combobox.Positioner>
          </Combobox.Portal>
        </Combobox.Root>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={savingId !== null}
          onClick={onSkip}
          className={cn('text-xs', compact && '-ml-2.5')}
        >
          {today && day !== today ? 'No knife that day' : 'Not carrying today'}
        </Button>
      </div>
    </div>
  )
}
