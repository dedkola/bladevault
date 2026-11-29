'use client'

import { useId, useMemo, useState } from 'react'
import { ListChecks, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { SettingsRow } from '@/components/settings-panels'
import { useKnives } from '@/components/providers/knives-provider'
import { useWishlist } from '@/components/providers/wishlist-provider'
import type { Knife } from '@/lib/data'
import type {
  PriceMonitorScope,
  PriceMonitorScopeKind,
} from '@/lib/settings-shared'

const knifeLabel = (knife: Pick<Knife, 'brand' | 'name'>) =>
  `${knife.brand} ${knife.name}`.trim() || 'Untitled knife'

export const knivesLabel = (count: number) =>
  `${count} ${count === 1 ? 'knife' : 'knives'}`

const OPTIONS: ReadonlyArray<{
  kind: PriceMonitorScopeKind
  label: string
  description: string
}> = [
  {
    kind: 'wishlist',
    label: 'Wishlist only',
    description:
      'Knives on the Wishlist, including ones added later. Nothing else is checked on schedule.',
  },
  {
    kind: 'everything',
    label: 'Everything, Wishlist first',
    description:
      'At each store, Wishlist knives come first. The rest of the collection is checked after them, at most once a day, and notifies only about a super sale or its target price.',
  },
  {
    kind: 'selected',
    label: 'Selected knives',
    description: 'Only the knives you choose.',
  },
]

/** What to monitor: one choice of three, saved as soon as it is made. */
export function MonitorScopeSettings({
  scope,
  disabled,
  onChange,
}: {
  scope: PriceMonitorScope
  disabled?: boolean
  onChange: (next: PriceMonitorScope) => void
}) {
  const { knives } = useKnives()
  const { items: wishlistItems } = useWishlist()
  const [editing, setEditing] = useState(false)
  const name = useId()

  const existing = new Set(knives.map((knife) => knife.id))
  const counts: Record<PriceMonitorScopeKind, number> = {
    wishlist: wishlistItems.filter((item) => existing.has(item.knifeId)).length,
    everything: knives.length,
    selected: scope.knifeIds.filter((id) => existing.has(id)).length,
  }

  const choose = (kind: PriceMonitorScopeKind) => {
    // An empty selection monitors nothing: choose knives first.
    if (kind === 'selected' && !counts.selected) setEditing(true)
    else onChange({ kind, knifeIds: scope.knifeIds })
  }

  return (
    <SettingsRow
      className="settings-row-stack"
      label="What to monitor"
      description="Which knives are checked on schedule, even with Always monitor. Check now works for any knife."
    >
      <fieldset
        data-monitor-scope={scope.kind}
        disabled={disabled}
        className="w-full min-w-0 space-y-1"
      >
        <legend className="sr-only">What to monitor</legend>
        {OPTIONS.map((option) => {
          const id = `${name}-${option.kind}`
          return (
            <div key={option.kind} className="flex items-start gap-2.5 py-1.5">
              <input
                type="radio"
                id={id}
                name={name}
                checked={scope.kind === option.kind}
                onChange={() => choose(option.kind)}
                aria-describedby={`${id}-description`}
                className="mt-0.5 size-4 shrink-0 accent-[var(--bladevault-gold)]"
              />
              <div className="min-w-0 flex-1">
                <label htmlFor={id} className="text-sm text-foreground">
                  {option.label}
                </label>
                <span className="ml-2 text-xs text-muted-foreground">
                  {knivesLabel(counts[option.kind])}
                </span>
                <p
                  id={`${id}-description`}
                  className="mt-0.5 text-xs text-muted-foreground"
                >
                  {option.description}
                </p>
              </div>
              {option.kind === 'selected' ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={disabled}
                  onClick={() => setEditing(true)}
                >
                  <ListChecks className="size-3.5" />
                  Choose…
                </Button>
              ) : null}
            </div>
          )
        })}
      </fieldset>

      {editing ? (
        <ScopeDialog
          scope={scope}
          knives={knives}
          onClose={() => setEditing(false)}
          onApply={(knifeIds) => {
            onChange({ kind: 'selected', knifeIds })
            setEditing(false)
          }}
        />
      ) : null}
    </SettingsRow>
  )
}

function ScopeDialog({
  scope,
  knives,
  onClose,
  onApply,
}: {
  scope: PriceMonitorScope
  knives: readonly Knife[]
  onClose: () => void
  onApply: (knifeIds: string[]) => void
}) {
  const [draftIds, setDraftIds] = useState(scope.knifeIds)
  const [query, setQuery] = useState('')
  const [selectedOnly, setSelectedOnly] = useState(false)

  const picked = useMemo(() => new Set(draftIds), [draftIds])
  const sorted = useMemo(
    () =>
      [...knives].sort((a, b) =>
        knifeLabel(a).localeCompare(knifeLabel(b), undefined, {
          sensitivity: 'base',
        }),
      ),
    [knives],
  )
  const visible = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return sorted.filter((knife) => {
      if (selectedOnly && !picked.has(knife.id)) return false
      if (!words.length) return true
      const text = `${knife.brand} ${knife.name}`.toLowerCase()
      return words.every((word) => text.includes(word))
    })
  }, [sorted, query, selectedOnly, picked])
  const existing = useMemo(() => new Set(knives.map((k) => k.id)), [knives])
  const pickedCount = draftIds.filter((id) => existing.has(id)).length

  const setKnives = (ids: Iterable<string>) => setDraftIds([...new Set(ids)])
  const toggleKnife = (id: string) =>
    setKnives(
      picked.has(id)
        ? draftIds.filter((value) => value !== id)
        : [...draftIds, id],
    )
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent data-monitor-scope-dialog className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Selected knives</DialogTitle>
          <DialogDescription>
            Only these knives are checked on schedule. Others keep their stores
            and history but are not checked on schedule.
          </DialogDescription>
        </DialogHeader>

        <div className="min-w-0 rounded-lg border border-[var(--bladevault-line)]">
          <div className="flex flex-wrap items-center gap-2 border-b border-[var(--bladevault-line)] p-2">
            <div className="relative min-w-40 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search brand or model"
                aria-label="Search knives"
                className="h-8 pl-7"
              />
            </div>
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Checkbox
                checked={selectedOnly}
                onCheckedChange={(checked) => setSelectedOnly(checked)}
              />
              Selected only
            </label>
          </div>
          <ul
            aria-label="Knives"
            className="max-h-[min(45vh,22rem)] overflow-y-auto"
          >
            {visible.map((knife) => (
              <li
                key={knife.id}
                className="border-t border-[var(--bladevault-line)]/60 first:border-t-0"
              >
                <label className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-sm hover:bg-[var(--bladevault-surface-soft)]">
                  <Checkbox
                    checked={picked.has(knife.id)}
                    onCheckedChange={() => toggleKnife(knife.id)}
                  />
                  <span className="min-w-0 flex-1 truncate">
                    {knifeLabel(knife)}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {knife.sold
                      ? 'sold'
                      : knife.specs.price?.trim() || 'no price'}
                  </span>
                </label>
              </li>
            ))}
            {!visible.length ? (
              <li className="px-3 py-4 text-sm text-muted-foreground">
                No knives match.
              </li>
            ) : null}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--bladevault-line)] px-3 py-2 text-xs text-muted-foreground">
            <span>
              {pickedCount} of {knives.length} selected
            </span>
            <span className="flex gap-3">
              <button
                type="button"
                className="underline disabled:no-underline disabled:opacity-50"
                disabled={!visible.length}
                onClick={() =>
                  setKnives([...draftIds, ...visible.map((knife) => knife.id)])
                }
              >
                Select all shown
              </button>
              <button
                type="button"
                className="underline disabled:no-underline disabled:opacity-50"
                disabled={!draftIds.length}
                onClick={() => setKnives([])}
              >
                Clear
              </button>
            </span>
          </div>
        </div>

        <DialogFooter className="sm:items-center">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!pickedCount} onClick={() => onApply(draftIds)}>
            Apply
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
