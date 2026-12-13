'use client'

import { ForgeCollectionGrid } from '@/components/forge-collection'
import { AtriumCollection } from '@/components/atrium/atrium-collection'
import { ShelfCollection } from '@/components/shelf/shelf-collection'
import { LedgerCollection } from '@/components/ledger/ledger-collection'
import { BenchCollection } from '@/components/bench/bench-collection'
import { useComparisons } from '@/components/providers/comparisons-provider'
import {
  useWishlist,
  useWishlistKnives,
} from '@/components/providers/wishlist-provider'

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { useSearchParams, useRouter, usePathname } from 'next/navigation'
import Link from 'next/link'
import { Popover } from '@base-ui/react/popover'
import {
  CheckSquare2,
  ChevronDown,
  Grid3X3,
  LayoutGrid,
  Heart,
  List,
  PencilLine,
  Pin,
  PinOff,
  SlidersHorizontal,
  Columns3,
  Trash2,
  X,
} from 'lucide-react'
import {
  CollectionRanges,
  SmartCollectionControls,
} from '@/components/smart-collection-controls'
import {
  matchesCollection,
  OWNERSHIP_PARAM,
  rangeDefinitions,
} from '@/lib/smart-collections'
import { PageHeader } from '@/components/page-header'
import { BulkEditDialog } from '@/components/bulk-edit-dialog'
import { KnifeCard, type CollectionCardDensity } from '@/components/knife-card'
import { AlloyCollectionCard } from '@/components/alloy-collection-card'
import { KnifeFamilyCard } from '@/components/knife-family-card'
import { CollectionKnifeInspector } from '@/components/collection-knife-inspector'
import {
  ModernCollectionTable,
  ModernCollectionGallery,
} from '@/components/modern-collection-table'
import { EmptyState } from '@/components/empty-state'
import {
  CollectionChipFilter,
  type ChipFilterField,
} from '@/components/collection-chip-filter'
import { FilterMultiSelect } from '@/components/filter-multi-select'
import { SearchField } from '@/components/search-field'
import { useKnives } from '@/components/providers/knives-provider'
import { useCare } from '@/components/providers/care-provider'
import {
  useMarket,
  useMarketFilter,
} from '@/components/providers/market-provider'
import {
  isMarketFilterValue,
  MARKET_FILTER_LABELS,
  MARKET_FILTER_VALUES,
  MARKET_PARAM,
  type MarketFilterValue,
} from '@/lib/market-status'
import {
  CARE_FILTER_VALUES,
  CARE_KIND_PARAM,
  CARE_STATUS_LABELS,
  careKindChip,
  isCareStatusLevel,
  type CareStatusLevel,
} from '@/lib/maintenance-due'
import { Knife, prioritizePinnedKnives } from '@/lib/data'
import { getKnifeFamilyKey, groupKnifeFamilies } from '@/lib/knife-families'
import {
  type CollectionDisplay,
  getModernThemeVariant,
  isModernThemeFamily,
} from '@/lib/settings-shared'
import {
  getCollectionColumns,
  sortKnivesByColumn,
} from '@/lib/collection-columns'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { cn } from '@/lib/utils'
import { Checkbox } from '@/components/ui/checkbox'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  type BulkEditFieldDefinition,
  type BulkEditFieldKey,
  builtInBulkEditFields,
} from '@/lib/bulk-edit'
import {
  builtInFilterDefinitions,
  type BuiltInFilterKey,
  getFilterOptionLabel,
  NOT_SET_FILTER_VALUE,
} from '@/lib/collection-filters'
import {
  buildChipFilterFields,
  formatCustomFilterValue,
  sortFilterOptions,
} from '@/lib/chip-filter-fields'

const ALLOY_VIEW_KEY = 'bladevault-alloy-collection-view'
const ALLOY_VIEW_EVENT = 'bladevault:alloy-collection-view'
let alloyViewFallback: 'list' | 'grid' = 'grid'
let alloyViewOverride: 'list' | 'grid' | null = null
function readAlloyView(): 'list' | 'grid' {
  if (alloyViewOverride) return alloyViewOverride
  try {
    const saved = window.localStorage.getItem(ALLOY_VIEW_KEY)
    return saved === 'list' || saved === 'grid' ? saved : alloyViewFallback
  } catch {
    return alloyViewFallback
  }
}
function subscribeAlloyView(onChange: () => void) {
  window.addEventListener('storage', onChange)
  window.addEventListener(ALLOY_VIEW_EVENT, onChange)
  return () => {
    window.removeEventListener('storage', onChange)
    window.removeEventListener(ALLOY_VIEW_EVENT, onChange)
  }
}
const defaultAlloyView = () => 'grid' as const

const PAGE_SIZE = 24
type CollectionView = 'knives' | 'families' | 'pinned' | 'wishlist'
type CollectionSort = CollectionDisplay['sort']
type CustomFilterKey = `custom:${string}`
type FilterKey = BuiltInFilterKey | CustomFilterKey

function isCustomFilterKey(key: string): key is CustomFilterKey {
  return key.startsWith('custom:')
}

function customFilterKeyToFieldId(key: string): string {
  return key.slice('custom:'.length)
}

function CollectionContent() {
  const {
    collectionKnives: listedKnives,
    ownedKnives,
    pinnedItemsFirst,
    bulkUpdateKnives,
    bulkPinKnives,
    showFeedback,
    customFieldDefinitions,
    themeStyle,
    deleteKnife,
    collectionDisplay,
    updateCollectionDisplay,
    dimensionUnit,
    isLoading,
  } = useKnives()
  const { reminders: careReminders, statusById: careStatusById } = useCare()
  const careStatusFilter = careReminders.enabled ? careStatusById : undefined
  const marketFilter = useMarketFilter()
  const { isLoading: marketLoading } = useMarket()
  const isAlloy = themeStyle === 'alloy'
  // Modern and its variants replace the search field and filter grid with
  // one chip bar: free-text search plus field filters picked as you type.
  const usesChipFilter = isModernThemeFamily(themeStyle)
  const isWorkspaceCollection = isModernThemeFamily(themeStyle) || isAlloy
  // Forge, Titanium and Field share the Forge cards and summary.
  const isForge = Boolean(getModernThemeVariant(themeStyle))
  const alloyView = useSyncExternalStore(
    subscribeAlloyView,
    readAlloyView,
    defaultAlloyView,
  )
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const searchInputRef = useRef<HTMLInputElement>(null)
  const loadMoreRef = useRef<HTMLDivElement>(null)
  const inspectorTriggerRef = useRef<HTMLElement | null>(null)
  const query = searchParams.get('q') ?? ''
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const [isFiltersOpen, setIsFiltersOpen] = useState(false)
  const [isSelectionMode, setIsSelectionMode] = useState(false)
  const {
    choose: chooseComparisons,
    loading: comparisonsLoading,
    busy: comparisonsBusy,
  } = useComparisons()
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [isBulkEditOpen, setIsBulkEditOpen] = useState(false)
  const [isBulkPinning, setIsBulkPinning] = useState(false)
  const wishlist = useWishlist()
  const [isBulkWishlisting, setIsBulkWishlisting] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const density = collectionDisplay.density
  const isClassicTable = !isWorkspaceCollection && density === 'table'
  const cardDensity: CollectionCardDensity =
    density === 'table' ? 'gallery' : density
  const modernView = isAlloy ? alloyView : collectionDisplay.view
  const sortOrder = collectionDisplay.sort
  const saveDisplay = (patch: Partial<CollectionDisplay>) => {
    void updateCollectionDisplay(patch).catch((error) => {
      showFeedback(
        error instanceof Error
          ? error.message
          : 'Could not save display settings.',
        'error',
      )
    })
  }
  const setDensity = (next: CollectionDisplay['density']) => {
    // Table checkboxes select outside Select mode; drop them when leaving the table.
    if (next !== 'table' && !isSelectionMode) setSelectedIds(new Set())
    saveDisplay({ density: next })
  }
  const setModernView = (view: 'list' | 'grid') => {
    if (!isAlloy) {
      saveDisplay({ view })
      return
    }
    alloyViewFallback = view
    try {
      window.localStorage.setItem(ALLOY_VIEW_KEY, view)
      alloyViewOverride = null
    } catch {
      alloyViewOverride = view
      showFeedback(
        'Display preference applies for this session. Browser storage is unavailable.',
        'error',
      )
    }
    window.dispatchEvent(new Event(ALLOY_VIEW_EVENT))
  }
  // Modern/Alloy match Classic: one card-size button (gallery ↔ compact)
  // plus a separate List button.
  const isWorkspaceGrid = modernView === 'grid'
  const workspaceSizeLabel =
    isWorkspaceGrid && cardDensity === 'gallery'
      ? 'Switch to compact view'
      : 'Switch to gallery view'
  const workspaceViewButtons = (
    <>
      <Button
        type="button"
        size="icon-xs"
        variant={isWorkspaceGrid ? 'secondary' : 'ghost'}
        data-active={isWorkspaceGrid || undefined}
        aria-label={workspaceSizeLabel}
        title={workspaceSizeLabel}
        onClick={() => {
          if (!isWorkspaceGrid) setModernView('grid')
          else
            saveDisplay({
              density: cardDensity === 'gallery' ? 'compact' : 'gallery',
            })
        }}
      >
        {cardDensity === 'compact' ? (
          <Grid3X3 className="size-3.5" />
        ) : (
          <LayoutGrid className="size-3.5" />
        )}
      </Button>
      <Button
        type="button"
        size="icon-xs"
        variant={isWorkspaceGrid ? 'ghost' : 'secondary'}
        aria-label="List view"
        aria-pressed={!isWorkspaceGrid}
        onClick={() => setModernView('list')}
      >
        <List className="size-3.5" />
      </Button>
    </>
  )
  // Picking a dropdown sort replaces any table header sort.
  const setSortOrder = (sort: CollectionSort) =>
    saveDisplay({ sort, columnSort: null })
  const cycleColumnSort = (key: string) => {
    const current = collectionDisplay.columnSort
    saveDisplay({
      columnSort:
        current?.key !== key
          ? { key, direction: 'asc' }
          : current.direction === 'asc'
            ? { key, direction: 'desc' }
            : null,
    })
    setVisibleCount(PAGE_SIZE)
  }
  const [inspectorDismissed, setInspectorDismissed] = useState(false)
  const [activeKnifeId, setActiveKnifeId] = useState<string | null>(null)
  const debouncedQuery = useDebouncedValue(query, 200)
  const requestedView = searchParams.get('view')
  const {
    available: hasWishlist,
    knives: wishlistKnives,
    loading: wishlistLoading,
  } = useWishlistKnives()
  // Selecting works on single knives, so it leaves Model families but keeps
  // the Pinned and Wishlist tabs for bulk actions on just those knives.
  const collectionView: CollectionView =
    requestedView === 'families'
      ? isSelectionMode
        ? 'knives'
        : 'families'
      : requestedView === 'pinned' ||
          (requestedView === 'wishlist' && hasWishlist)
        ? requestedView
        : 'knives'
  const isFamilyView = collectionView === 'families'
  const isPinnedView = collectionView === 'pinned'
  const isWishlistView = collectionView === 'wishlist'
  // The Wishlist tab lists what the Wishlist page lists, whether or not
  // Settings shows planned purchases in the rest of the collection.
  const knives = isWishlistView ? wishlistKnives : listedKnives
  const hasAnyKnives = listedKnives.length > 0 || wishlistKnives.length > 0
  const hasPlannedKnives = knives.some((knife) => knife.wishlistOnly)
  const pinnedCount = listedKnives.filter((knife) => knife.pinned).length

  const replaceParams = useCallback(
    (
      update: (params: URLSearchParams) => void,
      mode: 'router' | 'history' = 'router',
    ) => {
      const params = new URLSearchParams(searchParams.toString())
      params.delete('sort')
      update(params)
      const nextQuery = params.toString()
      const nextUrl = nextQuery ? `${pathname}?${nextQuery}` : pathname

      if (mode === 'history') {
        window.history.replaceState(null, '', nextUrl)
        return
      }

      router.replace(nextUrl, { scroll: false })
    },
    [pathname, router, searchParams],
  )

  const setQuery = useCallback(
    (value: string) => {
      replaceParams((params) => {
        if (value) {
          params.set('q', value)
        } else {
          params.delete('q')
        }
      })
      setVisibleCount(PAGE_SIZE)
    },
    [replaceParams],
  )

  const setCollectionView = (view: CollectionView) => {
    replaceParams((params) => {
      if (view === 'knives') params.delete('view')
      else params.set('view', view)
    })
    setVisibleCount(PAGE_SIZE)
  }

  const filterDefinitions = useMemo(
    () => [
      ...builtInFilterDefinitions,
      ...customFieldDefinitions.map((field) => ({
        key: `custom:${field.id}` as CustomFilterKey,
        label: field.name,
        type: field.type,
        getValue: (knife: Knife) => knife.customFields[field.id],
      })),
    ],
    [customFieldDefinitions],
  )

  const collectionColumns = useMemo(
    () =>
      getCollectionColumns(
        customFieldDefinitions,
        dimensionUnit,
        careStatusFilter,
        marketFilter,
      ),
    [customFieldDefinitions, dimensionUnit, careStatusFilter, marketFilter],
  )
  const visibleColumns = collectionDisplay.columns.flatMap((key) => {
    const column = collectionColumns.find((item) => item.key === key)
    return column ? [column] : []
  })
  const isTableView =
    (isWorkspaceCollection ? modernView === 'list' : isClassicTable) &&
    !isFamilyView
  // Header sorts apply only while the table shows that column.
  const columnSort =
    isTableView &&
    collectionDisplay.columnSort &&
    (collectionDisplay.columnSort.key === 'knife' ||
      visibleColumns.some(
        (column) =>
          column.key === collectionDisplay.columnSort?.key &&
          column.sortable !== false,
      ))
      ? collectionDisplay.columnSort
      : null
  const columnSortLabel = columnSort
    ? `${
        columnSort.key === 'knife'
          ? 'Knife'
          : (visibleColumns.find((column) => column.key === columnSort.key)
              ?.label ?? 'Column')
      } ${columnSort.direction === 'asc' ? '↑' : '↓'}`
    : null
  const reorderColumns = (sourceId: string, targetId: string) => {
    const columns = [...collectionDisplay.columns]
    const source = columns.findIndex((key) => key === sourceId)
    const target = columns.findIndex((key) => key === targetId)
    if (source < 0 || target < 0 || source === target) return
    const [column] = columns.splice(source, 1)
    columns.splice(target, 0, column)
    saveDisplay({ columns })
  }

  const bulkEditFields = useMemo<BulkEditFieldDefinition[]>(
    () => [
      ...builtInBulkEditFields.map((field) => ({ ...field })),
      ...customFieldDefinitions.map((field) => ({
        key: `customFields.${field.id}` as BulkEditFieldKey,
        label: field.name,
        type: field.type,
      })),
    ],
    [customFieldDefinitions],
  )

  // `useSearchParams` returns a new object reference every render, so we use
  // the query string as a stable key to avoid recomputing filters on every
  // render when the URL has not actually changed.
  const searchParamsKey = searchParams.toString()

  const selectedFilters = useMemo(
    () =>
      Object.fromEntries(
        filterDefinitions.map((definition) => [
          definition.key,
          searchParams.getAll(definition.key).filter(Boolean),
        ]),
      ) as Record<FilterKey, string[]>,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [searchParamsKey, filterDefinitions],
  )

  const optionsByFilter = useMemo(() => {
    const populatedByKey = new Map<FilterKey, Set<string>>()
    const hasMissingByKey = new Map<FilterKey, boolean>()

    for (const definition of filterDefinitions) {
      populatedByKey.set(definition.key, new Set())
      hasMissingByKey.set(definition.key, false)
    }

    for (const knife of knives) {
      for (const definition of filterDefinitions) {
        const value = definition.getValue(knife)
        if (!value || value.trim().length === 0) {
          hasMissingByKey.set(definition.key, true)
          continue
        }
        populatedByKey.get(definition.key)?.add(value)
      }
    }

    const result = {} as Record<FilterKey, string[]>
    for (const definition of filterDefinitions) {
      const field = isCustomFilterKey(definition.key)
        ? customFieldDefinitions.find(
            (item) => item.id === customFilterKeyToFieldId(definition.key),
          )
        : undefined
      const type = field?.type ?? 'text'
      const populated = sortFilterOptions(
        Array.from(populatedByKey.get(definition.key) ?? []),
        type,
      )

      result[definition.key] = hasMissingByKey.get(definition.key)
        ? [NOT_SET_FILTER_VALUE, ...populated]
        : populated
    }

    return result
  }, [knives, filterDefinitions, customFieldDefinitions])

  const chipFilterFields = useMemo<ChipFilterField[]>(
    () =>
      usesChipFilter
        ? buildChipFilterFields(
            knives,
            customFieldDefinitions,
            careStatusFilter,
            marketFilter,
          )
        : [],
    [
      usesChipFilter,
      knives,
      customFieldDefinitions,
      careStatusFilter,
      marketFilter,
    ],
  )

  const filteredKnives = useMemo(() => {
    const params = new URLSearchParams(searchParamsKey)
    params.delete('view')
    params.set('q', debouncedQuery)
    const matches = knives.filter(
      (knife) =>
        matchesCollection(knife, params, careStatusFilter, marketFilter) &&
        (!isPinnedView || knife.pinned),
    )
    if (columnSort) {
      return prioritizePinnedKnives(
        sortKnivesByColumn(matches, columnSort, collectionColumns),
        pinnedItemsFirst && !isPinnedView,
      )
    }
    const sorted = [...matches].sort((left, right) => {
      if (sortOrder === 'model') return left.name.localeCompare(right.name)
      if (sortOrder === 'brand')
        return (
          left.brand.localeCompare(right.brand) ||
          left.name.localeCompare(right.name)
        )
      return Date.parse(right.addedAt) - Date.parse(left.addedAt)
    })
    return prioritizePinnedKnives(sorted, pinnedItemsFirst && !isPinnedView)
  }, [
    knives,
    debouncedQuery,
    searchParamsKey,
    pinnedItemsFirst,
    isPinnedView,
    sortOrder,
    columnSort,
    collectionColumns,
    careStatusFilter,
    marketFilter,
  ])
  const selectedMarketValues = marketFilter
    ? searchParams.getAll(MARKET_PARAM).filter(isMarketFilterValue)
    : []
  const selectedCareValues = careStatusFilter
    ? searchParams.getAll('care').filter(isCareStatusLevel)
    : []
  const selectedCareKind = careStatusFilter
    ? careKindChip(searchParams.get(CARE_KIND_PARAM))
    : null
  // Classic hides the toolbar count when it only repeats the collection total.
  const showToolbarCount =
    isWorkspaceCollection ||
    isSelectionMode ||
    filteredKnives.length !== knives.length
  // Classic places this next to Filters; Modern and Alloy keep it at the end.
  const renderSelectionToggle = () => (
    <Button
      variant="outline"
      size="default"
      onClick={() => {
        if (isSelectionMode) {
          exitSelectionMode()
        } else {
          setActiveKnifeId(null)
          setIsSelectionMode(true)
        }
      }}
    >
      {isSelectionMode ? (
        <X className="size-3.5" />
      ) : (
        <CheckSquare2 className="size-3.5" />
      )}
      {isSelectionMode ? 'Cancel selection' : 'Select'}
    </Button>
  )

  const setFilterValues = (key: FilterKey, values: string[]) => {
    replaceParams((params) => {
      params.delete(key)
      values.forEach((value) => {
        params.append(key, value)
      })
    })
    setVisibleCount(PAGE_SIZE)
  }

  const familiesByKey = useMemo(
    () =>
      new Map(
        groupKnifeFamilies(listedKnives).map((family) => [
          family.key,
          family.knives,
        ]),
      ),
    [listedKnives],
  )
  const filteredFamilies = useMemo(
    () => groupKnifeFamilies(filteredKnives),
    [filteredKnives],
  )
  const activeKnife = useMemo(
    () =>
      knives.find((knife) => knife.id === activeKnifeId) ??
      (isWorkspaceCollection && !inspectorDismissed && !isSelectionMode
        ? (filteredKnives[0] ?? null)
        : null),
    [
      activeKnifeId,
      knives,
      isWorkspaceCollection,
      inspectorDismissed,
      isSelectionMode,
      filteredKnives,
    ],
  )
  const activeKnifeSiblings = activeKnife
    ? (familiesByKey.get(getKnifeFamilyKey(activeKnife)) ?? [activeKnife])
    : []
  const resultCount = isFamilyView
    ? filteredFamilies.length
    : filteredKnives.length

  const inspectKnife = (knife: Knife) => {
    if (isAlloy) {
      const focused = document.activeElement
      if (
        focused instanceof HTMLElement &&
        !focused.closest('[data-collection-inspector]')
      ) {
        inspectorTriggerRef.current =
          focused === document.body
            ? document.querySelector<HTMLElement>(
                `[data-knife-card="${CSS.escape(knife.id)}"] [data-alloy-card-open]`,
              )
            : focused
      }
    }
    setInspectorDismissed(false)
    setActiveKnifeId(knife.id)
  }
  const requestedKnifeType = searchParams.get('knifeType')
  const modernScope = isPinnedView
    ? 'pinned'
    : isWishlistView
      ? 'wishlist'
      : isFamilyView
        ? 'families'
        : requestedKnifeType === 'fixed' || requestedKnifeType === 'folding'
          ? requestedKnifeType
          : 'all'
  const setModernScope = (scope: string) => {
    replaceParams((params) => {
      params.delete('view')
      params.delete('knifeType')
      params.delete('lockingMechanism')
      if (scope === 'pinned' || scope === 'families' || scope === 'wishlist')
        params.set('view', scope)
      if (scope === 'fixed' || scope === 'folding')
        params.set('knifeType', scope)
    })
    setVisibleCount(PAGE_SIZE)
  }
  const toggleFilterValue = (key: FilterKey, value: string) => {
    const currentValues = selectedFilters[key]
    const nextValues = currentValues.includes(value)
      ? currentValues.filter((currentValue) => currentValue !== value)
      : [...currentValues, value]

    setFilterValues(key, nextValues)
  }

  const clearAllFilters = useCallback(() => {
    replaceParams((params) => {
      params.delete('q')
      params.delete('smart')
      params.delete('missingSpecs')
      params.delete('knifeType')
      params.delete('care')
      params.delete(CARE_KIND_PARAM)
      params.delete(MARKET_PARAM)
      rangeDefinitions.forEach((field) => {
        params.delete(`${field.key}Min`)
        params.delete(`${field.key}Max`)
      })
      filterDefinitions.forEach((definition) => params.delete(definition.key))
    })
    setVisibleCount(PAGE_SIZE)
  }, [replaceParams, filterDefinitions])

  const activeFilters = filterDefinitions.flatMap((definition) =>
    selectedFilters[definition.key].map((value) => ({
      key: definition.key,
      label: definition.label,
      value:
        value === NOT_SET_FILTER_VALUE
          ? getFilterOptionLabel(value)
          : isCustomFilterKey(definition.key)
            ? formatCustomFilterValue(
                value,
                customFieldDefinitions.find(
                  (item) =>
                    item.id === customFilterKeyToFieldId(definition.key),
                )?.type ?? 'text',
              )
            : value,
      rawValue: value,
    })),
  )

  const extraFilters = [
    ...(requestedKnifeType === 'fixed' || requestedKnifeType === 'folding'
      ? [
          {
            key: 'knifeType',
            label:
              requestedKnifeType === 'fixed'
                ? 'Fixed blades'
                : 'Folding knives',
          },
        ]
      : []),
    ...rangeDefinitions.flatMap((field) =>
      (['Min', 'Max'] as const).flatMap((bound) => {
        const key = `${field.key}${bound}`
        const value = searchParams.get(key)
        return value === null
          ? []
          : [
              {
                key,
                label: `${field.label} ${bound === 'Min' ? '≥' : '<'} ${value} ${field.unit}`,
              },
            ]
      }),
    ),
    ...(searchParams.get('missingSpecs') === '1'
      ? [{ key: 'missingSpecs', label: 'Missing specifications' }]
      : []),
    // The chip bar shows care as a regular field chip; other styles need a badge.
    ...(!usesChipFilter && selectedCareValues.length > 0
      ? [
          {
            key: 'care',
            label: `Care: ${selectedCareValues
              .map((value) => CARE_STATUS_LABELS[value])
              .join(', ')}`,
          },
        ]
      : []),
    ...(selectedCareKind ? [selectedCareKind] : []),
    // The chip bar shows market conditions as a field chip, like care.
    ...(!usesChipFilter && selectedMarketValues.length > 0
      ? [
          {
            key: MARKET_PARAM,
            label: `Market: ${selectedMarketValues
              .map((value) => MARKET_FILTER_LABELS[value])
              .join(', ')}`,
          },
        ]
      : []),
  ]
  const updateExtraFilter = (key: string, value: string) => {
    replaceParams((params) => {
      if (value) params.set(key, value)
      else params.delete(key)
    }, 'history')
    setVisibleCount(PAGE_SIZE)
  }
  const hasActiveFilters =
    activeFilters.length > 0 ||
    extraFilters.length > 0 ||
    selectedCareValues.length > 0 ||
    selectedMarketValues.length > 0 ||
    query.trim().length > 0
  const setMarketValues = (values: string[]) => {
    replaceParams((params) => {
      params.delete(MARKET_PARAM)
      for (const value of values) params.append(MARKET_PARAM, value)
    })
    setVisibleCount(PAGE_SIZE)
  }
  const setCareValues = (values: string[]) => {
    replaceParams((params) => {
      params.delete('care')
      for (const value of values) params.append('care', value)
    })
    setVisibleCount(PAGE_SIZE)
  }

  // Phones scroll the scope row sideways; keep the chosen scope in view.
  const scopesRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const row = scopesRef.current
    const active = row?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (!row || !active || row.scrollWidth <= row.clientWidth) return
    const left =
      active.getBoundingClientRect().left -
      row.getBoundingClientRect().left +
      row.scrollLeft
    if (left < row.scrollLeft) row.scrollLeft = left - 8
    else if (left + active.offsetWidth > row.scrollLeft + row.clientWidth)
      row.scrollLeft = left + active.offsetWidth - row.clientWidth + 8
  }, [modernScope, hasAnyKnives])

  useEffect(() => {
    const loadMoreElement = loadMoreRef.current
    if (!loadMoreElement || visibleCount >= resultCount) return

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return

        setVisibleCount((count) => Math.min(count + PAGE_SIZE, resultCount))
      },
      { rootMargin: '400px 0px' },
    )

    observer.observe(loadMoreElement)
    return () => observer.disconnect()
  }, [resultCount, visibleCount, isFamilyView])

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
        searchInputRef.current?.focus()
        return
      }

      if (
        event.key === 'Escape' &&
        document.activeElement === searchInputRef.current &&
        query
      ) {
        event.preventDefault()
        setQuery('')
        return
      }

      if (event.key === 'Escape' && !isTyping && hasActiveFilters) {
        if (
          target?.closest('[role="dialog"], [role="menu"], [role="listbox"]')
        ) {
          return
        }
        event.preventDefault()
        clearAllFilters()
      }
    }

    window.addEventListener('keydown', handleSearchShortcut)
    return () => window.removeEventListener('keydown', handleSearchShortcut)
  }, [query, setQuery, hasActiveFilters, clearAllFilters])

  const selectedKnives = useMemo(
    () => knives.filter((knife) => selectedIds.has(knife.id)),
    [knives, selectedIds],
  )
  const allFilteredSelected =
    filteredKnives.length > 0 &&
    filteredKnives.every((knife) => selectedIds.has(knife.id))

  const toggleKnifeSelection = useCallback((id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }, [])

  const toggleAllFiltered = () => {
    setSelectedIds((current) => {
      const next = new Set(current)
      if (allFilteredSelected) {
        filteredKnives.forEach((knife) => next.delete(knife.id))
      } else {
        filteredKnives.forEach((knife) => next.add(knife.id))
      }
      return next
    })
  }

  const exitSelectionMode = () => {
    setIsBulkEditOpen(false)
    setIsSelectionMode(false)
    setSelectedIds(new Set())
  }

  const handleBulkEdit = async (field: BulkEditFieldKey, value: string) => {
    const fieldLabel = bulkEditFields.find((item) => item.key === field)?.label
    const selectedCount = selectedIds.size
    await bulkUpdateKnives(Array.from(selectedIds), field, value)
    showFeedback(
      `${fieldLabel ?? 'Field'} updated for ${selectedCount} ${selectedCount === 1 ? 'knife' : 'knives'}`,
    )
    exitSelectionMode()
  }

  const selectedKnivesPinned = useMemo(
    () =>
      selectedKnives.length > 0 &&
      selectedKnives.every((knife) => knife.pinned),
    [selectedKnives],
  )

  const handleBulkPin = async () => {
    if (selectedIds.size === 0) return
    const selectedCount = selectedIds.size
    const pinned = !selectedKnivesPinned
    setIsBulkPinning(true)
    try {
      await bulkPinKnives(Array.from(selectedIds), pinned)
      showFeedback(
        `${pinned ? 'Pinned' : 'Unpinned'} ${selectedCount} ${selectedCount === 1 ? 'knife' : 'knives'}`,
      )
    } catch (error) {
      showFeedback(
        error instanceof Error ? error.message : 'Could not update pins.',
        'error',
      )
    } finally {
      setIsBulkPinning(false)
    }
  }

  const selectedOffWishlist = useMemo(
    () => [...selectedIds].filter((id) => !wishlist.has(id)),
    [selectedIds, wishlist],
  )

  // Adds only the selected knives that are not on the wishlist yet.
  const handleBulkWishlist = async () => {
    const ids = selectedOffWishlist
    if (ids.length === 0) return
    setIsBulkWishlisting(true)
    try {
      await wishlist.mutate(
        { action: 'add', knifeIds: ids, lane: 'saving' },
        ids.length === 1
          ? 'Added 1 knife to the wishlist as a planned purchase'
          : `Added ${ids.length} knives to the wishlist as planned purchases`,
      )
      // They are planned purchases now (sold knives stay sold), so they leave
      // the list unless it shows Wishlist items; don't keep them selected.
      if (!collectionDisplay.showWishlistItems) {
        const sold = new Set(
          knives.filter((knife) => knife.sold).map((knife) => knife.id),
        )
        setSelectedIds((current) => {
          const next = new Set(current)
          for (const id of ids) if (!sold.has(id)) next.delete(id)
          return next
        })
      }
    } catch (error) {
      showFeedback(
        error instanceof Error
          ? error.message
          : 'Could not update the wishlist.',
        'error',
      )
    } finally {
      setIsBulkWishlisting(false)
    }
  }

  const handleBulkDelete = async () => {
    const ids = [...selectedIds]
    if (
      !ids.length ||
      !window.confirm(
        `Delete ${ids.length} selected knives? This action cannot be undone.`,
      )
    )
      return
    setIsDeleting(true)
    let deleted = 0
    try {
      for (const id of ids) {
        await deleteKnife(id)
        deleted += 1
        setSelectedIds((current) => {
          const next = new Set(current)
          next.delete(id)
          return next
        })
      }
      showFeedback(`Deleted ${deleted} ${deleted === 1 ? 'knife' : 'knives'}`)
      exitSelectionMode()
    } catch (error) {
      showFeedback(
        `Deleted ${deleted} of ${ids.length}. ${error instanceof Error ? error.message : 'Could not delete selected knives.'}`,
        'error',
      )
    } finally {
      setIsDeleting(false)
    }
  }

  const renderColumnsMenu = (
    summaryClassName = 'flex cursor-pointer list-none items-center gap-1 rounded-md px-2 py-1.5 text-xs focus-visible:outline-2 focus-visible:outline-ring',
  ) => (
    <Popover.Root>
      <Popover.Trigger className={summaryClassName} aria-label="Choose columns">
        <Columns3 className="size-3.5" /> Columns
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner align="end" sideOffset={8} className="z-40">
          <Popover.Popup
            aria-label="Collection columns"
            onKeyDown={(event) => {
              if (event.key === 'Escape') event.stopPropagation()
            }}
            className="max-h-[min(65dvh,var(--available-height))] w-56 max-w-[calc(100vw-2rem)] overflow-y-auto space-y-3 rounded-lg border border-border bg-popover p-3 text-popover-foreground shadow-lg outline-none"
          >
            {[
              {
                label: 'Custom fields',
                columns: collectionColumns.filter((column) =>
                  column.key.startsWith('custom:'),
                ),
              },
              {
                label: 'Show columns',
                columns: collectionColumns.filter(
                  (column) => !column.key.startsWith('custom:'),
                ),
              },
            ]
              .filter((group) => group.columns.length > 0)
              .map((group) => (
                <div
                  key={group.label}
                  role="group"
                  aria-label={group.label}
                  className="space-y-3"
                >
                  <span className="block text-xs text-muted-foreground">
                    {group.label}
                  </span>
                  {group.columns.map((column) => (
                    <label
                      key={column.key}
                      className="flex cursor-pointer items-center gap-2 text-sm"
                    >
                      <Checkbox
                        checked={collectionDisplay.columns.includes(column.key)}
                        onCheckedChange={(checked) => {
                          saveDisplay({
                            columns: checked
                              ? [...collectionDisplay.columns, column.key]
                              : collectionDisplay.columns.filter(
                                  (item) => item !== column.key,
                                ),
                          })
                        }}
                      />
                      {column.label}
                    </label>
                  ))}
                </div>
              ))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )

  return (
    <div
      className={cn(
        'w-full flex-1 p-4 sm:p-6 lg:p-8',
        activeKnife && !isAlloy && 'xl:pr-[28rem]',
        (isSelectionMode ||
          ((isWorkspaceCollection || isClassicTable) &&
            selectedIds.size > 0)) &&
          'pb-28 lg:pb-28',
      )}
      data-collection-content
      data-modern-collection={isWorkspaceCollection || undefined}
      data-alloy-collection={isAlloy || undefined}
      data-alloy-has-inspector={
        (isAlloy && Boolean(activeKnife) && !isSelectionMode) || undefined
      }
    >
      {(isAlloy || isForge) && <h1 className="sr-only">Collection</h1>}
      {!isWorkspaceCollection && (
        <PageHeader
          title="Your collection."
          description={`${ownedKnives.length} ${ownedKnives.length === 1 ? 'knife' : 'knives'}, each with a story. All in one place.`}
          actions={
            <SmartCollectionControls
              params={new URLSearchParams(searchParamsKey)}
              navigate={(query) => {
                router.replace(query ? `${pathname}?${query}` : pathname, {
                  scroll: false,
                })
                setVisibleCount(PAGE_SIZE)
              }}
            />
          }
        />
      )}

      {isWorkspaceCollection && hasAnyKnives && (
        <div data-modern-collection-toolbar>
          <nav
            ref={scopesRef}
            aria-label="Collection type"
            data-modern-collection-scopes
          >
            {(
              [
                'all',
                'folding',
                'fixed',
                'families',
                'pinned',
                ...(hasWishlist ? (['wishlist'] as const) : []),
              ] as const
            ).map((scope) => (
              <button
                key={scope}
                type="button"
                aria-pressed={modernScope === scope}
                onClick={() => setModernScope(scope)}
                disabled={isSelectionMode}
                title={
                  scope === 'fixed' || scope === 'folding'
                    ? 'Based on the recorded locking mechanism'
                    : undefined
                }
              >
                {scope === 'all'
                  ? isAlloy
                    ? 'All knives'
                    : 'All'
                  : scope === 'fixed' && isAlloy
                    ? 'Fixed blade'
                    : scope === 'families'
                      ? 'Model families'
                      : scope.charAt(0).toUpperCase() + scope.slice(1)}
                {isAlloy && (
                  <span data-alloy-scope-count>
                    {scope === 'all'
                      ? listedKnives.length
                      : scope === 'pinned'
                        ? pinnedCount
                        : scope === 'wishlist'
                          ? wishlistKnives.length
                          : scope === 'families'
                            ? familiesByKey.size
                            : listedKnives.filter((knife) =>
                                matchesCollection(
                                  knife,
                                  new URLSearchParams({ knifeType: scope }),
                                ),
                              ).length}
                  </span>
                )}
              </button>
            ))}
          </nav>
          <div data-modern-collection-tools>
            {isAlloy && (
              <div data-alloy-collection-search>
                <SearchField
                  value={query}
                  onChange={setQuery}
                  placeholder="Find a knife by model name…"
                  inputRef={searchInputRef}
                  shortcutHint="/"
                />
              </div>
            )}
            <SmartCollectionControls
              params={new URLSearchParams(searchParamsKey)}
              navigate={(query) => {
                router.replace(query ? `${pathname}?${query}` : pathname, {
                  scroll: false,
                })
                setVisibleCount(PAGE_SIZE)
              }}
            />
            {/* Modern variants filter through the chip bar. Alloy keeps its
                field filter grid behind this button; every other tool lives
                in this row. */}
            {!usesChipFilter && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-expanded={isFiltersOpen}
                aria-controls="collection-filters"
                onClick={() => setIsFiltersOpen((current) => !current)}
              >
                <SlidersHorizontal className="size-3" aria-hidden="true" />
                Filters
                {activeFilters.length + extraFilters.length > 0 && (
                  <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold tabular-nums">
                    {activeFilters.length + extraFilters.length}
                  </span>
                )}
              </Button>
            )}
            {renderColumnsMenu()}
            <select
              aria-label="Sort collection"
              value={columnSort ? 'column' : sortOrder}
              onChange={(event) => {
                setSortOrder(event.target.value as CollectionSort)
                setVisibleCount(PAGE_SIZE)
              }}
            >
              {columnSortLabel && (
                <option value="column" hidden>
                  {columnSortLabel}
                </option>
              )}
              <option value="newest">Newest added</option>
              <option value="model">Name</option>
              <option value="brand">Maker</option>
            </select>
            <div
              data-collection-view-toggle
              role="group"
              aria-label="Collection view"
            >
              {workspaceViewButtons}
            </div>
            {renderSelectionToggle()}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                replaceParams((params) => {
                  for (const key of [...params.keys()]) params.delete(key)
                })
                setVisibleCount(PAGE_SIZE)
              }}
            >
              <SlidersHorizontal className="size-3" />
              Clear
            </Button>
          </div>
        </div>
      )}
      <div data-collection-main className="contents">
        {isWorkspaceCollection && !hasAnyKnives && (
          <SmartCollectionControls
            params={new URLSearchParams(searchParamsKey)}
            navigate={(query) => {
              router.replace(query ? `${pathname}?${query}` : pathname, {
                scroll: false,
              })
              setVisibleCount(PAGE_SIZE)
            }}
          />
        )}
        {!isWorkspaceCollection && hasAnyKnives && (
          <nav
            aria-label="Collection grouping"
            data-collection-scopes
            className="mb-5 flex gap-6 border-b border-border"
          >
            {(
              [
                ['knives', 'All knives', listedKnives.length],
                ['families', 'Model families', familiesByKey.size],
                ['pinned', 'Pinned', pinnedCount],
                ...(hasWishlist
                  ? ([['wishlist', 'Wishlist', wishlistKnives.length]] as const)
                  : []),
              ] as const
            ).map(([view, label, count]) => (
              <button
                key={view}
                type="button"
                onClick={() => setCollectionView(view)}
                disabled={isSelectionMode}
                aria-current={collectionView === view ? 'page' : undefined}
                className={cn(
                  'relative flex items-center gap-2 pb-3 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
                  collectionView === view &&
                    'font-semibold text-foreground after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-[var(--bladevault-gold)]',
                )}
              >
                {label}
                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-foreground">
                  {count}
                </span>
              </button>
            ))}
          </nav>
        )}

        {usesChipFilter && hasAnyKnives && (
          <CollectionChipFilter
            fields={chipFilterFields}
            params={new URLSearchParams(searchParamsKey)}
            apply={(update) => {
              // Start from the live URL so quick consecutive picks and typed
              // text never overwrite each other with a stale snapshot.
              const next = new URLSearchParams(window.location.search)
              next.delete('sort')
              update(next)
              const nextQuery = next.toString()
              window.history.replaceState(
                null,
                '',
                nextQuery ? `${pathname}?${nextQuery}` : pathname,
              )
              setVisibleCount(PAGE_SIZE)
            }}
            extraChips={extraFilters}
            lengthUnit={dimensionUnit}
            onClearAll={clearAllFilters}
            summary={
              filteredKnives.length !== knives.length
                ? `${filteredKnives.length} of ${knives.length}`
                : undefined
            }
            inputRef={searchInputRef}
          />
        )}

        {hasAnyKnives && (
          <div
            data-collection-filter-panel
            className={cn(
              'mb-5 rounded-xl border border-[var(--bladevault-line)]/80 bg-[color:var(--bladevault-surface-soft)]/25 p-3',
              isWorkspaceCollection && !isFiltersOpen && 'hidden',
            )}
          >
            <div
              data-collection-toolbar
              className={cn(
                'flex flex-wrap items-center gap-2',
                isWorkspaceCollection && 'hidden',
              )}
            >
              {isWorkspaceCollection && (
                <select
                  aria-label="Collection grouping"
                  value={collectionView}
                  onChange={(event) =>
                    setCollectionView(event.target.value as CollectionView)
                  }
                >
                  <option value="knives">All knives</option>
                  <option value="families">Model families</option>
                  <option value="pinned">Pinned</option>
                  {hasWishlist && <option value="wishlist">Wishlist</option>}
                </select>
              )}
              {!isAlloy && !usesChipFilter && (
                <SearchField
                  value={query}
                  onChange={setQuery}
                  placeholder={
                    isWorkspaceCollection
                      ? 'Search collection…'
                      : 'Search model name…'
                  }
                  className={cn(
                    'mx-0 max-w-lg basis-full sm:basis-80 lg:basis-96',
                    isWorkspaceCollection && 'modern-collection-search',
                  )}
                  inputRef={searchInputRef}
                  shortcutHint="/"
                />
              )}
              <Button
                type="button"
                variant="outline"
                size="default"
                hidden={usesChipFilter}
                onClick={() => setIsFiltersOpen((current) => !current)}
                aria-expanded={isFiltersOpen}
                aria-controls="collection-filters"
              >
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                Filters
                {activeFilters.length + extraFilters.length > 0 && (
                  <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold tabular-nums">
                    {activeFilters.length + extraFilters.length}
                  </span>
                )}
                <ChevronDown
                  className={cn(
                    'size-3 transition-transform',
                    isFiltersOpen && 'rotate-180',
                  )}
                  aria-hidden="true"
                />
              </Button>
              {!isWorkspaceCollection && renderSelectionToggle()}
              {showToolbarCount && (
                <span className="text-xs tabular-nums text-muted-foreground sm:ml-auto">
                  {isSelectionMode
                    ? `${selectedIds.size} selected · ${filteredKnives.length} matches`
                    : `${filteredKnives.length} ${filteredKnives.length === 1 ? 'knife' : 'knives'}`}
                </span>
              )}
              <label className="sr-only" htmlFor="collection-sort">
                Sort collection
              </label>
              <select
                id="collection-sort"
                hidden={isWorkspaceCollection}
                value={columnSort ? 'column' : sortOrder}
                onChange={(event) => {
                  setSortOrder(event.target.value as CollectionSort)
                  setVisibleCount(PAGE_SIZE)
                }}
                className={cn(
                  'h-8 rounded-lg border border-border bg-background px-2 text-xs text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  !showToolbarCount && 'sm:ml-auto',
                )}
              >
                {columnSortLabel && (
                  <option value="column" hidden>
                    {columnSortLabel}
                  </option>
                )}
                <option value="newest">Newest added</option>
                <option value="model">Model A–Z</option>
                <option value="brand">Brand A–Z</option>
              </select>
              {!usesChipFilter && hasPlannedKnives && (
                <select
                  aria-label="Ownership"
                  hidden={isWorkspaceCollection}
                  value={searchParams.get(OWNERSHIP_PARAM) ?? ''}
                  onChange={(event) => {
                    const value = event.target.value
                    replaceParams((params) => {
                      if (value) params.set(OWNERSHIP_PARAM, value)
                      else params.delete(OWNERSHIP_PARAM)
                    })
                    setVisibleCount(PAGE_SIZE)
                  }}
                  className="h-8 rounded-lg border border-border bg-background px-2 text-xs text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">Owned and wishlist</option>
                  <option value="owned">Owned</option>
                  <option value="wishlist">Wishlist</option>
                </select>
              )}
              {isWorkspaceCollection ? (
                <div
                  hidden
                  data-collection-view-toggle
                  className="flex h-8 items-center rounded-lg border border-border bg-background p-0.5"
                  role="group"
                  aria-label="Collection view"
                >
                  {workspaceViewButtons}
                </div>
              ) : (
                <div
                  className="flex h-8 items-center rounded-lg border border-border bg-background p-0.5"
                  role="group"
                  aria-label="Card density"
                >
                  {/* One button cycles card size: large gallery ↔ small compact. */}
                  <Button
                    type="button"
                    variant={density === 'table' ? 'ghost' : 'secondary'}
                    size="icon-xs"
                    onClick={() =>
                      setDensity(density === 'gallery' ? 'compact' : 'gallery')
                    }
                    aria-label={
                      density === 'gallery'
                        ? 'Switch to compact view'
                        : 'Switch to gallery view'
                    }
                    title={
                      density === 'gallery'
                        ? 'Switch to compact view'
                        : 'Switch to gallery view'
                    }
                  >
                    {density === 'compact' ? (
                      <Grid3X3 className="size-3.5" />
                    ) : (
                      <LayoutGrid className="size-3.5" />
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant={density === 'table' ? 'secondary' : 'ghost'}
                    size="icon-xs"
                    onClick={() => setDensity('table')}
                    aria-pressed={density === 'table'}
                    aria-label="Table view"
                  >
                    <List className="size-3.5" />
                  </Button>
                </div>
              )}
              {isClassicTable &&
                renderColumnsMenu(
                  'flex h-8 cursor-pointer list-none items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                )}
            </div>

            <div
              id="collection-filters"
              className={cn(
                'gap-2 sm:grid-cols-2 lg:gap-2.5 xl:grid-cols-4',
                !isWorkspaceCollection && 'mt-3',
                isFiltersOpen && !usesChipFilter ? 'grid' : 'hidden',
              )}
            >
              {filterDefinitions.map((definition) => (
                <FilterMultiSelect
                  key={definition.key}
                  label={definition.label}
                  options={optionsByFilter[definition.key]}
                  selectedValues={selectedFilters[definition.key]}
                  onToggleValue={(value) =>
                    toggleFilterValue(definition.key, value)
                  }
                  onSelectAll={() =>
                    setFilterValues(
                      definition.key,
                      optionsByFilter[definition.key],
                    )
                  }
                  onClear={() => setFilterValues(definition.key, [])}
                  getOptionLabel={getFilterOptionLabel}
                />
              ))}
              {careStatusFilter && (
                <FilterMultiSelect
                  label="Care"
                  options={[...CARE_FILTER_VALUES]}
                  selectedValues={selectedCareValues}
                  onToggleValue={(value) =>
                    setCareValues(
                      selectedCareValues.includes(value as CareStatusLevel)
                        ? selectedCareValues.filter((item) => item !== value)
                        : [...selectedCareValues, value],
                    )
                  }
                  onSelectAll={() => setCareValues([...CARE_FILTER_VALUES])}
                  onClear={() => setCareValues([])}
                  getOptionLabel={(value) =>
                    isCareStatusLevel(value) ? CARE_STATUS_LABELS[value] : value
                  }
                />
              )}
              {marketFilter && (
                <FilterMultiSelect
                  label="Market"
                  options={[...MARKET_FILTER_VALUES]}
                  selectedValues={selectedMarketValues}
                  onToggleValue={(value) =>
                    setMarketValues(
                      selectedMarketValues.includes(value as MarketFilterValue)
                        ? selectedMarketValues.filter((item) => item !== value)
                        : [...selectedMarketValues, value],
                    )
                  }
                  onSelectAll={() => setMarketValues([...MARKET_FILTER_VALUES])}
                  onClear={() => setMarketValues([])}
                  getOptionLabel={(value) =>
                    isMarketFilterValue(value)
                      ? MARKET_FILTER_LABELS[value]
                      : value
                  }
                />
              )}
              <CollectionRanges
                params={new URLSearchParams(searchParamsKey)}
                update={updateExtraFilter}
              />
            </div>
          </div>
        )}

        <div
          className={cn(
            'mb-6 flex flex-col gap-4',
            isWorkspaceCollection && hasActiveFilters && 'mb-3',
            (!hasActiveFilters || usesChipFilter) && 'hidden',
          )}
        >
          <div className="flex flex-wrap items-center gap-2">
            {activeFilters.map((filter) => (
              <Badge
                key={`${filter.key}-${filter.rawValue}`}
                variant="secondary"
                className="gap-1 pr-1 text-xs"
              >
                <span className="text-muted-foreground">{filter.label}:</span>
                {filter.value}
                <button
                  onClick={() =>
                    setFilterValues(
                      filter.key,
                      selectedFilters[filter.key].filter(
                        (value) => value !== filter.rawValue,
                      ),
                    )
                  }
                  className="ml-1 rounded-sm p-0.5 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
                  aria-label={`Clear ${filter.label} filter value ${filter.value}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            ))}
            {extraFilters.map((filter) => (
              <Badge
                key={filter.key}
                variant="secondary"
                className="gap-1 pr-1 text-xs"
              >
                {filter.label}
                <button
                  aria-label={`Clear ${filter.label}`}
                  onClick={() => updateExtraFilter(filter.key, '')}
                  className="ml-1 rounded-sm p-0.5 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
                >
                  <X className="size-3" aria-hidden="true" />
                </button>
              </Badge>
            ))}
            {query.trim() && (
              <Badge variant="secondary" className="gap-1 pr-1 text-xs">
                <span className="text-muted-foreground">search:</span>
                {query.trim()}
                <button
                  onClick={() => setQuery('')}
                  className="ml-1 rounded-sm p-0.5 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
                  aria-label="Clear search"
                >
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            )}
            {hasActiveFilters && (
              <Button variant="ghost" size="xs" onClick={clearAllFilters}>
                Clear all
              </Button>
            )}
            {hasActiveFilters && (
              <span className="ml-auto text-xs text-muted-foreground hidden sm:inline">
                Press{' '}
                <kbd className="rounded border bg-muted px-1 py-0.5 font-mono text-[10px]">
                  Esc
                </kbd>{' '}
                to clear
              </span>
            )}
          </div>
        </div>

        {filteredKnives.length === 0 &&
        (isLoading ||
          (isWishlistView && wishlistLoading) ||
          (marketLoading &&
            selectedMarketValues.length > 0)) ? null : filteredKnives.length ===
          0 ? (
          <EmptyState
            title={
              hasActiveFilters
                ? 'No matches found'
                : isPinnedView
                  ? 'No pinned knives yet'
                  : isWishlistView
                    ? 'Your wishlist is empty'
                    : 'Your library is empty'
            }
            description={
              hasActiveFilters
                ? 'Try clearing the search or filters to see more results.'
                : isPinnedView
                  ? 'Pin knives in your collection to keep them here.'
                  : isWishlistView
                    ? 'Knives you add to the wishlist show here.'
                    : 'Add a knife to start building your collection.'
            }
            action={
              hasActiveFilters ? (
                <Button variant="outline" size="sm" onClick={clearAllFilters}>
                  Clear all
                </Button>
              ) : isWishlistView ? (
                <Button
                  variant="outline"
                  size="sm"
                  render={<Link href="/wishlist">Open the wishlist</Link>}
                  nativeButton={false}
                />
              ) : isPinnedView ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCollectionView('knives')}
                >
                  View all knives
                </Button>
              ) : (
                <Button
                  size="sm"
                  render={<Link href="/add">Add your first knife</Link>}
                  nativeButton={false}
                />
              )
            }
          />
        ) : (
          <div className="space-y-6">
            {isTableView ? (
              <ModernCollectionTable
                knives={filteredKnives.slice(0, visibleCount)}
                columnWidths={collectionDisplay.columnWidths}
                onResizeColumn={(key, width) => {
                  const columnWidths = { ...collectionDisplay.columnWidths }
                  if (width === undefined) delete columnWidths[key]
                  else columnWidths[key] = width
                  saveDisplay({ columnWidths })
                }}
                onReorderColumn={reorderColumns}
                columns={visibleColumns}
                selectedIds={selectedIds}
                onSelect={toggleKnifeSelection}
                onSelectAll={toggleAllFiltered}
                allSelected={allFilteredSelected}
                someSelected={filteredKnives.some((knife) =>
                  selectedIds.has(knife.id),
                )}
                selectionDisabled={isDeleting}
                activeKnifeId={activeKnife?.id}
                onOpen={inspectKnife}
                onOpenDetail={(knife) => router.push(`/collection/${knife.id}`)}
                sort={columnSort}
                onSort={cycleColumnSort}
              />
            ) : isAlloy && !isFamilyView ? (
              <div
                data-alloy-collection-grid
                data-collection-grid
                data-density={cardDensity}
              >
                {filteredKnives.slice(0, visibleCount).map((knife, index) => (
                  <AlloyCollectionCard
                    key={knife.id}
                    knife={knife}
                    eager={index === 0}
                    active={knife.id === activeKnife?.id}
                    selectionMode={isSelectionMode}
                    selected={selectedIds.has(knife.id)}
                    onSelect={toggleKnifeSelection}
                    onOpen={inspectKnife}
                    onOpenDetail={(knife) =>
                      router.push(`/collection/${knife.id}`)
                    }
                  />
                ))}
              </div>
            ) : isForge && !isFamilyView && !isSelectionMode ? (
              <ForgeCollectionGrid
                density={cardDensity}
                dimensionUnit={dimensionUnit}
                knives={filteredKnives.slice(0, visibleCount)}
                activeKnifeId={activeKnife?.id}
                onOpen={inspectKnife}
                onOpenDetail={(knife) => router.push(`/collection/${knife.id}`)}
              />
            ) : isWorkspaceCollection && !isFamilyView && !isSelectionMode ? (
              <ModernCollectionGallery
                density={cardDensity}
                dimensionUnit={dimensionUnit}
                knives={filteredKnives.slice(0, visibleCount)}
                activeKnifeId={activeKnife?.id}
                onOpen={inspectKnife}
                onOpenDetail={(knife) => router.push(`/collection/${knife.id}`)}
              />
            ) : (
              <div
                className={cn(
                  'grid [overflow-anchor:none]',
                  cardDensity === 'gallery'
                    ? 'grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-3 sm:gap-4'
                    : 'grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5',
                  cardDensity === 'gallery' &&
                    'xl:grid-cols-[repeat(auto-fit,minmax(19rem,min(100%,22rem)))]',
                  cardDensity === 'compact' &&
                    'xl:grid-cols-[repeat(auto-fit,minmax(15rem,min(100%,18rem)))]',
                )}
                data-collection-grid
                data-density={cardDensity}
              >
                {isFamilyView
                  ? filteredFamilies
                      .slice(0, visibleCount)
                      .map((family, index) => {
                        const allVariants =
                          familiesByKey.get(family.key) ?? family.knives
                        return (
                          <KnifeFamilyCard
                            key={family.key}
                            family={family}
                            allVariants={allVariants}
                            eager={index === 0}
                            activeKnifeId={activeKnifeId ?? undefined}
                            density={cardDensity}
                            onOpen={inspectKnife}
                          />
                        )
                      })
                  : filteredKnives
                      .slice(0, visibleCount)
                      .map((knife, index) => (
                        <KnifeCard
                          key={knife.id}
                          knife={knife}
                          eager={index === 0}
                          selectionMode={isSelectionMode}
                          selected={selectedIds.has(knife.id)}
                          active={knife.id === activeKnifeId}
                          density={cardDensity}
                          imageSizes={
                            cardDensity === 'compact'
                              ? '(min-width: 1280px) 18rem, (max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw'
                              : '(min-width: 1280px) 22rem, (max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw'
                          }
                          onSelect={toggleKnifeSelection}
                          onOpen={inspectKnife}
                          onOpenDetail={(knife) =>
                            router.push(`/collection/${knife.id}`)
                          }
                        />
                      ))}
              </div>
            )}
            {visibleCount < resultCount && (
              <div
                ref={loadMoreRef}
                className="h-px"
                data-infinite-scroll-sentinel
                aria-hidden="true"
              />
            )}
          </div>
        )}
      </div>
      {activeKnife && !isSelectionMode && (
        <CollectionKnifeInspector
          key={activeKnife.id}
          knife={activeKnife}
          siblings={activeKnifeSiblings}
          autoSelected={activeKnifeId === null}
          returnFocusRef={isAlloy ? inspectorTriggerRef : undefined}
          onSelect={inspectKnife}
          onClose={() => {
            setActiveKnifeId(null)
            setInspectorDismissed(true)
            if (!isAlloy || !window.matchMedia('(max-width: 950px)').matches) {
              searchInputRef.current?.focus({ preventScroll: true })
            }
          }}
        />
      )}

      {(isSelectionMode ||
        ((isWorkspaceCollection || isClassicTable) &&
          selectedIds.size > 0)) && (
        <div
          data-alloy-bulk-actions={isAlloy || undefined}
          data-collection-bulk-actions
          className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-4"
        >
          <div
            className={cn(
              'pointer-events-auto flex w-full max-w-2xl flex-col gap-3 rounded-xl border border-[var(--bladevault-line)] bg-background/95 p-3 shadow-xl backdrop-blur',
              !isWorkspaceCollection && 'sm:flex-row sm:items-center',
            )}
          >
            <div className="min-w-0 flex-1" aria-live="polite">
              <div className="text-sm font-medium text-foreground">
                {selectedIds.size === 0
                  ? 'Select knives to edit'
                  : `${selectedIds.size} ${selectedIds.size === 1 ? 'knife' : 'knives'} selected`}
              </div>
              <div className="text-xs text-muted-foreground">
                Edit, compare, wishlist, pin, or delete the selected knives.
              </div>
            </div>
            <fieldset
              disabled={isDeleting}
              className="flex min-w-0 flex-wrap items-center gap-2"
            >
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={toggleAllFiltered}
                disabled={filteredKnives.length === 0}
              >
                {allFilteredSelected
                  ? 'Deselect matches'
                  : `Select all ${filteredKnives.length}`}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={
                  !selectedIds.size || comparisonsLoading || comparisonsBusy
                }
                onClick={() =>
                  void chooseComparisons([...selectedIds], true).catch(
                    (error) =>
                      showFeedback(
                        error instanceof Error
                          ? error.message
                          : 'Could not add to comparisons.',
                        'error',
                      ),
                  )
                }
              >
                Compare selected
              </Button>
              {wishlist.available && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={
                    selectedOffWishlist.length === 0 ||
                    isBulkWishlisting ||
                    wishlist.loading ||
                    Boolean(wishlist.error)
                  }
                  onClick={() => void handleBulkWishlist()}
                >
                  <Heart
                    className={cn(
                      'mr-1.5 size-3.5',
                      selectedIds.size > 0 &&
                        selectedOffWishlist.length === 0 &&
                        'fill-current',
                    )}
                  />
                  {selectedIds.size > 0 && selectedOffWishlist.length === 0
                    ? 'On wishlist'
                    : 'Add to wishlist'}
                </Button>
              )}
              {isWorkspaceCollection && (
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={!selectedIds.size || isDeleting}
                  onClick={handleBulkDelete}
                >
                  <Trash2 className="size-3.5" />
                  {isDeleting ? 'Deleting…' : 'Delete selected'}
                </Button>
              )}
              {selectedIds.size > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelectedIds(new Set())}
                >
                  Clear
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                onClick={() => setIsBulkEditOpen(true)}
                disabled={selectedIds.size === 0}
              >
                <PencilLine className="mr-1.5 size-3.5" />
                Bulk edit
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleBulkPin}
                disabled={selectedIds.size === 0 || isBulkPinning}
              >
                {selectedKnivesPinned ? (
                  <PinOff className="mr-1.5 size-3.5" />
                ) : (
                  <Pin className="mr-1.5 size-3.5" />
                )}
                {selectedKnivesPinned ? 'Unpin' : 'Pin'}
              </Button>
              {isWorkspaceCollection && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Cancel selection"
                  onClick={exitSelectionMode}
                >
                  <X className="size-4" />
                </Button>
              )}
            </fieldset>
          </div>
        </div>
      )}

      <BulkEditDialog
        open={isBulkEditOpen}
        selectedKnives={selectedKnives}
        allKnives={knives}
        fields={bulkEditFields}
        onOpenChange={setIsBulkEditOpen}
        onApply={handleBulkEdit}
      />
    </div>
  )
}

export default function CollectionPage() {
  return (
    <Suspense
      fallback={
        <div className="flex-1 p-6 lg:p-8 w-full">
          <PageHeader title="Your collection." />
          <div className="h-96 rounded-xl border border-dashed bg-muted/50" />
        </div>
      }
    >
      <ThemedCollection />
    </Suspense>
  )
}

/** Styles with their own shell bring their own collection layout. */
function ThemedCollection() {
  const { themeStyle } = useKnives()
  if (themeStyle === 'atrium') return <AtriumCollection />
  if (themeStyle === 'shelf') return <ShelfCollection />
  if (themeStyle === 'ledger') return <LedgerCollection />
  if (themeStyle === 'bench') return <BenchCollection />
  return <CollectionContent />
}
