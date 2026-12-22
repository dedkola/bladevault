'use client'

import { revealFocusedItem } from '@/lib/reveal-focused-item'
import { isModernThemeFamily } from '@/lib/settings-shared'
import { useComparisons } from '@/components/providers/comparisons-provider'
import { useSearchParams } from 'next/navigation'
import { MoreHorizontal, Plus, Pencil } from 'lucide-react'

import {
  type ReactNode,
  type CSSProperties,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import Image from '@/components/vault-image'
import Link from 'next/link'
import {
  ArchiveX,
  FileDown,
  ImageIcon,
  ListPlus,
  Printer,
  X,
} from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { EmptyState } from '@/components/empty-state'
import { getImageUrl, Knife, matchesGlobalKnifeSearch } from '@/lib/data'
import { useKnives } from '@/components/providers/knives-provider'
import { SearchField } from '@/components/search-field'
import { getHourCycle } from '@/lib/time-format'
import { formatDimension, formatWeight } from '@/lib/measurements'
import { formatCollectionPrice } from '@/lib/lumen-collection'
import type { DimensionUnit } from '@/lib/settings-shared'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Card, CardContent } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

function HorizontalScrollArea({
  children,
  label,
  className,
  viewportClassName,
}: {
  children: ReactNode
  label: string
  className?: string
  viewportClassName?: string
}) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const [hasRightOverflow, setHasRightOverflow] = useState(false)

  const updateOverflow = useCallback(() => {
    const viewport = viewportRef.current
    if (!viewport) return

    const nextHasRightOverflow =
      viewport.scrollLeft + viewport.clientWidth < viewport.scrollWidth - 1

    setHasRightOverflow((current) =>
      current === nextHasRightOverflow ? current : nextHasRightOverflow,
    )
  }, [])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return

    const frame = window.requestAnimationFrame(updateOverflow)
    const resizeObserver = new ResizeObserver(updateOverflow)
    const mutationObserver = new MutationObserver(updateOverflow)

    resizeObserver.observe(viewport)
    if (viewport.firstElementChild instanceof HTMLElement) {
      resizeObserver.observe(viewport.firstElementChild)
    }
    mutationObserver.observe(viewport, { childList: true, subtree: true })
    viewport.addEventListener('scroll', updateOverflow, { passive: true })

    return () => {
      window.cancelAnimationFrame(frame)
      resizeObserver.disconnect()
      mutationObserver.disconnect()
      viewport.removeEventListener('scroll', updateOverflow)
    }
  }, [updateOverflow])

  return (
    <div className={cn('relative min-w-0', className)}>
      <div
        ref={viewportRef}
        className={cn(
          // Keeps an item that Tab scrolls into view clear of the fade.
          'scroll-pr-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
          viewportClassName,
        )}
        role="region"
        aria-label={label}
        tabIndex={0}
        onFocus={revealFocusedItem}
      >
        {children}
      </div>
      <div
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute inset-y-0 right-0 z-40 w-8 bg-gradient-to-l from-background to-transparent opacity-0 transition-opacity',
          hasRightOverflow && 'opacity-100',
        )}
      />
    </div>
  )
}

const builtInCompareRows = [
  { label: 'Overall Length', key: 'specs.overallLength' },
  { label: 'Blade Length', key: 'specs.bladeLength' },
  { label: 'Blade Thickness', key: 'specs.bladeThickness' },
  { label: 'Handle Length', key: 'specs.handleLength' },
  { label: 'Weight', key: 'specs.weight' },
  { label: 'Blade Material', key: 'specs.bladeMaterial' },
  { label: 'Blade Style', key: 'bladeStyle' },
  { label: 'Blade Coating / Finish', key: 'specs.bladeCoating' },
  { label: 'Hardness', key: 'specs.hardness' },
  { label: 'Locking Mechanism', key: 'specs.lockingMechanism' },
  { label: 'Handle Material', key: 'handleMaterial' },
  { label: 'Model Number', key: 'specs.modelNumber' },
  { label: 'Price', key: 'specs.price' },
  { label: 'Country', key: 'specs.country' },
] as const

type BuiltInCompareRowKey = (typeof builtInCompareRows)[number]['key']
type CompareRowKey = BuiltInCompareRowKey | `custom:${string}`

function getRowValue(
  knife: Knife,
  rowKey: CompareRowKey,
  dimensionUnit: DimensionUnit,
  currency: string,
): string {
  let value: string | undefined

  if (rowKey.startsWith('custom:')) {
    const fieldId = rowKey.slice('custom:'.length)
    value = knife.customFields[fieldId]
  } else if (rowKey.includes('.')) {
    const specKey = rowKey.split('.')[1] as keyof Knife['specs']
    value = knife.specs[specKey]
  } else {
    const knifeKey = rowKey as 'bladeStyle' | 'handleMaterial'
    value = knife[knifeKey]
  }

  if (
    [
      'specs.overallLength',
      'specs.bladeLength',
      'specs.bladeThickness',
      'specs.handleLength',
    ].includes(rowKey)
  )
    return formatDimension(value, dimensionUnit) || '—'
  if (rowKey === 'specs.weight')
    return formatWeight(value, dimensionUnit) || '—'
  if (rowKey === 'specs.price' && value?.trim())
    return formatCollectionPrice(value.trim(), currency)
  return value?.trim() || '—'
}

function getSearchResultSummary(knife: Knife): string {
  return [
    knife.specs.modelNumber ? `Model ${knife.specs.modelNumber}` : '',
    knife.specs.bladeMaterial,
    knife.bladeStyle,
    knife.handleMaterial,
    knife.specs.country,
  ]
    .filter(Boolean)
    .join(' · ')
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function buildPrintableHtml(
  comparedKnives: Knife[],
  generatedAt: string,
  compareRows: { label: string; key: CompareRowKey }[],
  comparisonName: string,
  dimensionUnit: DimensionUnit,
  currency: string,
) {
  const headerCells = comparedKnives
    .map((knife) => `<th>${escapeHtml(`${knife.brand} ${knife.name}`)}</th>`)
    .join('')

  const bodyRows = compareRows
    .map((row) => {
      const cells = comparedKnives
        .map(
          (knife) =>
            `<td>${escapeHtml(getRowValue(knife, row.key, dimensionUnit, currency))}</td>`,
        )
        .join('')
      return `<tr><th>${escapeHtml(row.label)}</th>${cells}</tr>`
    })
    .join('')

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(comparisonName)} — BladeVault</title>
  <style>
    body {
      margin: 24px;
      color: #111827;
      font-family: "Segoe UI", "Helvetica Neue", Helvetica, Arial, sans-serif;
      print-color-adjust: exact;
      -webkit-print-color-adjust: exact;
    }
    h1 {
      margin: 0 0 6px;
      font-size: 24px;
    }
    p {
      margin: 0 0 18px;
      color: #4b5563;
      font-size: 12px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      font-size: 12px;
    }
    thead th {
      background: #111827;
      color: #ffffff;
      text-align: left;
      border: 1px solid #d1d5db;
      padding: 8px;
      word-wrap: break-word;
    }
    tbody th {
      background: #f3f4f6;
      text-align: left;
      font-weight: 600;
    }
    td, tbody th {
      border: 1px solid #d1d5db;
      padding: 7px 8px;
      word-wrap: break-word;
      vertical-align: top;
    }
    tbody tr:nth-child(even) td {
      background: #f9fafb;
    }
    @media print {
      body {
        margin: 12mm;
      }
    }
  </style>
</head>
<body>
  <h1>${escapeHtml(comparisonName)} — BladeVault</h1>
  <p>Generated ${escapeHtml(generatedAt)}</p>
  <table>
    <thead>
      <tr>
        <th>Feature</th>
        ${headerCells}
      </tr>
    </thead>
    <tbody>
      ${bodyRows}
    </tbody>
  </table>
</body>
</html>`
}

export default function ComparePage() {
  const {
    knives,
    pinnedItemsFirst,
    timeFormat,
    customFieldDefinitions,
    showFeedback,
    themeStyle,
    dimensionUnit,
    collectionCurrency = 'USD',
  } = useKnives()
  const isModern = isModernThemeFamily(themeStyle) || themeStyle === 'alloy'
  const [hoveredCell, setHoveredCell] = useState<{
    knifeId: string
    rowKey: CompareRowKey
  } | null>(null)
  const {
    lists,
    active,
    loading: comparisonsLoading,
    error: comparisonsError,
    busy: comparisonsBusy,
    refresh: refreshComparisons,
    mutate,
    open,
    navigate,
  } = useComparisons()
  const requestedList = useSearchParams().get('list')
  const compareIds = useMemo(() => active?.ids ?? [], [active])
  const showDifferencesOnly = Boolean(active?.differencesOnly)
  const setShowDifferencesOnly = (value: boolean) => {
    if (active)
      void mutate({
        action: 'preference',
        id: active.id,
        expectedRevision: active.revision,
        differencesOnly: value,
      }).catch((error) => showFeedback(error.message, 'error'))
  }
  const [query, setQuery] = useState('')
  const [isBulkAdding, setIsBulkAdding] = useState(false)
  const printFrameRef = useRef<HTMLIFrameElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const debouncedQuery = useDebouncedValue(query, 200)

  const compareRows: { label: string; key: CompareRowKey }[] = useMemo(
    () => [
      ...builtInCompareRows,
      ...customFieldDefinitions.map((field) => ({
        label: field.name,
        key: `custom:${field.id}` as `custom:${string}`,
      })),
    ],
    [customFieldDefinitions],
  )

  useEffect(() => {
    return () => {
      printFrameRef.current?.remove()
      printFrameRef.current = null
    }
  }, [])

  useEffect(() => {
    const handleSearchShortcut = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const isTyping =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target?.isContentEditable

      if (event.key === '/' && !isTyping) {
        event.preventDefault()
        if (isModern && active) open({ kind: 'add', id: active.id })
        else searchInputRef.current?.focus()
        return
      }

      if (
        event.key === 'Escape' &&
        document.activeElement === searchInputRef.current &&
        query
      ) {
        event.preventDefault()
        setQuery('')
      }
    }

    window.addEventListener('keydown', handleSearchShortcut)
    return () => window.removeEventListener('keydown', handleSearchShortcut)
  }, [query, isModern, active, open])

  const comparedKnives = compareIds
    .map((id) => knives.find((knife) => knife.id === id))
    .filter((knife): knife is Knife => Boolean(knife))
  const availableKnives = useMemo(
    () =>
      knives
        .filter((knife) => !compareIds.includes(knife.id))
        .sort((left, right) => {
          if (pinnedItemsFirst && left.pinned !== right.pinned) {
            return left.pinned ? -1 : 1
          }

          return (
            left.brand.localeCompare(right.brand) ||
            left.name.localeCompare(right.name)
          )
        }),
    [compareIds, knives, pinnedItemsFirst],
  )
  const filteredAvailableKnives = useMemo(() => {
    if (!debouncedQuery.trim()) return []

    return availableKnives.filter((knife) =>
      matchesGlobalKnifeSearch(knife, debouncedQuery),
    )
  }, [availableKnives, debouncedQuery])
  const hasSearchQuery = query.trim().length > 0
  const isSearchPending = query.trim() !== debouncedQuery.trim()

  const handleSelect = async (id: string) => {
    if (!id) return
    if (compareIds.includes(id)) return
    try {
      if (!active) return
      await mutate({
        action: 'add',
        id: active.id,
        expectedRevision: active.revision,
        ids: [id],
      })
      showFeedback(`Added to ${active.name}`)
    } catch (error) {
      showFeedback(
        error instanceof Error ? error.message : 'Could not add to compare.',
        'error',
      )
    }
  }

  const handleBulkAdd = async () => {
    const ids = filteredAvailableKnives.map((knife) => knife.id)
    if (ids.length === 0) return

    try {
      setIsBulkAdding(true)
      if (!active) return
      await mutate({
        action: 'add',
        id: active.id,
        expectedRevision: active.revision,
        ids,
      })
      showFeedback(
        `Added ${ids.length} ${ids.length === 1 ? 'knife' : 'knives'} to compare`,
      )
    } catch (error) {
      showFeedback(
        error instanceof Error
          ? error.message
          : 'Could not add matching knives to compare.',
        'error',
      )
    } finally {
      setIsBulkAdding(false)
    }
  }

  const handleRemove = (id: string) => {
    if (active)
      void mutate(
        {
          action: 'remove',
          id: active.id,
          expectedRevision: active.revision,
          ids: [id],
        },
        `Removed from ${active.name}`,
      ).catch((error) => showFeedback(error.message, 'error'))
  }

  const hasComparedKnives = comparedKnives.length > 0
  const visibleCompareRows = useMemo(() => {
    if (!showDifferencesOnly) return compareRows

    return compareRows.filter((row) => {
      const values = new Set(
        comparedKnives.map((knife) =>
          getRowValue(knife, row.key, dimensionUnit, collectionCurrency),
        ),
      )
      return values.size > 1
    })
  }, [
    compareRows,
    comparedKnives,
    showDifferencesOnly,
    dimensionUnit,
    collectionCurrency,
  ])

  const handleExportPdf = async () => {
    if (!hasComparedKnives) return

    const [{ jsPDF }, { default: autoTable }] = await Promise.all([
      import('jspdf'),
      import('jspdf-autotable'),
    ])

    const doc = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: 'a4',
    })

    const title = `BladeVault — ${active?.name ?? 'Comparison'}`
    const head = [
      [
        'Feature',
        ...comparedKnives.map((knife) => `${knife.brand} ${knife.name}`),
      ],
    ]
    const body = visibleCompareRows.map((row) => [
      row.label,
      ...comparedKnives.map((knife) =>
        getRowValue(knife, row.key, dimensionUnit, collectionCurrency),
      ),
    ])

    autoTable(doc, {
      startY: 18,
      head,
      body,
      theme: 'grid',
      styles: {
        fontSize: 8,
        cellPadding: 2,
      },
      headStyles: {
        fillColor: [17, 24, 39],
        textColor: [255, 255, 255],
      },
      alternateRowStyles: {
        fillColor: [249, 250, 251],
      },
      columnStyles: {
        0: {
          fontStyle: 'bold',
          cellWidth: 46,
        },
      },
      didDrawPage: () => {
        doc.setFontSize(12)
        doc.text(title, 14, 12)
      },
    })

    doc.save(
      `bladevault-${(active?.name ?? 'comparison').replace(/[^\p{L}\p{N}-]+/gu, '-').toLowerCase()}-${new Date().toISOString().slice(0, 10)}.pdf`,
    )
  }

  const handlePrint = () => {
    if (!hasComparedKnives) return

    const generatedAt = new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      hourCycle: getHourCycle(timeFormat),
    }).format(new Date())
    const printableHtml = buildPrintableHtml(
      comparedKnives,
      generatedAt,
      visibleCompareRows,
      active?.name ?? 'Comparison',
      dimensionUnit,
      collectionCurrency,
    )

    printFrameRef.current?.remove()

    const iframe = document.createElement('iframe')
    printFrameRef.current = iframe
    iframe.setAttribute('aria-hidden', 'true')
    iframe.title = 'BladeVault Print Frame'
    iframe.style.position = 'fixed'
    iframe.style.right = '0'
    iframe.style.bottom = '0'
    iframe.style.width = '0'
    iframe.style.height = '0'
    iframe.style.border = '0'
    iframe.style.opacity = '0'
    iframe.style.pointerEvents = 'none'

    iframe.addEventListener(
      'load',
      () => {
        const frameWindow = iframe.contentWindow
        if (!frameWindow) {
          iframe.remove()
          if (printFrameRef.current === iframe) {
            printFrameRef.current = null
          }
          return
        }

        let fallbackTimer = 0
        const cleanup = () => {
          frameWindow.removeEventListener('afterprint', cleanup)
          window.clearTimeout(fallbackTimer)
          iframe.remove()
          if (printFrameRef.current === iframe) {
            printFrameRef.current = null
          }
        }

        frameWindow.addEventListener('afterprint', cleanup, { once: true })
        fallbackTimer = window.setTimeout(cleanup, 10_000)

        frameWindow.focus()
        window.setTimeout(() => {
          try {
            frameWindow.print()
          } catch {
            cleanup()
          }
        }, 50)
      },
      { once: true },
    )

    document.body.appendChild(iframe)
    iframe.srcdoc = printableHtml
  }

  return (
    <div
      data-compare-content
      data-modern-compare={isModern || undefined}
      data-alloy-compare={themeStyle === 'alloy' || undefined}
      className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 w-full"
    >
      {requestedList &&
        !comparisonsLoading &&
        !lists.some((list) => list.id === requestedList) && (
          <p
            role="status"
            className="mb-3 rounded-lg border bg-muted p-3 text-sm"
          >
            This comparison no longer exists.{' '}
            {active
              ? 'Showing another saved comparison.'
              : 'Create a new comparison to get started.'}
          </p>
        )}
      {!isModern && lists.length > 0 && (
        <label className="mb-4 block md:hidden">
          <span className="sr-only">Switch comparison</span>
          <select
            aria-label="Switch comparison"
            value={active?.id ?? ''}
            onChange={(event) => navigate(event.target.value)}
            className="w-full rounded-md border bg-background p-2 text-sm"
          >
            {lists.map((list) => (
              <option key={list.id} value={list.id}>
                {list.name} ({list.ids.length})
              </option>
            ))}
          </select>
        </label>
      )}
      {themeStyle === 'alloy' ? (
        <h1 className="sr-only">Compare</h1>
      ) : (
        <PageHeader
          title={<span className="break-all">{active?.name ?? 'Compare'}</span>}
          titleAction={
            active ? (
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => open({ kind: 'rename', id: active.id })}
                aria-label="Rename comparison"
              >
                <Pencil className="size-4" />
              </Button>
            ) : undefined
          }
          description={
            active
              ? `${active.ids.length} ${active.ids.length === 1 ? 'knife' : 'knives'} · Saved comparison`
              : undefined
          }
          actions={
            active ? (
              <div
                data-compare-head-actions
                className="flex w-full flex-wrap justify-end gap-2 sm:w-auto"
              >
                <Button
                  variant={isModern ? 'outline' : 'default'}
                  size="sm"
                  onClick={() => open({ kind: 'add', id: active.id })}
                  disabled={comparisonsBusy}
                >
                  <Plus className="size-4" />
                  Add knives
                </Button>
                <Button
                  variant="outline"
                  size="icon-sm"
                  onClick={() => open({ kind: 'options', id: active.id })}
                  aria-label="Comparison options"
                >
                  <MoreHorizontal className="size-4" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void handleExportPdf()
                  }}
                  disabled={!hasComparedKnives || comparisonsBusy}
                >
                  <FileDown className="mr-2 h-4 w-4" />
                  Export PDF
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handlePrint}
                  disabled={!hasComparedKnives || comparisonsBusy}
                >
                  <Printer className="mr-2 h-4 w-4" />
                  Print
                </Button>
              </div>
            ) : undefined
          }
        />
      )}

      {isModern && !comparisonsLoading && !comparisonsError && (
        <div data-alloy-compare-tabs-row={themeStyle === 'alloy' || undefined}>
          <nav
            data-compare-tabs
            aria-label="Saved comparisons"
            onFocus={revealFocusedItem}
          >
            {lists.map((list) => (
              <Link
                key={list.id}
                href={`/compare?list=${encodeURIComponent(list.id)}`}
                aria-current={active?.id === list.id ? 'page' : undefined}
              >
                {list.name}
                <span>{list.ids.length}</span>
              </Link>
            ))}
            <Button
              variant="outline"
              size="sm"
              onClick={() => open({ kind: 'create' })}
            >
              <Plus className="size-3" /> New comparison
            </Button>
          </nav>
          {themeStyle === 'alloy' && active && (
            <div data-alloy-compare-exports>
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Export PDF"
                title="Export PDF"
                onClick={() => void handleExportPdf()}
                disabled={!hasComparedKnives || comparisonsBusy}
              >
                <FileDown className="size-4" />
              </Button>
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Print"
                title="Print"
                onClick={handlePrint}
                disabled={!hasComparedKnives || comparisonsBusy}
              >
                <Printer className="size-4" />
              </Button>
            </div>
          )}
        </div>
      )}
      {isModern && active && !comparisonsLoading && !comparisonsError && (
        <div data-compare-toolbar>
          <div data-compare-editing>
            <span>Editing</span>
            {comparedKnives.map((knife) => (
              <span data-compare-pill key={knife.id}>
                {knife.name}
                <button
                  type="button"
                  disabled={comparisonsBusy}
                  onClick={() => handleRemove(knife.id)}
                  aria-label={`Remove ${knife.brand} ${knife.name} from compare`}
                  title="Remove from comparison"
                >
                  <X className="size-3" />
                </button>
              </span>
            ))}
            <Button
              variant="ghost"
              size="xs"
              onClick={() => open({ kind: 'create' })}
            >
              <Plus className="size-3" />
              New list
            </Button>
          </div>
          <label htmlFor="modern-differences-only" data-compare-differences>
            <Checkbox
              id="modern-differences-only"
              checked={showDifferencesOnly}
              disabled={comparedKnives.length < 2 || comparisonsBusy}
              onCheckedChange={(checked) =>
                setShowDifferencesOnly(checked === true)
              }
            />
            Differences only
          </label>
        </div>
      )}

      {comparisonsLoading ? (
        <p role="status" className="animate-pulse rounded-lg bg-muted p-6">
          Loading comparisons…
        </p>
      ) : comparisonsError ? (
        <div role="alert" className="p-4 text-destructive">
          {comparisonsError}
          <Button variant="outline" onClick={() => void refreshComparisons()}>
            Retry
          </Button>
        </div>
      ) : !active ? (
        <EmptyState
          title="A place for every shortlist"
          icon={<ArchiveX className="size-8" />}
          action={
            <Button onClick={() => open({ kind: 'create' })}>
              <Plus className="size-4" />
              New comparison
            </Button>
          }
        />
      ) : knives.length === 0 ? (
        <EmptyState
          title="Nothing to compare"
          description="Add at least one knife to use the comparison tool."
          icon={<ArchiveX className="h-8 w-8" />}
          action={
            <Button
              size="sm"
              render={<Link href="/add">Add your first knife</Link>}
              nativeButton={false}
            />
          }
        />
      ) : (
        <>
          {!isModern && (
            <Card className="mb-6 border-[var(--bladevault-line)]/80 bg-background shadow-none">
              <CardContent className="space-y-3 p-4">
                <div>
                  <div className="text-sm font-medium text-foreground">
                    Add to {active.name}
                  </div>
                </div>

                {availableKnives.length > 0 && (
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <SearchField
                      value={query}
                      onChange={setQuery}
                      placeholder="Search model name…"
                      className="mx-0 max-w-none sm:max-w-sm sm:flex-1"
                      inputRef={searchInputRef}
                      shortcutHint="/"
                    />
                    {hasSearchQuery && (
                      <div
                        className="flex items-center gap-2 sm:ml-auto"
                        aria-live="polite"
                      >
                        {isSearchPending ? (
                          <span className="text-xs text-muted-foreground">
                            Searching…
                          </span>
                        ) : (
                          <>
                            <span className="text-xs tabular-nums text-muted-foreground">
                              {filteredAvailableKnives.length}{' '}
                              {filteredAvailableKnives.length === 1
                                ? 'match'
                                : 'matches'}
                            </span>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                void handleBulkAdd()
                              }}
                              disabled={
                                filteredAvailableKnives.length === 0 ||
                                isBulkAdding ||
                                comparisonsBusy
                              }
                            >
                              <ListPlus className="mr-1.5 h-4 w-4" />
                              {isBulkAdding || comparisonsBusy
                                ? 'Adding…'
                                : `Add all ${filteredAvailableKnives.length}`}
                            </Button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {availableKnives.length > 0 && hasSearchQuery && (
                  <div
                    className="overflow-hidden rounded-lg border border-[var(--bladevault-line)]/70 bg-[color:var(--bladevault-surface-soft)]/30"
                    role="region"
                    aria-label="Available knife search results"
                  >
                    <div className="border-b border-[var(--bladevault-line)]/60 px-3 py-2 text-[10px] font-medium uppercase tracking-wider text-[var(--bladevault-title)]">
                      Search results
                    </div>
                    {isSearchPending ? (
                      <div className="px-3 py-5 text-center text-sm text-muted-foreground">
                        Searching…
                      </div>
                    ) : filteredAvailableKnives.length > 0 ? (
                      <ul className="max-h-56 divide-y divide-[var(--bladevault-line)]/50 overflow-y-auto">
                        {filteredAvailableKnives.map((knife) => {
                          const summary = getSearchResultSummary(knife)

                          return (
                            <li
                              key={knife.id}
                              className="flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-[color:var(--bladevault-surface-hover)]/45"
                            >
                              <div
                                data-photo-stage
                                className="relative h-12 w-16 shrink-0 overflow-hidden rounded-md border border-[var(--bladevault-line)]/60 bg-white"
                              >
                                {knife.images.length > 0 ? (
                                  <Image
                                    src={getImageUrl(knife.images[0])}
                                    alt=""
                                    fill
                                    sizes="64px"
                                    className="object-contain"
                                    referrerPolicy="no-referrer"
                                  />
                                ) : (
                                  <div className="flex h-full w-full items-center justify-center bg-muted/30">
                                    <ImageIcon className="h-5 w-5 text-muted-foreground/50" />
                                  </div>
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-sm font-medium text-foreground">
                                  {knife.brand} {knife.name}
                                </div>
                                {summary && (
                                  <div className="mt-0.5 truncate text-xs text-muted-foreground">
                                    {summary}
                                  </div>
                                )}
                              </div>
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                onClick={() => {
                                  void handleSelect(knife.id)
                                }}
                                disabled={isBulkAdding || comparisonsBusy}
                                aria-label={`Add ${knife.brand} ${knife.name} to compare`}
                              >
                                Add
                              </Button>
                            </li>
                          )
                        })}
                      </ul>
                    ) : (
                      <div className="px-3 py-5 text-center text-sm text-muted-foreground">
                        No available knives match “{query.trim()}”.
                      </div>
                    )}
                  </div>
                )}

                {comparedKnives.length > 0 && (
                  <HorizontalScrollArea
                    label="Compare lineup"
                    viewportClassName="overflow-x-auto rounded-lg"
                  >
                    <div
                      data-compare-lineup
                      className="flex min-w-max items-center gap-2 py-0.5 pr-8"
                    >
                      {comparedKnives.map((knife) => (
                        <span
                          key={knife.id}
                          className="inline-flex h-8 items-center gap-2 rounded-full border border-border bg-card pl-1 pr-1 text-xs font-medium text-foreground"
                        >
                          <span
                            data-photo-stage
                            className="relative size-6 shrink-0 overflow-hidden rounded-full border border-border bg-white"
                          >
                            {knife.images.length > 0 && (
                              <Image
                                src={getImageUrl(knife.images[0])}
                                alt=""
                                fill
                                sizes="24px"
                                className="object-contain"
                                referrerPolicy="no-referrer"
                              />
                            )}
                          </span>
                          <span className="whitespace-nowrap">
                            <span className="text-muted-foreground">
                              {knife.brand}
                            </span>{' '}
                            {knife.name}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemove(knife.id)}
                            className="inline-flex size-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            aria-label={`Remove ${knife.brand} ${knife.name} from compare`}
                            title="Remove"
                          >
                            <X className="size-3.5" />
                          </button>
                        </span>
                      ))}
                    </div>
                  </HorizontalScrollArea>
                )}
              </CardContent>
            </Card>
          )}

          {comparedKnives.length === 0 ? (
            <EmptyState
              title="Start this comparison"
              description="Each comparison has its own selection."
              icon={<ArchiveX className="h-8 w-8" />}
              action={
                <Button
                  variant="outline"
                  size="sm"
                  render={<Link href="/collection">Browse collection</Link>}
                  nativeButton={false}
                />
              }
            />
          ) : (
            <Card
              className="min-w-0 border-[var(--bladevault-line)]/80 bg-background shadow-none xl:max-w-[var(--comparison-panel-width)]"
              style={
                {
                  '--comparison-panel-width': `${comparedKnives.length * 288 + 242}px`,
                  '--comparison-count': comparedKnives.length,
                } as CSSProperties
              }
              data-comparison-matrix
            >
              <CardContent className="space-y-3 p-4">
                {!isModern && (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-medium text-foreground xl:text-lg">
                        Comparison Matrix
                      </div>
                      {comparedKnives.length > 1 ? (
                        <div className="mt-0.5 text-xs text-muted-foreground sm:hidden">
                          Swipe to compare
                        </div>
                      ) : null}
                    </div>
                    <label
                      htmlFor="differences-only"
                      className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground"
                    >
                      <Checkbox
                        id="differences-only"
                        checked={showDifferencesOnly}
                        disabled={comparedKnives.length < 2 || comparisonsBusy}
                        onCheckedChange={(checked) =>
                          setShowDifferencesOnly(checked === true)
                        }
                      />
                      Differences only
                    </label>
                  </div>
                )}

                <HorizontalScrollArea
                  label="Comparison matrix"
                  className="rounded-xl"
                  viewportClassName="max-h-[72vh] scroll-pl-[120px] overflow-auto rounded-xl border border-[var(--bladevault-line)]/80 bg-[color:var(--bladevault-surface-soft)]/30 sm:scroll-pl-[184px] xl:scroll-pl-[216px]"
                >
                  <Table
                    className="w-auto xl:w-full"
                    containerClassName="contents"
                  >
                    <TableHeader>
                      <TableRow className="bg-[color:var(--bladevault-surface-soft)]/70 hover:bg-[color:var(--bladevault-surface-soft)]/70">
                        <TableHead
                          className={cn(
                            'sticky left-0 top-0 z-30 w-28 min-w-28 max-w-28 whitespace-normal border-r border-[var(--bladevault-line)] bg-[var(--bladevault-surface-soft)] shadow-[1px_0_0_0_var(--bladevault-line)] sm:w-44 sm:min-w-44 sm:max-w-44 xl:w-52 xl:min-w-52 xl:max-w-52',
                            isModern
                              ? 'text-[10px] uppercase tracking-wider text-[var(--bladevault-title)] xl:text-xs'
                              : 'text-xs font-medium text-muted-foreground',
                          )}
                        >
                          Feature
                        </TableHead>
                        {comparedKnives.map((knife) => (
                          <TableHead
                            key={knife.id}
                            className={cn(
                              'sticky top-0 z-20 w-[200px] min-w-[200px] max-w-[200px] border-r border-[var(--bladevault-line)]/70 bg-background align-top transition-colors last:border-r-0 xl:w-72 xl:min-w-72 xl:max-w-72',
                              hoveredCell?.knifeId === knife.id &&
                                'bg-[color:var(--bladevault-surface-hover)]/55',
                            )}
                          >
                            <div
                              data-compare-object
                              className="space-y-2 rounded-lg bg-background/80 p-2"
                            >
                              <div
                                data-compare-image
                                data-photo-stage
                                className="group/image relative aspect-video w-full cursor-pointer overflow-hidden rounded-md border border-[var(--bladevault-line)]/50 bg-[color:var(--bladevault-surface-soft)]/40"
                              >
                                {knife.images.length > 0 ? (
                                  <Image
                                    src={getImageUrl(knife.images[0])}
                                    alt={knife.name}
                                    fill
                                    sizes={`${isModern ? '(min-width: 1921px) 440px, ' : ''}(min-width: 1280px) 288px, (max-width: 640px) 100vw, 200px`}
                                    className="object-contain"
                                    referrerPolicy="no-referrer"
                                  />
                                ) : (
                                  <div className="flex h-full w-full items-center justify-center bg-muted/30">
                                    <ImageIcon className="h-8 w-8 text-muted-foreground/50" />
                                  </div>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleRemove(knife.id)}
                                  className="absolute right-1.5 top-1.5 z-10 rounded-md border bg-background p-1 text-muted-foreground transition-colors hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
                                  aria-label={`Remove ${knife.brand} ${knife.name} from compare`}
                                  title="Remove"
                                >
                                  <X className="h-4 w-4" />
                                </button>
                              </div>
                              <Link
                                href={`/collection/${knife.id}`}
                                className="block space-y-0.5 hover:underline"
                              >
                                <div className="text-sm font-medium leading-tight whitespace-normal xl:text-base">
                                  {knife.name}
                                </div>
                                <div className="text-[10px] uppercase tracking-wider text-[var(--bladevault-title)] whitespace-normal xl:text-xs">
                                  {knife.brand}
                                  {isModern && knife.specs.modelNumber
                                    ? ` · ${knife.specs.modelNumber}`
                                    : ''}
                                </div>
                                {!isModern && knife.specs.modelNumber && (
                                  <div className="text-xs text-muted-foreground">
                                    {knife.specs.modelNumber}
                                  </div>
                                )}
                              </Link>
                            </div>
                          </TableHead>
                        ))}
                        {isModern && (
                          <TableHead data-compare-add>
                            <button
                              type="button"
                              disabled={comparisonsBusy}
                              onClick={() =>
                                open({ kind: 'add', id: active.id })
                              }
                            >
                              <Plus className="size-3.5" />
                              Add knife
                            </button>
                          </TableHead>
                        )}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {visibleCompareRows.length === 0 && (
                        <TableRow>
                          <TableCell
                            colSpan={comparedKnives.length + (isModern ? 2 : 1)}
                            className="py-8 text-center text-muted-foreground"
                          >
                            No differences in the displayed specifications.
                          </TableCell>
                        </TableRow>
                      )}
                      {visibleCompareRows.map((row, idx) => (
                        <TableRow
                          key={row.key}
                          className={cn(
                            idx % 2 === 0 || !isModern
                              ? 'bg-background'
                              : 'bg-[color:var(--bladevault-surface-soft)]/35',
                            hoveredCell?.rowKey === row.key &&
                              'bg-[color:var(--bladevault-surface-hover)]/35',
                          )}
                        >
                          <TableCell
                            className={cn(
                              'sticky left-0 z-10 w-28 min-w-28 max-w-28 whitespace-normal border-r border-[var(--bladevault-line)] leading-tight font-medium shadow-[1px_0_0_0_var(--bladevault-line)] transition-colors sm:w-44 sm:min-w-44 sm:max-w-44 xl:w-52 xl:min-w-52 xl:max-w-52',
                              isModern
                                ? 'text-[11px] uppercase tracking-wider text-[var(--bladevault-title)] xl:text-xs'
                                : 'text-[13px] text-muted-foreground',
                              idx % 2 === 0 || !isModern
                                ? 'bg-background'
                                : 'bg-[var(--bladevault-surface-soft)]',
                              hoveredCell?.rowKey === row.key &&
                                'bg-[var(--bladevault-surface-hover)]',
                            )}
                          >
                            {!row.key.startsWith('custom:')
                              ? row.label.charAt(0) +
                                row.label.slice(1).toLowerCase()
                              : row.label}
                          </TableCell>
                          {comparedKnives.map((knife) => {
                            const value = getRowValue(
                              knife,
                              row.key,
                              dimensionUnit,
                              collectionCurrency,
                            )
                            return (
                              <TableCell
                                key={knife.id}
                                className={cn(
                                  'align-top border-r border-[var(--bladevault-line)]/45 py-2.5 text-sm leading-snug whitespace-normal wrap-break-word text-foreground transition-colors last:border-r-0',
                                  hoveredCell?.knifeId === knife.id &&
                                    'bg-[color:var(--bladevault-surface-hover)]/35',
                                  hoveredCell?.knifeId === knife.id &&
                                    hoveredCell?.rowKey === row.key &&
                                    'bg-[color:var(--bladevault-surface-hover)]/60',
                                )}
                                onMouseEnter={() =>
                                  setHoveredCell({
                                    knifeId: knife.id,
                                    rowKey: row.key,
                                  })
                                }
                                onMouseLeave={() => setHoveredCell(null)}
                              >
                                {value}
                              </TableCell>
                            )
                          })}
                          {isModern && <TableCell />}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </HorizontalScrollArea>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  )
}
