'use client'

import { useComparisons } from '@/components/providers/comparisons-provider'
import { KnifeWishlistAction } from '@/components/wishlist/wishlist-toggle-button'

import { useEffect, useId, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import {
  Pencil,
  Trash2,
  Loader2,
  AlertCircle,
  ExternalLink,
  Pin,
  History,
  IdCard,
  Ruler,
  Layers,
  FileText,
  ListPlus,
  ChevronDown,
  TrendingDown,
  Wrench,
  ShoppingBag,
  type LucideIcon,
} from 'lucide-react'
import { KnifePricePanel } from '@/components/price-drops/knife-price-panel'
import { KnifeHistoryPanel } from '@/components/knife-history-panel'
import { hasServerRuntime } from '@/lib/runtime-capabilities'
import { CompareIcon } from '@/components/icons/compare-icon'
import { CarriedDetail, CarryActions } from '@/components/carry/carry-actions'
import { useKnives } from '@/components/providers/knives-provider'
import { Knife, KnifeUpdates } from '@/lib/data'
import {
  formatDimension,
  formatWeight,
  splitDimension,
  splitWeight,
} from '@/lib/measurements'
import { knifeToFormData, KnifeScrapeEditor } from '@/components/knife-form'
import { CustomField } from '@/lib/settings-shared'
import { readJsonResponse } from '@/lib/api-response'
import { getSafeExternalUrl } from '@/lib/external-url'
import { PageHeader } from '@/components/page-header'
import { ImageCountBadge } from '@/components/image-count-badge'
import { Gallery } from '@/components/gallery'
import { KnifeVariantSwitcher } from '@/components/knife-variant-switcher'
import { useCare } from '@/components/providers/care-provider'
import { MaintenanceSection } from '@/components/maintenance/maintenance-section'
import { KnifeUserNotes } from '@/components/knife-user-notes'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { formatCollectionPrice } from '@/lib/lumen-collection'
import { formatMoney } from '@/lib/price-monitor/money'
import {
  daysSincePurchase,
  isCheaperThanPaid,
  PURCHASE_WATCH_DAYS,
  purchaseMinorIn,
  purchasePriceText,
  purchaseSaving,
  purchaseSavingText,
  watchedPurchase,
} from '@/lib/purchase'
import { useMarket } from '@/components/providers/market-provider'
import { storeLabel } from '@/components/price-drops/price-format'
import '@/components/price-drops/price-drops.css'
import { ColumnResizeHandle } from '@/components/column-resize-handle'
import { useKnifeDetailPanelWidth } from '@/components/use-knife-detail-panel-width'
import { SoldBadge, WishlistBadge } from '@/components/sold-badge'
import {
  activeKnifeActionStyle,
  activeKnifeOutlineClassName,
} from '@/lib/knife-action-styles'

function formatPurchaseDate(value: string): string {
  const date = new Date(value)
  return Number.isFinite(date.getTime())
    ? date.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : 'N/A'
}

/** A store sells a recent purchase for less than was paid. */
function PurchaseBanner({ knife, now }: { knife: Knife; now: Date }) {
  const market = useMarket().byId.get(knife.id)
  const { collectionCurrency } = useKnives()
  const paidMinor = purchaseMinorIn(
    watchedPurchase(knife, now.getTime(), collectionCurrency),
    market?.currency ?? null,
  )
  if (
    !market?.currency ||
    !market.bestStore ||
    market.bestPriceMinor === null ||
    paidMinor === null ||
    !isCheaperThanPaid(market.bestPriceMinor, paidMinor)
  )
    return null
  const days = daysSincePurchase(knife.addedAt, now)
  const storeUrl = getSafeExternalUrl(market.bestStore.url)
  return (
    <section
      aria-label="Cheaper than you paid"
      data-purchase-banner
      className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-3.5 py-2.5 text-xs xl:text-sm"
    >
      <div className="min-w-0 flex-[1_1_12rem]">
        <p className="font-semibold text-foreground">
          {storeLabel(market.bestStore.name)} sells it for{' '}
          {formatMoney(market.bestPriceMinor, market.currency)} now
        </p>
        <p className="text-foreground tabular-nums">
          {formatMoney(paidMinor - market.bestPriceMinor, market.currency)} less
          than you paid{' '}
          {days === 0 ? 'today' : `${days} ${days === 1 ? 'day' : 'days'} ago`}.
        </p>
      </div>
      {storeUrl && (
        <Button
          variant="outline"
          size="sm"
          nativeButton={false}
          render={
            <a href={storeUrl} target="_blank" rel="noopener noreferrer" />
          }
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Store page
          <span className="sr-only"> (opens in a new tab)</span>
        </Button>
      )}
    </section>
  )
}

function DetailSection({
  title,
  icon: Icon,
  children,
}: {
  title: string
  icon: LucideIcon
  children: React.ReactNode
}) {
  return (
    <section
      aria-label={title}
      data-detail-section
      className="mx-5 border-t border-border/60 py-5 first:border-t-0"
    >
      <h3 className="mb-4 flex items-center gap-2 text-xs xl:text-lg font-semibold text-foreground">
        <Icon
          aria-hidden="true"
          className="size-3.5 shrink-0 text-[var(--bladevault-title)] dark:text-[var(--bladevault-gold)]"
          strokeWidth={1.6}
        />
        {title}
      </h3>
      {children}
    </section>
  )
}

function DetailRow({
  label,
  value,
  needsUnit = false,
  note,
  tone,
}: {
  label: string
  value: string
  /** A quieter line under the value. */
  note?: string
  tone?: 'saved'
  /** The value has no readable unit, so it cannot be converted. */
  needsUnit?: boolean
}) {
  const isMissing = !value.trim() || value === 'N/A'

  return (
    <div className="min-w-0">
      <dt className="mb-1 text-[10px] xl:text-xs leading-relaxed text-muted-foreground">
        {label}
      </dt>
      <dd className="relative text-[13px] xl:text-sm leading-relaxed font-medium text-foreground tabular-nums [overflow-wrap:anywhere]">
        {isMissing ? (
          <>
            <span
              aria-hidden="true"
              className="font-normal text-muted-foreground/70"
            >
              —
            </span>
            <span className="sr-only">Not recorded</span>
          </>
        ) : needsUnit ? (
          <>
            {value}{' '}
            <Link
              href="/insights/completeness#measurement-review"
              title="No unit recorded, so this value can't be converted. Fix it in Measurement review."
              className="whitespace-nowrap text-[10px] font-normal text-muted-foreground underline decoration-dotted underline-offset-2 hover:text-foreground xl:text-xs"
            >
              no unit
            </Link>
          </>
        ) : tone ? (
          <span data-purchase-saving={tone}>{value}</span>
        ) : (
          value
        )}
        {note && (
          <span className="block text-[11px] font-normal text-muted-foreground xl:text-xs">
            {note}
          </span>
        )}
      </dd>
    </div>
  )
}

const NOTES_CLAMP_LENGTH = 700

function KnifeNotes({ paragraphs }: { paragraphs: string[] }) {
  if (paragraphs.length === 0) {
    return (
      <p className="text-xs xl:text-sm text-muted-foreground">
        No description provided.
      </p>
    )
  }

  return (
    <div className="space-y-3">
      {paragraphs.map((paragraph, index) => (
        <p
          key={index}
          className="whitespace-pre-line text-xs xl:text-sm leading-relaxed text-muted-foreground [overflow-wrap:anywhere]"
        >
          {paragraph}
        </p>
      ))}
    </div>
  )
}

// Notes sit under the gallery: the scraped description (clamped until expanded),
// then the collector's own dated notes.
function NotesCard({
  knifeId,
  paragraphs,
  fromWebsite,
  galleryImages,
  onKnifeUpdated,
  onShowPhoto,
}: {
  knifeId: string
  paragraphs: string[]
  fromWebsite: boolean
  galleryImages: string[]
  onKnifeUpdated: (knife: Knife) => void
  onShowPhoto: (src: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const notesId = useId()
  const isLong = paragraphs.join('').length > NOTES_CLAMP_LENGTH

  return (
    <Card size="sm" className="gap-0 border border-border/65 py-0 ring-0">
      <CardContent className="px-0">
        <DetailSection title="Notes" icon={FileText}>
          <h4 className="mb-2 text-[10px] font-medium uppercase tracking-wider text-muted-foreground xl:text-xs">
            {fromWebsite ? 'From website' : 'Description'}
          </h4>
          <div
            id={notesId}
            data-notes-body
            data-clamped={isLong && !expanded ? '' : undefined}
            className="data-clamped:max-h-56 data-clamped:overflow-hidden data-clamped:[mask-image:linear-gradient(to_bottom,#000_65%,transparent)]"
          >
            <KnifeNotes paragraphs={paragraphs} />
          </div>
          {isLong && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-2 -ml-2 text-[var(--bladevault-title)]"
              aria-expanded={expanded}
              aria-controls={notesId}
              onClick={() => setExpanded((current) => !current)}
            >
              {expanded ? 'Show less' : 'Show more'}
              <ChevronDown
                aria-hidden="true"
                className={cn('transition-transform', expanded && 'rotate-180')}
              />
            </Button>
          )}
          <div className="mt-5 border-t border-border/60 pt-4">
            <KnifeUserNotes
              knifeId={knifeId}
              galleryImages={galleryImages}
              onKnifeUpdated={onKnifeUpdated}
              onShowPhoto={onShowPhoto}
            />
          </div>
        </DetailSection>
      </CardContent>
    </Card>
  )
}

export default function KnifeDetail({
  knife: initialKnife,
  initialEditing = false,
  initialTab = 'details',
  initialPanelWidth,
}: {
  knife: Knife
  initialEditing?: boolean
  initialTab?: 'details' | 'maintenance' | 'market' | 'history'
  /** Saved info-panel width from the server; undefined loads it client-side. */
  initialPanelWidth?: number | null
}) {
  const router = useRouter()
  const {
    knives,
    updateKnife,
    deleteKnife,
    refreshVault,
    scheduleVaultBackup,
    dimensionUnit,
    collectionCurrency,
    syncKnife,
  } = useKnives()
  const { reminders, statusById } = useCare()
  const careLevel = statusById.get(initialKnife.id)?.level
  const careAlert =
    reminders.enabled && (careLevel === 'overdue' || careLevel === 'due-soon')
      ? careLevel
      : null
  const [detailKnife, setDetailKnife] = useState(initialKnife)
  const [galleryFocus, setGalleryFocus] = useState<{
    src: string
    key: number
  }>()
  const collectionKnife = knives.find((k) => k.id === initialKnife.id)
  const knife = collectionKnife
    ? {
        ...detailKnife,
        ...collectionKnife,
        description: detailKnife.description,
        images: detailKnife.images,
        sourceUrl: detailKnife.sourceUrl,
      }
    : detailKnife
  const safeSourceUrl = getSafeExternalUrl(knife.sourceUrl)
  const descriptionParagraphs = (knife.description ?? '')
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
  const pinned = knife.pinned
  const {
    choose,
    membershipCount,
    loading: comparisonsLoading,
    error: comparisonsError,
  } = useComparisons()
  const comparisonCount = membershipCount(knife.id)
  const inCompare = comparisonCount > 0
  const knifeBreadcrumbs = [
    { label: 'Collection', href: '/collection' },
    ...(knife.brand
      ? [
          {
            label: knife.brand,
            href: `/collection?brand=${encodeURIComponent(knife.brand)}`,
          },
        ]
      : []),
    { label: knife.name },
  ]

  const [now] = useState(() => new Date())
  const [isEditing, setIsEditing] = useState(initialEditing)
  const [isSaving, setIsSaving] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [isTogglingPin, setIsTogglingPin] = useState(false)
  const [isTogglingCompare, setIsTogglingCompare] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [customFields, setCustomFields] = useState<CustomField[]>([])
  const layoutRef = useRef<HTMLDivElement>(null)
  const infoPanelId = useId()
  const panelWidth = useKnifeDetailPanelWidth(
    layoutRef,
    initialPanelWidth ?? null,
  )
  const { adoptSavedWidth } = panelWidth
  const needsSavedPanelWidth = initialPanelWidth === undefined

  useEffect(() => {
    let cancelled = false

    async function loadSettings() {
      try {
        const response = await fetch('/api/settings', { cache: 'no-store' })
        const data = await readJsonResponse<{
          error?: string
          settings?: {
            customFields?: CustomField[]
            knifeDetailPanelWidth?: number | null
          }
        }>(response)
        if (cancelled || !response.ok) return
        if (data.settings?.customFields) {
          setCustomFields(data.settings.customFields)
        }
        if (needsSavedPanelWidth) {
          adoptSavedWidth(data.settings?.knifeDetailPanelWidth)
        }
      } catch {
        // ignore
      }
    }

    loadSettings()
    return () => {
      cancelled = true
    }
  }, [adoptSavedWidth, needsSavedPanelWidth])

  const finishEditing = () => {
    setIsEditing(false)
    if (initialEditing) {
      router.replace(`/collection/${knife.id}`, { scroll: false })
    }
  }

  const handleCancel = () => {
    setError(null)
    finishEditing()
  }

  const handleTogglePin = async () => {
    setIsTogglingPin(true)
    setError(null)
    try {
      const updatedKnife = await updateKnife(knife.id, { pinned: !pinned })
      setDetailKnife(updatedKnife)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update pin')
    } finally {
      setIsTogglingPin(false)
    }
  }

  const handleToggleCompare = async () => {
    setIsTogglingCompare(true)
    setError(null)
    try {
      await choose([knife.id])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update compare')
    } finally {
      setIsTogglingCompare(false)
    }
  }

  const handleSave = async (
    form: ReturnType<typeof knifeToFormData>,
    selectedImages: Set<string>,
  ) => {
    setError(null)
    setIsSaving(true)

    try {
      const updates: KnifeUpdates = {
        brand: form.brand,
        name: form.name,
        bladeStyle: form.bladeStyle,
        handleMaterial: form.handleMaterial,
        description: form.description,
        sourceUrl: form.sourceUrl,
        sold: form.wishlistOnly ? false : form.sold,
        wishlistOnly: form.wishlistOnly,
        images: form.images.filter((src) => selectedImages.has(src)),
        specs: {
          weight: form.weight,
          overallLength: form.overallLength,
          bladeLength: form.bladeLength,
          bladeThickness: form.bladeThickness,
          bladeCoating: form.bladeCoating,
          bladeMaterial: form.bladeMaterial,
          lockingMechanism: form.lockingMechanism,
          designer: form.designer,
          modelNumber: form.modelNumber,
          handleLength: form.handleLength,
          hardness: form.hardness,
          price: form.price,
          // A planned purchase hides the field: keep what is saved.
          ...(form.wishlistOnly ? {} : { pricePaid: form.pricePaid }),
          country: form.country,
        },
        customFields: form.customFields,
      }
      const updatedKnife = await updateKnife(knife.id, updates)
      setDetailKnife(updatedKnife)
      finishEditing()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save changes')
      throw err
    } finally {
      setIsSaving(false)
    }
  }

  const handleDelete = async () => {
    const confirmed = window.confirm(
      'Are you sure you want to delete this knife? This action cannot be undone.',
    )
    if (!confirmed) return

    setIsDeleting(true)
    setError(null)

    try {
      await deleteKnife(knife.id)
      router.push('/collection')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete knife')
      setIsDeleting(false)
    }
  }

  if (isEditing) {
    return (
      <div
        data-page-gutter
        className="flex flex-col min-h-0 flex-1 p-6 lg:p-8 w-full"
      >
        <KnifeScrapeEditor
          mode="edit"
          initialData={knifeToFormData(knife, customFields)}
          customFieldDefinitions={customFields}
          title="Edit Knife"
          breadcrumbs={knifeBreadcrumbs}
          onSave={handleSave}
          onCancel={handleCancel}
          isSaving={isSaving}
          saveError={error}
          screenshotKnife={knife}
          priceWatchKnifeId={knife.id}
          onScreenshotCaptured={(updatedKnife) => {
            setDetailKnife(updatedKnife)
            scheduleVaultBackup()
            void refreshVault()
          }}
          actions={
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={handleToggleCompare}
                aria-pressed={inCompare}
                disabled={
                  isSaving ||
                  isTogglingCompare ||
                  comparisonsLoading ||
                  Boolean(comparisonsError)
                }
                className={cn(
                  'text-[var(--bladevault-olive)] hover:text-[var(--bladevault-olive)] dark:text-[var(--bladevault-gold)] dark:hover:text-[var(--bladevault-gold)]',
                  inCompare && activeKnifeOutlineClassName,
                )}
                style={inCompare ? activeKnifeActionStyle : undefined}
              >
                {isTogglingCompare ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CompareIcon className="h-3.5 w-3.5" />
                )}
                {inCompare
                  ? `In ${comparisonCount} ${comparisonCount === 1 ? 'list' : 'lists'}`
                  : 'Compare'}
              </Button>
              <KnifeWishlistAction knife={knife} disabled={isSaving} />
              <Button
                variant="outline"
                size="sm"
                onClick={handleTogglePin}
                aria-pressed={pinned}
                disabled={isSaving || isTogglingPin}
                className={cn(
                  'text-[var(--bladevault-olive)] hover:text-[var(--bladevault-olive)] dark:text-[var(--bladevault-gold)] dark:hover:text-[var(--bladevault-gold)]',
                  pinned && activeKnifeOutlineClassName,
                )}
                style={pinned ? activeKnifeActionStyle : undefined}
              >
                {isTogglingPin ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Pin />
                )}
                {pinned ? 'Pinned' : 'Pin'}
              </Button>
            </>
          }
        />
      </div>
    )
  }

  const pricePaid = knife.wishlistOnly
    ? ''
    : (knife.specs.pricePaid?.trim() ?? '')
  const saving = pricePaid ? purchaseSaving(knife, collectionCurrency) : null
  const watchDaysLeft = watchedPurchase(knife, now.getTime())
    ? Math.max(1, PURCHASE_WATCH_DAYS - daysSincePurchase(knife.addedAt, now))
    : 0
  const regularPrice = knife.specs.price
    ? formatCollectionPrice(knife.specs.price, collectionCurrency)
    : 'N/A'

  const identityRows = [
    { label: 'Model Number', value: knife.specs.modelNumber || 'N/A' },
    { label: 'Designer', value: knife.specs.designer || 'N/A' },
    { label: 'Origin', value: knife.specs.country || 'N/A' },
    // With a price paid, both prices are in the Purchase section.
    ...(pricePaid ? [] : [{ label: 'Price', value: regularPrice }]),
  ]

  const constructionRows = [
    { label: 'Blade Material', value: knife.specs.bladeMaterial || 'N/A' },
    { label: 'Blade Style', value: knife.bladeStyle || 'N/A' },
    {
      label: 'Blade Coating / Finish',
      value: knife.specs.bladeCoating || 'N/A',
    },
    { label: 'Handle Material', value: knife.handleMaterial || 'N/A' },
    {
      label: 'Locking Mechanism',
      value: knife.specs.lockingMechanism || 'N/A',
    },
    { label: 'Hardness', value: knife.specs.hardness || 'N/A' },
  ]

  const lengthRow = (label: string, raw: string | undefined) => ({
    label,
    value: formatDimension(raw, dimensionUnit) || 'N/A',
    needsUnit: Boolean(raw?.trim()) && !splitDimension(raw).inches,
  })
  const dimensionRows = [
    lengthRow('Overall Length', knife.specs.overallLength),
    lengthRow('Blade Length', knife.specs.bladeLength),
    lengthRow('Blade Thickness', knife.specs.bladeThickness),
    lengthRow('Handle Length', knife.specs.handleLength),
    {
      label: 'Weight',
      value: formatWeight(knife.specs.weight, dimensionUnit) || 'N/A',
      needsUnit:
        Boolean(knife.specs.weight?.trim()) &&
        !splitWeight(knife.specs.weight).grams,
    },
  ]

  const customFieldRows = customFields
    .map((field) => ({
      label: field.name,
      value: knife.customFields[field.id] || 'N/A',
    }))
    .filter(Boolean)

  return (
    <div data-page-gutter className="flex-1 p-6 lg:p-8 w-full">
      <PageHeader
        title={
          <span className="inline-flex flex-wrap items-center gap-2">
            {[knife.brand, knife.name].filter(Boolean).join(' ')}
            <ImageCountBadge count={knife.images.length} />
            {knife.sold && <SoldBadge />}
            {knife.wishlistOnly && <WishlistBadge />}
          </span>
        }
        breadcrumbs={knifeBreadcrumbs}
        actions={
          <>
            <CarryActions knife={knife} />
            <Button
              variant="outline"
              size="sm"
              onClick={handleToggleCompare}
              aria-pressed={inCompare}
              disabled={
                isTogglingCompare ||
                comparisonsLoading ||
                Boolean(comparisonsError)
              }
              className={cn(
                'text-[var(--bladevault-olive)] hover:text-[var(--bladevault-olive)] dark:text-[var(--bladevault-gold)] dark:hover:text-[var(--bladevault-gold)]',
                inCompare && activeKnifeOutlineClassName,
              )}
              style={inCompare ? activeKnifeActionStyle : undefined}
            >
              {isTogglingCompare ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CompareIcon className="h-3.5 w-3.5" />
              )}
              {inCompare
                ? `In ${comparisonCount} ${comparisonCount === 1 ? 'list' : 'lists'}`
                : 'Compare'}
            </Button>
            <KnifeWishlistAction knife={knife} />
            <Button
              variant="outline"
              size="sm"
              onClick={handleTogglePin}
              aria-pressed={pinned}
              disabled={isTogglingPin}
              className={cn(
                'text-[var(--bladevault-olive)] hover:text-[var(--bladevault-olive)] dark:text-[var(--bladevault-gold)] dark:hover:text-[var(--bladevault-gold)]',
                pinned && activeKnifeOutlineClassName,
              )}
              style={pinned ? activeKnifeActionStyle : undefined}
            >
              {isTogglingPin ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Pin />
              )}
              {pinned ? 'Pinned' : 'Pin'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsEditing(true)}
            >
              <Pencil className="h-3.5 w-3.5" />
              Edit
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleDelete}
              disabled={isDeleting}
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
            >
              {isDeleting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
              Delete
            </Button>
          </>
        }
      />

      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs xl:text-sm text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <PurchaseBanner knife={knife} now={now} />

      <KnifeVariantSwitcher key={knife.id} knife={knife} />

      <div
        ref={layoutRef}
        className={cn(
          'grid grid-cols-1 gap-6 lg:gap-x-0',
          'lg:grid-cols-[minmax(0,1fr)_24px_clamp(320px,var(--detail-panel-w,380px),calc(100%-444px))]',
          '2xl:grid-cols-[minmax(0,1fr)_24px_clamp(320px,var(--detail-panel-w,420px),calc(100%-444px))]',
          panelWidth.isResizing && 'cursor-col-resize select-none',
        )}
        style={
          panelWidth.width === null
            ? undefined
            : ({
                '--detail-panel-w': `${panelWidth.width}px`,
              } as CSSProperties)
        }
      >
        <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-6">
          <div className="order-1 min-w-0 lg:order-none">
            <Gallery
              images={knife.images}
              screenshot={knife.webpageScreenshot}
              focusRequest={galleryFocus}
            />
          </div>
          <div className="order-3 lg:order-none">
            <NotesCard
              key={knife.id}
              knifeId={knife.id}
              paragraphs={descriptionParagraphs}
              fromWebsite={Boolean(safeSourceUrl)}
              galleryImages={knife.images}
              onKnifeUpdated={(updated) => {
                setDetailKnife(updated)
                syncKnife(updated)
              }}
              onShowPhoto={(src) =>
                setGalleryFocus((current) => ({
                  src,
                  key: (current?.key ?? 0) + 1,
                }))
              }
            />
          </div>
        </div>

        <ColumnResizeHandle
          label="Knife info panel width"
          controls={infoPanelId}
          {...panelWidth.handleProps}
        />

        <Tabs
          id={infoPanelId}
          data-folder-tabs-root
          defaultValue={initialTab}
          className="order-2 min-w-0 gap-0 lg:order-none"
        >
          <TabsList data-folder-tabs>
            <TabsTrigger value="details">
              <IdCard aria-hidden="true" />
              Details
            </TabsTrigger>
            {hasServerRuntime() ? (
              <TabsTrigger value="market">
                <TrendingDown aria-hidden="true" />
                Market
              </TabsTrigger>
            ) : null}
            <TabsTrigger value="maintenance">
              <Wrench aria-hidden="true" />
              Maintenance
              {careAlert ? (
                <span
                  role="img"
                  aria-label={
                    careAlert === 'overdue' ? 'Care overdue' : 'Care due soon'
                  }
                  className={cn(
                    'size-2 rounded-full',
                    careAlert === 'overdue' ? 'bg-red-500' : 'bg-amber-500',
                  )}
                />
              ) : null}
            </TabsTrigger>
            <TabsTrigger value="history">
              <History aria-hidden="true" />
              History
            </TabsTrigger>
          </TabsList>

          {hasServerRuntime() ? (
            <TabsContent value="market">
              <Card size="sm" className="border border-border/65 ring-0">
                <CardContent>
                  <KnifePricePanel knifeId={knife.id} variant="tab" />
                </CardContent>
              </Card>
            </TabsContent>
          ) : null}

          <TabsContent value="history">
            <Card size="sm" className="border border-border/65 ring-0">
              <CardContent>
                <KnifeHistoryPanel knife={knife} />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="maintenance" keepMounted>
            <MaintenanceSection knifeId={knife.id} />
          </TabsContent>

          <TabsContent value="details" keepMounted>
            <Card
              size="sm"
              className="gap-0 border border-border/65 py-0 ring-0"
            >
              <CardContent className="px-0">
                {safeSourceUrl ? (
                  <div className="flex items-center justify-between gap-3 px-5 py-4">
                    <div className="min-w-0">
                      <h3 className="mb-1 text-[10px] xl:text-xs text-muted-foreground">
                        Source
                      </h3>
                      <Link
                        href={safeSourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={safeSourceUrl}
                        className="inline-flex max-w-full items-center gap-2 rounded-sm text-xs xl:text-sm font-medium text-foreground hover:text-[var(--bladevault-title)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring dark:hover:text-[var(--bladevault-gold)]"
                      >
                        <span className="min-w-0 [overflow-wrap:anywhere]">
                          {new URL(safeSourceUrl).hostname}
                        </span>
                        <ExternalLink
                          aria-hidden="true"
                          className="size-3.5 shrink-0 text-[var(--bladevault-title)] dark:text-[var(--bladevault-gold)]"
                        />
                        <span className="sr-only">(opens in a new tab)</span>
                      </Link>
                    </div>
                  </div>
                ) : null}

                {pricePaid && (
                  <DetailSection title="Purchase" icon={ShoppingBag}>
                    <dl className="grid grid-cols-2 gap-x-5 gap-y-3.5">
                      <DetailRow
                        label="Price paid"
                        value={purchasePriceText(knife, collectionCurrency)}
                        note={
                          saving && saving.minor < 0
                            ? `${formatMoney(-saving.minor, saving.currency)} above regular price`
                            : undefined
                        }
                      />
                      <DetailRow label="Regular price" value={regularPrice} />
                      {saving && saving.minor > 0 && (
                        <DetailRow
                          label="Saved"
                          value={purchaseSavingText(saving)}
                          tone="saved"
                        />
                      )}
                      <DetailRow
                        label="Bought"
                        value={formatPurchaseDate(knife.addedAt)}
                        note={
                          watchDaysLeft && hasServerRuntime()
                            ? `Price watched for ${watchDaysLeft} more ${watchDaysLeft === 1 ? 'day' : 'days'}`
                            : undefined
                        }
                      />
                    </dl>
                  </DetailSection>
                )}

                <DetailSection title="Identity" icon={IdCard}>
                  <dl className="grid grid-cols-2 gap-x-5 gap-y-3.5">
                    {identityRows.map(({ label, value }) => (
                      <DetailRow key={label} label={label} value={value} />
                    ))}
                    <CarriedDetail knife={knife}>
                      {(value) => <DetailRow label="Carried" value={value} />}
                    </CarriedDetail>
                  </dl>
                </DetailSection>

                <DetailSection title="Dimensions" icon={Ruler}>
                  <dl className="grid grid-cols-2 gap-x-5 gap-y-3.5">
                    {dimensionRows.map(({ label, value, needsUnit }) => (
                      <DetailRow
                        key={label}
                        label={label}
                        value={value}
                        needsUnit={needsUnit}
                      />
                    ))}
                  </dl>
                </DetailSection>

                <DetailSection title="Construction" icon={Layers}>
                  <dl className="grid grid-cols-2 gap-x-5 gap-y-3.5">
                    {constructionRows.map(({ label, value }) => (
                      <DetailRow key={label} label={label} value={value} />
                    ))}
                  </dl>
                </DetailSection>

                {customFieldRows.length > 0 && (
                  <DetailSection title="Custom Fields" icon={ListPlus}>
                    <dl className="grid grid-cols-2 gap-x-5 gap-y-3.5">
                      {customFieldRows.map(({ label, value }) => (
                        <DetailRow key={label} label={label} value={value} />
                      ))}
                    </dl>
                  </DetailSection>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  )
}
