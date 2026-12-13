'use client'

import { useEffect, useId, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { ColumnResizeHandle } from '@/components/column-resize-handle'
import { KnifeHistoryPanel } from '@/components/knife-history-panel'
import { MaintenanceSection } from '@/components/maintenance/maintenance-section'
import { KnifePricePanel } from '@/components/price-drops/knife-price-panel'
import { useStoredValue } from '@/components/price-drops/price-ui'
import { BenchFeed } from '@/components/bench/bench-feed'
import { BenchKnife } from '@/components/bench/bench-knife'
import { useBenchWorkspace } from '@/components/bench/bench-workspace'
import {
  BENCH_SPLIT_DEFAULT,
  benchSplitRange,
  parseBenchSplit,
} from '@/lib/bench-collection'
import type { Knife } from '@/lib/data'
import { hasServerRuntime } from '@/lib/runtime-capabilities'

const SPLIT_KEY = 'bladevault-bench-split'
const TAB_LABELS = {
  market: 'Market',
  maintenance: 'Maintenance',
  history: 'History',
} as const
type BenchTab = keyof typeof TAB_LABELS

/**
 * Bench's Collection page. The list lives in the shell's sidebar; this is
 * the space to its right: the open knife beside its market, or the latest
 * price changes while no knife is open.
 */
export function BenchCollection() {
  const { openKnife } = useBenchWorkspace()
  return (
    <div data-bench-collection>
      <h1 className="sr-only">Collection</h1>
      {openKnife ? <BenchSplit knife={openKnife} /> : <BenchFeed />}
    </div>
  )
}

/** The knife and its market side by side, with a draggable divider. */
function BenchSplit({ knife }: { knife: Knife }) {
  const splitRef = useRef<HTMLDivElement>(null)
  const knifePaneId = useId()
  const [width, setWidth] = useState(0)
  const [saved, setSaved] = useStoredValue<string>(
    SPLIT_KEY,
    String(BENCH_SPLIT_DEFAULT),
    parseBenchSplit,
  )
  // While dragging only this follows the pointer; the release saves it.
  const [dragged, setDragged] = useState<number | null>(null)
  const draggedRef = useRef<number | null>(null)

  useEffect(() => {
    const split = splitRef.current
    if (!split) return
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    )
    observer.observe(split)
    return () => observer.disconnect()
  }, [])

  const { min, max } = benchSplitRange(width)
  const clamp = (share: number) => Math.min(max, Math.max(min, share))
  const share = dragged ?? (width ? clamp(Number(saved)) : Number(saved))
  const save = (next: number) => setSaved(clamp(next).toFixed(2))

  return (
    <div
      ref={splitRef}
      data-bench-split
      data-resizing={dragged !== null || undefined}
      style={
        {
          '--bench-columns': `minmax(0, ${share}fr) minmax(0, ${100 - share}fr)`,
          '--bench-share': `${share}%`,
        } as CSSProperties
      }
    >
      <BenchKnife key={knife.id} id={knifePaneId} knife={knife} />
      <BenchInfo knife={knife} />
      <ColumnResizeHandle
        label="Knife column width"
        controls={knifePaneId}
        className="bench-divider"
        valueMin={min}
        valueMax={max}
        valueNow={share}
        valueText={`${Math.round(share)}% knife, ${Math.round(100 - share)}% market`}
        onResizeStart={() => {
          draggedRef.current = share
          setDragged(share)
        }}
        onPointerX={(clientX) => {
          const bounds = splitRef.current?.getBoundingClientRect()
          if (!bounds?.width) return
          const next = clamp(((clientX - bounds.left) / bounds.width) * 100)
          draggedRef.current = next
          setDragged(next)
        }}
        onResizeEnd={() => {
          if (draggedRef.current === null) return
          save(draggedRef.current)
          draggedRef.current = null
          setDragged(null)
        }}
        onStep={(direction, large) =>
          save(share + direction * (large ? 10 : 2))
        }
        onHome={() => save(min)}
        onEnd={() => save(max)}
        onReset={() => setSaved(String(BENCH_SPLIT_DEFAULT))}
      />
    </div>
  )
}

/** Market, maintenance and history of the open knife, Market first. */
function BenchInfo({ knife }: { knife: Knife }) {
  const { changes } = useBenchWorkspace()
  const baseId = useId()
  // Market needs the server (price monitoring); the static app has none.
  const tabs: readonly BenchTab[] = hasServerRuntime()
    ? ['market', 'maintenance', 'history']
    : ['maintenance', 'history']
  const [chosen, setChosen] = useState<BenchTab>('market')
  const tab = tabs.includes(chosen) ? chosen : tabs[0]

  return (
    <section data-bench-info aria-label="Market, maintenance and history">
      <div role="tablist" aria-label="Knife information" data-bench-tabs>
        {tabs.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            id={`${baseId}-tab-${value}`}
            aria-selected={tab === value}
            aria-controls={`${baseId}-panel`}
            tabIndex={tab === value ? 0 : -1}
            onClick={() => setChosen(value)}
            onKeyDown={(event) => {
              const index = tabs.indexOf(value)
              const next =
                event.key === 'ArrowRight'
                  ? tabs[(index + 1) % tabs.length]
                  : event.key === 'ArrowLeft'
                    ? tabs[(index + tabs.length - 1) % tabs.length]
                    : event.key === 'Home'
                      ? tabs[0]
                      : event.key === 'End'
                        ? tabs[tabs.length - 1]
                        : null
              if (!next) return
              event.preventDefault()
              setChosen(next)
              document.getElementById(`${baseId}-tab-${next}`)?.focus()
            }}
          >
            {TAB_LABELS[value]}
          </button>
        ))}
      </div>
      {/* Keyed by knife, so one knife's data never shows under another. */}
      <div
        key={knife.id}
        role="tabpanel"
        id={`${baseId}-panel`}
        aria-labelledby={`${baseId}-tab-${tab}`}
        data-bench-panel={tab}
      >
        {tab === 'market' && (
          <KnifePricePanel
            knifeId={knife.id}
            variant="pane"
            monthChange={changes.knives.get(knife.id) ?? null}
            sourceMonthChanges={changes.sources}
          />
        )}
        {tab === 'maintenance' && <MaintenanceSection knifeId={knife.id} />}
        {tab === 'history' && <KnifeHistoryPanel knife={knife} />}
      </div>
    </section>
  )
}
