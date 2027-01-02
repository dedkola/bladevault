'use client'

import { useMemo, useState } from 'react'
import { Combobox } from '@base-ui/react/combobox'
import { Check, ImageIcon, Search } from 'lucide-react'
import Image from '@/components/vault-image'
import { KnifePlate, useKnifeCutout } from '@/components/carry/knife-plate'
import { useCarry, useCarryDay } from '@/components/providers/carry-provider'
import { useKnives } from '@/components/providers/knives-provider'
import { canCarry, carrySets, carryShelf } from '@/lib/carry'
import { getImageUrl, searchKnives, type Knife } from '@/lib/data'
import styles from './knife-picker.module.css'

export const knifeName = (knife: Pick<Knife, 'name'>) =>
  knife.name || 'Untitled knife'
export const fullKnifeName = (knife: Pick<Knife, 'brand' | 'name'>) =>
  `${knife.brand} ${knife.name}`.trim() || 'Untitled knife'

function Photo({ knife }: { knife: Knife }) {
  return <KnifePlate {...useKnifeCutout(knife)} />
}

function OptionThumb({ knife }: { knife: Knife }) {
  const image = knife.images[0]
  return (
    <span className={styles.thumb}>
      {image ? (
        <Image
          src={getImageUrl(image)}
          alt=""
          fill
          sizes="36px"
          className="object-contain"
          referrerPolicy="no-referrer"
        />
      ) : (
        <ImageIcon size={14} aria-hidden="true" />
      )}
    </span>
  )
}

/** Any knife the collector owns, by name. */
export function KnifeSearch({
  knives,
  picked,
  pickedLabel,
  disabled,
  onPick,
}: {
  knives: Knife[]
  /** Ids of the knives that get a tick, read out as `pickedLabel`. */
  picked: ReadonlySet<string>
  pickedLabel: string
  disabled: boolean
  onPick: (knife: Knife) => void
}) {
  const [query, setQuery] = useState('')
  const found = useMemo(
    () => (query.trim() ? searchKnives(knives, query) : knives),
    [knives, query],
  )
  return (
    <Combobox.Root
      items={knives}
      filteredItems={found}
      filter={null}
      value={null}
      onValueChange={(knife: Knife | null) => {
        if (!knife) return
        onPick(knife)
        setQuery('')
      }}
      itemToStringLabel={(knife: Knife) => fullKnifeName(knife)}
      inputValue={query}
      onInputValueChange={setQuery}
      disabled={disabled}
      autoHighlight
    >
      <div className={styles.search}>
        <Search aria-hidden="true" />
        <Combobox.Input
          data-slot="input"
          aria-label="Choose another knife"
          placeholder="Another knife…"
          // Escape closes the list first, and only then what is around it.
          onKeyDown={(event) => {
            if (
              event.key === 'Escape' &&
              event.currentTarget.getAttribute('aria-expanded') === 'true'
            )
              event.stopPropagation()
          }}
          className="h-8 w-full rounded-lg border border-input bg-background pr-2 pl-8 text-base text-foreground sm:text-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30"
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
                  <OptionThumb knife={knife} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">
                      {knifeName(knife)}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground group-data-highlighted/option:text-accent-foreground">
                      {knife.brand}
                    </span>
                  </span>
                  {picked.has(knife.id) && (
                    <>
                      <Check aria-hidden="true" className="size-4 shrink-0" />
                      <span className="sr-only">, {pickedLabel}</span>
                    </>
                  )}
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  )
}

/**
 * Picks the knives carried on one day: usual combinations and recent knives
 * with one tap, any other knife by name. Every tap is saved at once, and a
 * second tap takes the knife off again.
 */
export function KnifePicker({
  day,
  compact = false,
  onPick,
}: {
  /** The day the knives are logged for, YYYY-MM-DD. */
  day: string
  compact?: boolean
  onPick?: () => void
}) {
  const { entries } = useCarry()
  const { ownedKnives } = useKnives()
  const { carried, disabled, setKnives } = useCarryDay(day)
  const sets = useMemo(
    () => carrySets(ownedKnives, entries, day).slice(0, compact ? 1 : 2),
    [ownedKnives, entries, day, compact],
  )
  const shelf = useMemo(
    () => carryShelf(ownedKnives, entries, day, compact ? 4 : 6),
    [ownedKnives, entries, day, compact],
  )
  const carryable = useMemo(() => ownedKnives.filter(canCarry), [ownedKnives])

  function change(knives: readonly Knife[], add: boolean) {
    onPick?.()
    void setKnives(knives, add)
  }

  return (
    <div className={styles.root} data-compact={compact || undefined}>
      {sets.length > 0 && (
        <section>
          <h3 className={styles.label}>Often together</h3>
          <ul className={styles.sets}>
            {sets.map(({ knives, days }) => {
              const all = knives.every(({ id }) => carried.has(id))
              const names = knives.map(knifeName).join(' + ')
              return (
                <li key={knives.map(({ id }) => id).join(' ')}>
                  <button
                    type="button"
                    className={styles.set}
                    aria-pressed={all}
                    disabled={disabled}
                    title={`${names}, ${days} days together`}
                    onClick={() => change(knives, !all)}
                  >
                    <span className={styles.photos}>
                      {knives.slice(0, 2).map((knife) => (
                        <Photo key={knife.id} knife={knife} />
                      ))}
                    </span>
                    <strong>{names}</strong>
                    <span className={styles.days}>{days} days</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      )}
      {shelf.length > 0 && (
        <section>
          {!compact && <h3 className={styles.label}>Recent and pinned</h3>}
          <ul aria-label="Knives to pick from" className={styles.tiles}>
            {shelf.map((knife) => {
              const selected = carried.has(knife.id)
              return (
                <li key={knife.id}>
                  <button
                    type="button"
                    className={styles.tile}
                    aria-pressed={selected}
                    // A knife sold since can only be taken off the day.
                    disabled={disabled || (!selected && !canCarry(knife))}
                    title={fullKnifeName(knife)}
                    onClick={() => change([knife], !selected)}
                  >
                    <Photo knife={knife} />
                    <span className={styles.name}>{knifeName(knife)}</span>
                    {selected && (
                      <span className={styles.tick}>
                        <Check aria-hidden="true" />
                      </span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      )}
      <KnifeSearch
        knives={carryable}
        picked={carried}
        pickedLabel="carried"
        disabled={disabled}
        onPick={(knife) => change([knife], true)}
      />
    </div>
  )
}
