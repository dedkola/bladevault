'use client'

import {
  isWebpageScreenshot,
  screenshotsLast,
} from '@/lib/webpage-screenshot-shared'

import {
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { replaceScrapePreviewEmbeds } from '@/lib/scrape-popup-cleanup'
import Image from '@/components/vault-image'
import {
  Loader2,
  Link2,
  Plus,
  Trash2,
  AlertCircle,
  Check,
  ExternalLink,
  Eye,
  EyeOff,
  Upload,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  RefreshCw,
  Merge,
  ImageIcon,
} from 'lucide-react'
import { getImageUrl, Knife, KnifeDraft } from '@/lib/data'
import { requestScrape } from '@/lib/scrape-request'
import { ScrapeError } from '@/lib/scrape-errors'
import { escapeHtmlAttribute, getSafeExternalUrl } from '@/lib/external-url'
import { ScrapedProduct } from '@/lib/scrape'
import { CustomField, CustomFieldType } from '@/lib/settings-shared'
import { PageHeader, BreadcrumbItemData } from '@/components/page-header'
import { WebpageScreenshotAction } from '@/components/webpage-screenshot-action'
import { ResizablePreviewLayout } from '@/components/resizable-preview-layout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { useUnsavedChanges } from '@/hooks/use-unsaved-changes'
import { useKnives } from '@/components/providers/knives-provider'
import { formatMoney } from '@/lib/lumen-collection'
import { hasServerRuntime } from '@/lib/runtime-capabilities'
import { DimensionInput } from '@/components/dimension-input'
import { purchaseSaving, purchaseSavingText } from '@/lib/purchase'
import { PriceWatchEditor } from '@/components/price-drops/price-watch-editor'

export type KnifeFormData = {
  brand: string
  name: string
  handleMaterial: string
  bladeStyle: string
  description: string
  weight: string
  overallLength: string
  bladeLength: string
  bladeThickness: string
  bladeCoating: string
  bladeMaterial: string
  lockingMechanism: string
  designer: string
  modelNumber: string
  handleLength: string
  hardness: string
  price: string
  /** What the knife was bought for, apart from its regular price. */
  pricePaid: string
  country: string
  sold: boolean
  /** A planned purchase: on the Wishlist, not in the collection yet. */
  wishlistOnly: boolean
  customFields: Record<string, string>
  images: string[]
  sourceUrl: string
}

export const EMPTY_KNIFE_FORM: KnifeFormData = {
  brand: '',
  name: '',
  handleMaterial: '',
  bladeStyle: '',
  description: '',
  weight: '',
  overallLength: '',
  bladeLength: '',
  bladeThickness: '',
  bladeCoating: '',
  bladeMaterial: '',
  lockingMechanism: '',
  designer: '',
  modelNumber: '',
  handleLength: '',
  hardness: '',
  price: '',
  pricePaid: '',
  country: '',
  sold: false,
  wishlistOnly: false,
  customFields: {},
  images: [],
  sourceUrl: '',
}

function seedCustomFields(
  customFields: Record<string, string>,
  definitions: CustomField[],
): Record<string, string> {
  const seeded: Record<string, string> = {}
  for (const field of definitions) {
    seeded[field.id] = customFields[field.id] ?? ''
  }
  return seeded
}

export function knifeToFormData(
  knife: Knife,
  customFieldDefinitions: CustomField[] = [],
): KnifeFormData {
  return {
    brand: knife.brand,
    name: knife.name,
    handleMaterial: knife.handleMaterial,
    bladeStyle: knife.bladeStyle,
    description: knife.description,
    weight: knife.specs.weight,
    overallLength: knife.specs.overallLength,
    bladeLength: knife.specs.bladeLength,
    bladeThickness: knife.specs.bladeThickness ?? '',
    bladeCoating: knife.specs.bladeCoating ?? '',
    bladeMaterial: knife.specs.bladeMaterial ?? '',
    lockingMechanism: knife.specs.lockingMechanism ?? '',
    designer: knife.specs.designer ?? '',
    modelNumber: knife.specs.modelNumber ?? '',
    handleLength: knife.specs.handleLength ?? '',
    hardness: knife.specs.hardness ?? '',
    price: knife.specs.price ?? '',
    pricePaid: knife.specs.pricePaid ?? '',
    country: knife.specs.country,
    sold: knife.sold,
    wishlistOnly: knife.wishlistOnly === true,
    customFields: seedCustomFields(knife.customFields, customFieldDefinitions),
    images: knife.images,
    sourceUrl: knife.sourceUrl,
  }
}

export function formDataToKnifeDraft(
  form: KnifeFormData,
  selectedImages: Set<string>,
): KnifeDraft {
  return {
    brand: form.brand,
    name: form.name,
    bladeStyle: form.bladeStyle,
    handleMaterial: form.handleMaterial,
    pinned: false,
    sold: false,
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
      country: form.country,
    },
    customFields: form.customFields,
    description: form.description,
    sourceUrl: form.sourceUrl,
  }
}

function readImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error(`Could not read ${file.name}`))
    reader.onerror = () =>
      reject(reader.error ?? new Error(`Could not read ${file.name}`))
    reader.readAsDataURL(file)
  })
}

export async function readImageFiles(files: File[]): Promise<string[]> {
  const results = await Promise.allSettled(
    files.filter((file) => file.type.startsWith('image/')).map(readImageFile),
  )

  return Array.from(
    new Set(
      results.flatMap((result) =>
        result.status === 'fulfilled' ? [result.value] : [],
      ),
    ),
  )
}

type KnifeFormFieldsProps = {
  form: KnifeFormData
  updateField: <K extends keyof KnifeFormData>(
    field: K,
    value: KnifeFormData[K],
  ) => void
  customFieldDefinitions: CustomField[]
  imageUrlInput: string
  setImageUrlInput: (value: string) => void
  addImageUrl: () => void
  onImageFilesSelect: (files: File[]) => void
  selectedImages: Set<string>
  toggleImageSelection: (src: string) => void
  selectAllImages: () => void
  deselectAllImages: () => void
  removeImage: (index: number) => void
  imageActions?: React.ReactNode
  wideLayout?: boolean
  showSold?: boolean
  /** Edit-mode sections rendered after Ownership, e.g. price monitoring. */
  extraSections?: React.ReactNode
  /**
   * Edit without a page preview: a column of photos, ownership and
   * `extraSections` beside one card with every spec field.
   */
  summaryLayout?: boolean
  /** Shown above the spec card in the summary layout (the product URL). */
  sourceSlot?: React.ReactNode
  /** Widens the summary layout's left column, e.g. for an open editor. */
  summaryColumnWide?: boolean
}

function inputTypeForCustomField(type: CustomFieldType): string {
  switch (type) {
    case 'number':
      return 'number'
    case 'date':
      return 'date'
    default:
      return 'text'
  }
}

function FormSection({
  title,
  description,
  children,
  className,
}: {
  title: string
  description?: string
  children: React.ReactNode
  className?: string
}) {
  return (
    <section
      className={cn(
        'overflow-hidden rounded-xl border border-[var(--bladevault-line)] bg-background shadow-none',
        className,
      )}
    >
      <div className="border-b border-[var(--bladevault-line)] bg-[color:var(--bladevault-surface-soft)]/70 px-4 py-3 dark:border-[var(--bladevault-line)]/30">
        <div className="text-sm xl:text-base font-medium text-foreground xl:text-lg">
          {title}
        </div>
        {description ? (
          <div className="mt-0.5 text-xs xl:text-sm text-muted-foreground">
            {description}
          </div>
        ) : null}
      </div>
      <div className="p-4">{children}</div>
    </section>
  )
}

const SUMMARY_CARD_CLASS =
  'min-w-0 rounded-xl border border-[var(--bladevault-line)] bg-background p-4'
const SUMMARY_GROUP_TITLE_CLASS =
  'mb-3 text-[10px] xl:text-xs font-semibold uppercase tracking-[0.16em] text-[var(--bladevault-title)]'

/** A compact card in the summary layout's left column. */
export function SummaryCard({
  title,
  count,
  badge,
  action,
  children,
  className,
  ...props
}: {
  title: string
  count?: number
  badge?: React.ReactNode
  action?: React.ReactNode
  children: React.ReactNode
  className?: string
} & Omit<React.ComponentProps<'section'>, 'title' | 'children'>) {
  const titleId = useId()
  return (
    <section
      aria-labelledby={titleId}
      className={cn(SUMMARY_CARD_CLASS, className)}
      {...props}
    >
      <div className="mb-3 flex min-h-6 items-center gap-2">
        <h2
          id={titleId}
          className="text-sm xl:text-base font-medium text-foreground"
        >
          {title}
          {count !== undefined && (
            <span className="ml-1.5 font-normal text-muted-foreground">
              {count}
            </span>
          )}
        </h2>
        {badge}
        {action ? <div className="ml-auto">{action}</div> : null}
      </div>
      {children}
    </section>
  )
}

export function KnifeFormFields({
  form,
  updateField,
  customFieldDefinitions,
  imageUrlInput,
  setImageUrlInput,
  addImageUrl,
  onImageFilesSelect,
  selectedImages,
  toggleImageSelection,
  selectAllImages,
  deselectAllImages,
  removeImage,
  imageActions,
  wideLayout = false,
  showSold = false,
  extraSections,
  summaryLayout = false,
  sourceSlot,
  summaryColumnWide = false,
}: KnifeFormFieldsProps) {
  const { dimensionUnit, collectionCurrency = 'USD' } = useKnives()
  const pricePlaceholder = `e.g. ${formatMoney(525, collectionCurrency)}`
  // Planned purchases live on the Wishlist, which needs the app's server.
  const canPlanPurchase = hasServerRuntime()
  const formId = useId()
  const [photosOpen, setPhotosOpen] = useState(false)
  const imageLibraryProps: ImageLibraryProps = {
    form,
    updateField,
    imageUrlInput,
    setImageUrlInput,
    addImageUrl,
    onImageFilesSelect,
    selectedImages,
    toggleImageSelection,
    selectAllImages,
    deselectAllImages,
    removeImage,
    imageActions,
  }

  const inputField = (
    label: string,
    field: keyof KnifeFormData,
    placeholder: string,
    span: 1 | 2 = 1,
    className?: string,
  ) => {
    const inputId = `${formId}-${field}`

    return (
      <div
        className={cn(
          'min-w-0 space-y-2',
          span === 2 && 'sm:col-span-2',
          className,
        )}
      >
        <label
          htmlFor={inputId}
          className="text-[10px] xl:text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground"
        >
          {label}
        </label>
        <Input
          id={inputId}
          value={form[field] as string}
          onChange={(e) =>
            updateField(field, e.target.value as KnifeFormData[typeof field])
          }
          placeholder={placeholder}
          className="bg-background/80"
        />
      </div>
    )
  }

  // Saved knives keep the price paid apart, so theirs is the regular one.
  const priceLabel = showSold ? 'Regular price' : 'Price'
  const saving = purchaseSaving(
    { specs: { price: form.price, pricePaid: form.pricePaid } },
    collectionCurrency,
  )
  const pricePaidField = showSold && !form.wishlistOnly && (
    <div data-price-paid-field className="max-w-sm">
      {inputField('Price paid', 'pricePaid', pricePlaceholder)}
      <p className="mt-2 text-xs text-muted-foreground">
        {saving && saving.minor !== 0 && (
          <>
            <span
              data-purchase-saving={saving.minor > 0 ? 'saved' : 'above'}
              className="tabular-nums"
            >
              {saving.minor > 0
                ? `Saved ${purchaseSavingText(saving)}`
                : purchaseSavingText(saving)}
            </span>
            {saving.minor > 0
              ? ' against the regular price. '
              : ' above the regular price. '}
          </>
        )}
        Without tax and shipping.
      </p>
    </div>
  )

  const customFieldInputs = customFieldDefinitions.map((field) => (
    <div key={field.id} className="min-w-0 space-y-2">
      <label
        htmlFor={`${formId}-custom-${field.id}`}
        className="text-[10px] xl:text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground"
      >
        {field.name}
      </label>
      <Input
        id={`${formId}-custom-${field.id}`}
        type={inputTypeForCustomField(field.type)}
        step={field.type === 'number' ? 'any' : undefined}
        value={form.customFields[field.id] ?? ''}
        onChange={(e) =>
          updateField('customFields', {
            ...form.customFields,
            [field.id]: e.target.value,
          })
        }
        placeholder={field.name}
        className="bg-background/80"
      />
    </div>
  ))

  if (summaryLayout) {
    const cover = form.images[0]
    const thumbnails = form.images.slice(1, 5)
    const morePhotos = form.images.length - 1 - thumbnails.length
    const keptPhotos = form.images.filter((src) => selectedImages.has(src))
    const openPhotos = () => setPhotosOpen(true)

    return (
      <div
        data-knife-edit-layout="summary"
        className={cn(
          'grid grid-cols-1 gap-4 xl:grid-rows-[auto_1fr] xl:items-start',
          summaryColumnWide
            ? 'xl:grid-cols-[26.25rem_minmax(0,1fr)]'
            : 'xl:grid-cols-[21.25rem_minmax(0,1fr)]',
        )}
      >
        {sourceSlot ? (
          <div className="min-w-0 xl:col-start-2 xl:row-start-1">
            {sourceSlot}
          </div>
        ) : null}

        <div className="flex min-w-0 flex-col gap-3 xl:col-start-1 xl:row-span-2 xl:row-start-1">
          <SummaryCard
            title="Photos"
            count={form.images.length || undefined}
            action={
              <Button variant="outline" size="xs" onClick={openPhotos}>
                Manage
              </Button>
            }
          >
            {cover ? (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={openPhotos}
                  aria-label="Manage photos"
                  data-photo-stage
                  className="relative block h-40 w-full overflow-hidden rounded-lg border border-[var(--bladevault-line)] bg-white outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <Image
                    src={getImageUrl(cover)}
                    alt={
                      isWebpageScreenshot(cover)
                        ? 'Webpage screenshot'
                        : 'Cover photo'
                    }
                    fill
                    sizes="420px"
                    className="object-contain"
                    referrerPolicy="no-referrer"
                    unoptimized
                  />
                </button>
                {thumbnails.length > 0 && (
                  <div className="grid grid-cols-[repeat(5,minmax(0,4.5rem))] gap-1.5">
                    {thumbnails.map((src, index) => {
                      const showMore =
                        morePhotos > 0 && index === thumbnails.length - 1
                      return (
                        <button
                          key={`${src}-${index}`}
                          type="button"
                          tabIndex={-1}
                          onClick={openPhotos}
                          aria-label={
                            showMore
                              ? `Manage photos, ${morePhotos} more`
                              : `Manage photos, photo ${index + 2}`
                          }
                          data-photo-stage
                          className="relative aspect-square overflow-hidden rounded-md border border-[var(--bladevault-line)] bg-white outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                        >
                          <Image
                            src={getImageUrl(src)}
                            alt=""
                            fill
                            sizes="72px"
                            className="object-cover"
                            referrerPolicy="no-referrer"
                            unoptimized
                          />
                          {showMore && (
                            <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-xs font-medium text-white">
                              +{morePhotos}
                            </span>
                          )}
                        </button>
                      )
                    })}
                  </div>
                )}
                {keptPhotos.length < form.images.length && (
                  <p className="text-xs text-muted-foreground">
                    {keptPhotos.length} of {form.images.length} photos are kept
                    when you save.
                  </p>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={openPhotos}
                className="flex h-28 w-full flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-[var(--bladevault-line)] text-sm text-muted-foreground transition-colors outline-none hover:bg-[color:var(--bladevault-surface-soft)] hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <ImageIcon className="size-5" aria-hidden="true" />
                Add photos
              </button>
            )}
          </SummaryCard>

          <Dialog open={photosOpen} onOpenChange={setPhotosOpen}>
            <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-4xl">
              <DialogHeader>
                <DialogTitle>Photos</DialogTitle>
                <DialogDescription>
                  The first photo is the cover. Changes apply when you save the
                  knife.
                </DialogDescription>
              </DialogHeader>
              <ImageLibrary {...imageLibraryProps} />
              <DialogFooter>
                <Button onClick={() => setPhotosOpen(false)}>Done</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {(showSold || canPlanPurchase) && (
            <SummaryCard title="Ownership">
              {canPlanPurchase && (
                // Same switch as the price monitoring mode, so both match in
                // every style.
                <div
                  role="group"
                  aria-label="Ownership"
                  className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--bladevault-line)] p-0.5"
                >
                  {(
                    [
                      [false, 'In my collection'],
                      [true, 'Wishlist only'],
                    ] as const
                  ).map(([value, label]) => (
                    <Button
                      key={label}
                      type="button"
                      size="sm"
                      variant={
                        form.wishlistOnly === value ? 'secondary' : 'ghost'
                      }
                      aria-pressed={form.wishlistOnly === value}
                      onClick={() => {
                        updateField('wishlistOnly', value)
                        if (value) updateField('sold', false)
                      }}
                      className="w-full"
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              )}
              {showSold && !form.wishlistOnly && (
                <label
                  className={cn(
                    'flex w-fit cursor-pointer items-center gap-2.5 text-sm',
                    canPlanPurchase && 'mt-3',
                  )}
                >
                  <Checkbox
                    aria-label="Sold"
                    checked={form.sold}
                    onCheckedChange={(checked) =>
                      updateField('sold', checked === true)
                    }
                  />
                  <span>
                    Sold{' '}
                    <span className="text-xs text-muted-foreground">
                      · stays in the vault
                    </span>
                  </span>
                </label>
              )}
              {pricePaidField && <div className="mt-4">{pricePaidField}</div>}
              {form.wishlistOnly && (
                <p className="mt-2 text-xs text-muted-foreground">
                  Stays on your Wishlist and out of counts, Insights and
                  achievements until you buy it.
                </p>
              )}
            </SummaryCard>
          )}

          {extraSections}
        </div>

        <section
          aria-label="Knife details"
          className={cn(
            SUMMARY_CARD_CLASS,
            '@container space-y-5 xl:col-start-2',
            sourceSlot ? 'xl:row-start-2' : 'xl:row-start-1',
          )}
        >
          <div>
            <h2 className={SUMMARY_GROUP_TITLE_CLASS}>Identity</h2>
            <div className="grid grid-cols-2 gap-3 @lg:grid-cols-4">
              {inputField(
                'Brand / Maker',
                'brand',
                'e.g. Chris Reeve Knives',
                1,
                'col-span-2 @lg:col-span-1',
              )}
              {inputField(
                'Model Name',
                'name',
                'e.g. Sebenza 31',
                1,
                'col-span-2 @lg:col-span-3',
              )}
              {inputField('Model Number', 'modelNumber', 'e.g. 1122A4')}
              {inputField('Designer', 'designer', 'e.g. Chris Reeve')}
              {inputField('Country', 'country', 'e.g. USA')}
              {inputField(priceLabel, 'price', pricePlaceholder)}
            </div>
          </div>

          <div>
            <h2 className={SUMMARY_GROUP_TITLE_CLASS}>Dimensions</h2>
            <div className="grid grid-cols-2 gap-3 @lg:grid-cols-3 @2xl:grid-cols-5">
              {(
                [
                  ['Overall Length', 'overallLength'],
                  ['Blade Length', 'bladeLength'],
                  ['Blade Thickness', 'bladeThickness'],
                  ['Handle Length', 'handleLength'],
                ] as const
              ).map(([label, field]) => (
                <DimensionInput
                  key={field}
                  label={label}
                  value={form[field]}
                  onChange={(value) => updateField(field, value)}
                  dimensionUnit={dimensionUnit}
                  compact
                />
              ))}
              <DimensionInput
                label="Weight"
                value={form.weight}
                onChange={(value) => updateField('weight', value)}
                dimensionUnit={dimensionUnit}
                kind="weight"
                compact
              />
            </div>
          </div>

          <div>
            <h2 className={SUMMARY_GROUP_TITLE_CLASS}>Construction</h2>
            <div className="grid grid-cols-2 gap-3 @lg:grid-cols-3">
              {inputField('Blade Material', 'bladeMaterial', 'e.g. AEB-L')}
              {inputField('Blade Style', 'bladeStyle', 'e.g. Drop Point')}
              {inputField(
                'Blade Coating / Finish',
                'bladeCoating',
                'e.g. Satin',
              )}
              {inputField('Handle Material', 'handleMaterial', 'e.g. Titanium')}
              {inputField(
                'Locking Mechanism',
                'lockingMechanism',
                'e.g. Compression lock',
              )}
              {inputField('Hardness', 'hardness', 'e.g. 58-60 HRC')}
            </div>
          </div>

          {customFieldDefinitions.length > 0 && (
            <div>
              <h2 className={SUMMARY_GROUP_TITLE_CLASS}>Custom Fields</h2>
              <div className="grid grid-cols-2 gap-3 @lg:grid-cols-3">
                {customFieldInputs}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <label
              htmlFor={`${formId}-description`}
              className={cn(SUMMARY_GROUP_TITLE_CLASS, 'mb-0 block')}
            >
              Notes
            </label>
            <Textarea
              id={`${formId}-description`}
              value={form.description}
              onChange={(e) => updateField('description', e.target.value)}
              rows={4}
              placeholder="Short description of the knife..."
              className="bg-background/80 xl:max-h-96 xl:overflow-y-auto"
            />
          </div>
        </section>
      </div>
    )
  }

  return (
    <div
      className={cn(
        'space-y-5',
        wideLayout &&
          'xl:grid xl:grid-cols-2 xl:items-start xl:gap-5 xl:space-y-0',
      )}
    >
      <FormSection title="Identity">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {inputField('Brand / Maker', 'brand', 'e.g. Chris Reeve Knives', 2)}
          {inputField('Model Name', 'name', 'e.g. Sebenza 31', 2)}
          {inputField('Model Number', 'modelNumber', 'e.g. 1122A4')}
          {inputField('Designer', 'designer', 'e.g. Chris Reeve')}
          {inputField('Country', 'country', 'e.g. USA')}
          {inputField(priceLabel, 'price', pricePlaceholder)}
        </div>
      </FormSection>

      <FormSection
        title="Dimensions"
        description="Enter a measurement in either unit; the other is calculated automatically. Choose metric, imperial, or both in Settings → Appearance."
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {(
            [
              ['Overall Length', 'overallLength'],
              ['Blade Length', 'bladeLength'],
              ['Blade Thickness', 'bladeThickness'],
              ['Handle Length', 'handleLength'],
            ] as const
          ).map(([label, field]) => (
            <DimensionInput
              key={field}
              label={label}
              value={form[field]}
              onChange={(value) => updateField(field, value)}
              dimensionUnit={dimensionUnit}
            />
          ))}
          <DimensionInput
            label="Weight"
            value={form.weight}
            onChange={(value) => updateField('weight', value)}
            dimensionUnit={dimensionUnit}
            kind="weight"
          />
        </div>
      </FormSection>

      <FormSection
        title="Construction"
        className={wideLayout ? 'xl:col-span-2' : undefined}
      >
        <div
          className={cn(
            'grid grid-cols-1 gap-4 sm:grid-cols-2',
            wideLayout && 'xl:grid-cols-3',
          )}
        >
          {inputField('Blade Material', 'bladeMaterial', 'e.g. AEB-L')}
          {inputField('Blade Style', 'bladeStyle', 'e.g. Drop Point')}
          {inputField('Blade Coating / Finish', 'bladeCoating', 'e.g. Satin')}
          {inputField('Handle Material', 'handleMaterial', 'e.g. Titanium')}
          {inputField(
            'Locking Mechanism',
            'lockingMechanism',
            'e.g. Compression lock',
          )}
          {inputField('Hardness', 'hardness', 'e.g. 58-60 HRC')}
        </div>
      </FormSection>

      {(showSold || canPlanPurchase) && (
        <FormSection
          title="Ownership"
          description={
            canPlanPurchase
              ? 'Planned purchases stay on your Wishlist and out of counts, Insights and achievements until you buy them.'
              : 'Mark the item as sold. Sold items stay in the vault and get a marker on their card.'
          }
          className={wideLayout ? 'xl:col-span-2' : undefined}
        >
          <div className="space-y-4">
            {canPlanPurchase && (
              <div
                role="radiogroup"
                aria-label="Ownership"
                className="flex flex-wrap gap-2"
              >
                {(
                  [
                    [false, 'In my collection', 'I own this knife'],
                    [true, 'Wishlist only', 'Planning to buy it'],
                  ] as const
                ).map(([value, label, hint]) => (
                  <label
                    key={label}
                    className={cn(
                      'flex min-w-44 cursor-pointer items-start gap-2.5 rounded-lg border border-[var(--bladevault-line)] px-3 py-2.5 transition-colors',
                      form.wishlistOnly === value
                        ? 'border-foreground/60 bg-[color:var(--bladevault-surface-soft)]'
                        : 'hover:bg-[color:var(--bladevault-surface-soft)]/60',
                    )}
                  >
                    <input
                      type="radio"
                      name={`${formId}-ownership`}
                      checked={form.wishlistOnly === value}
                      onChange={() => {
                        updateField('wishlistOnly', value)
                        if (value) updateField('sold', false)
                      }}
                      className="mt-1 accent-current"
                    />
                    <span className="space-y-0.5">
                      <span className="block text-sm xl:text-base font-medium text-foreground">
                        {label}
                      </span>
                      <span className="block text-xs xl:text-sm text-muted-foreground">
                        {hint}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            )}
            {showSold && !form.wishlistOnly && (
              <label className="flex w-fit cursor-pointer items-start gap-3">
                <Checkbox
                  aria-label="Sold"
                  checked={form.sold}
                  onCheckedChange={(checked) =>
                    updateField('sold', checked === true)
                  }
                  className="mt-0.5"
                />
                <span className="space-y-0.5">
                  <span className="block text-sm xl:text-base font-medium text-foreground">
                    Sold
                  </span>
                  <span className="block text-xs xl:text-sm text-muted-foreground">
                    Nothing is deleted — the item keeps its place in the vault.
                  </span>
                </span>
              </label>
            )}
            {pricePaidField}
          </div>
        </FormSection>
      )}

      {extraSections}

      {customFieldDefinitions.length > 0 && (
        <FormSection
          title="Custom Fields"
          className={wideLayout ? 'xl:col-span-2' : undefined}
        >
          <div
            className={cn(
              'grid grid-cols-1 gap-4 sm:grid-cols-2',
              wideLayout && 'xl:grid-cols-3',
            )}
          >
            {customFieldInputs}
          </div>
        </FormSection>
      )}

      <FormSection
        title="Notes"
        className={wideLayout ? 'xl:col-span-2' : undefined}
      >
        <div className="space-y-2">
          <label
            htmlFor={`${formId}-description`}
            className="text-[10px] xl:text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground"
          >
            Description
          </label>
          <Textarea
            id={`${formId}-description`}
            value={form.description}
            onChange={(e) => updateField('description', e.target.value)}
            rows={5}
            placeholder="Short description of the knife..."
            className="bg-background/80 xl:max-h-96 xl:overflow-y-auto"
          />
        </div>
      </FormSection>

      <FormSection
        title="Images"
        className={wideLayout ? 'xl:col-span-2' : undefined}
      >
        <ImageLibrary {...imageLibraryProps} />
      </FormSection>
    </div>
  )
}

type ImageLibraryProps = Pick<
  KnifeFormFieldsProps,
  | 'form'
  | 'updateField'
  | 'imageUrlInput'
  | 'setImageUrlInput'
  | 'addImageUrl'
  | 'onImageFilesSelect'
  | 'selectedImages'
  | 'toggleImageSelection'
  | 'selectAllImages'
  | 'deselectAllImages'
  | 'removeImage'
  | 'imageActions'
>

/** Adding, choosing, ordering and removing photos. */
function ImageLibrary({
  form,
  updateField,
  imageUrlInput,
  setImageUrlInput,
  addImageUrl,
  onImageFilesSelect,
  selectedImages,
  toggleImageSelection,
  selectAllImages,
  deselectAllImages,
  removeImage,
  imageActions,
}: ImageLibraryProps) {
  const imageInputRef = useRef<HTMLInputElement>(null)
  const [isDraggingImages, setIsDraggingImages] = useState(false)

  const importImageFiles = (files: File[]) => {
    const imageFiles = files.filter((file) => file.type.startsWith('image/'))
    if (imageFiles.length > 0) onImageFilesSelect(imageFiles)
  }

  const reorderImage = (index: number, direction: -1 | 1) => {
    const newIndex = index + direction
    if (
      newIndex < 0 ||
      newIndex >= form.images.length ||
      isWebpageScreenshot(form.images[index]) ||
      isWebpageScreenshot(form.images[newIndex])
    )
      return

    const reordered = [...form.images]
    const [moved] = reordered.splice(index, 1)
    reordered.splice(newIndex, 0, moved)
    updateField('images', reordered)
  }

  const setFirstImage = (index: number) => {
    if (index <= 0 || isWebpageScreenshot(form.images[index])) return
    const reordered = [
      form.images[index],
      ...form.images.filter((_, i) => i !== index),
    ]
    updateField('images', reordered)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="text-[10px] xl:text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
          Image Library
          {form.images.length > 0 && (
            <span className="ml-2 font-sans text-[10px] xl:text-xs font-normal normal-case text-muted-foreground/70">
              {selectedImages.size} of {form.images.length} selected
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {imageActions}
          {form.images.length > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={selectAllImages}
                className="text-[10px] xl:text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground transition-colors hover:text-foreground"
              >
                Select all
              </button>
              <span className="text-border">|</span>
              <button
                type="button"
                onClick={deselectAllImages}
                className="text-[10px] xl:text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground transition-colors hover:text-foreground"
              >
                Deselect all
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-2 rounded-lg border border-[var(--bladevault-line)]/70 bg-[color:var(--bladevault-surface-soft)]/45 p-2 sm:flex-row">
        <Input
          aria-label="Image URL"
          type="url"
          value={imageUrlInput}
          onChange={(e) => setImageUrlInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && addImageUrl()}
          placeholder="Paste image URL and press Enter"
          className="bg-background/90"
        />
        <div className="flex items-center gap-2 self-end sm:self-auto">
          <Button
            variant="outline"
            size="icon-sm"
            onClick={addImageUrl}
            disabled={!imageUrlInput.trim()}
            aria-label="Add image URL"
          >
            <Plus className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(event) => {
          importImageFiles(Array.from(event.target.files ?? []))
          event.target.value = ''
        }}
      />
      <button
        type="button"
        onClick={() => imageInputRef.current?.click()}
        onDragEnter={(event) => {
          event.preventDefault()
          setIsDraggingImages(true)
        }}
        onDragOver={(event) => {
          event.preventDefault()
          event.dataTransfer.dropEffect = 'copy'
          setIsDraggingImages(true)
        }}
        onDragLeave={(event) => {
          if (
            !event.relatedTarget ||
            !event.currentTarget.contains(event.relatedTarget as Node)
          ) {
            setIsDraggingImages(false)
          }
        }}
        onDrop={(event) => {
          event.preventDefault()
          setIsDraggingImages(false)
          importImageFiles(Array.from(event.dataTransfer.files))
        }}
        onPaste={(event) => {
          const files = Array.from(event.clipboardData.items).flatMap(
            (item) => {
              const file = item.kind === 'file' ? item.getAsFile() : null
              return file?.type.startsWith('image/') ? [file] : []
            },
          )
          if (files.length === 0) return
          event.preventDefault()
          importImageFiles(files)
        }}
        className={cn(
          'group flex min-h-24 w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--bladevault-line)] bg-background/65 px-4 py-5 text-center transition-colors outline-none hover:bg-[color:var(--bladevault-surface-soft)]/70 focus-visible:ring-2 focus-visible:ring-[var(--bladevault-gold)] focus-visible:ring-offset-2',
          isDraggingImages &&
            'border-[var(--bladevault-gold)] bg-[color:var(--bladevault-surface-soft)] ring-2 ring-[var(--bladevault-gold)]/30',
        )}
      >
        <span className="flex size-9 items-center justify-center rounded-full border border-[var(--bladevault-line)] bg-[color:var(--bladevault-surface-soft)] text-[var(--bladevault-olive)] transition-transform group-hover:-translate-y-0.5 dark:text-[var(--bladevault-gold)]">
          <Upload className="size-4" aria-hidden="true" />
        </span>
        <span className="text-sm xl:text-base font-medium text-foreground">
          {isDraggingImages
            ? 'Drop images to add them'
            : 'Drop images here or choose files'}
        </span>
        <span className="text-xs xl:text-sm text-muted-foreground">
          Select multiple images, or paste from the clipboard
        </span>
      </button>

      {form.images.length > 0 ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-[repeat(auto-fill,minmax(9rem,12rem))]">
          {form.images.map((src, index) => {
            const isSelected = selectedImages.has(src)
            const isScreenshot = isWebpageScreenshot(src)
            const isFirst = index === 0 && !isScreenshot
            return (
              <div
                key={`${src}-${index}`}
                onClick={() => toggleImageSelection(src)}
                data-photo-stage
                className={`group relative aspect-square cursor-pointer overflow-hidden rounded-xl border bg-white transition-colors ${
                  isSelected
                    ? 'border-emerald-500 ring-2 ring-emerald-500/15'
                    : 'border-border opacity-80 hover:opacity-100'
                }`}
              >
                <Image
                  src={getImageUrl(src)}
                  alt={
                    isScreenshot
                      ? 'Webpage screenshot'
                      : `Scraped image ${index + 1}`
                  }
                  fill
                  sizes="(min-width: 1280px) 192px, (max-width: 640px) 33vw, 25vw"
                  className="object-cover"
                  referrerPolicy="no-referrer"
                  unoptimized
                />
                <div className="absolute left-2 top-2 z-10">
                  <Checkbox
                    aria-label={`Include image ${index + 1}`}
                    checked={isSelected}
                    onCheckedChange={() => toggleImageSelection(src)}
                    onClick={(e) => e.stopPropagation()}
                  />
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    removeImage(index)
                  }}
                  className="absolute right-1 top-1 z-10 rounded-md bg-black/60 p-1 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bladevault-gold)] focus-visible:ring-offset-2"
                  aria-label={`Remove image ${index + 1}`}
                  title="Remove image"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
                {isScreenshot && (
                  <span className="absolute inset-x-0 bottom-0 bg-black/70 px-1 py-1 text-center text-[10px] xl:text-xs text-white">
                    Webpage screenshot
                  </span>
                )}
                {isFirst && (
                  <div
                    data-image-cover-badge
                    className="absolute top-1 left-1/2 z-10 -translate-x-1/2 rounded bg-emerald-500 px-1.5 py-0.5 text-[9px] xl:text-xs font-medium uppercase tracking-wide text-white"
                  >
                    Cover
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 z-10 flex items-center justify-center gap-2 px-1 py-1 bg-gradient-to-t from-black/60 to-transparent opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      reorderImage(index, -1)
                    }}
                    disabled={index === 0 || isScreenshot}
                    className="rounded-full bg-white/90 p-1 text-foreground transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bladevault-gold)] focus-visible:ring-offset-2 disabled:opacity-30 disabled:hover:bg-white/90"
                    aria-label="Move image earlier"
                    title="Move earlier"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  {!isFirst && !isScreenshot && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        setFirstImage(index)
                      }}
                      className="rounded-full bg-white/90 px-1.5 py-0.5 text-[9px] xl:text-xs font-medium uppercase tracking-wide text-foreground transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bladevault-gold)] focus-visible:ring-offset-2"
                      aria-label="Set as cover image"
                      title="Set as cover"
                    >
                      Cover
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      reorderImage(index, 1)
                    }}
                    disabled={
                      index === form.images.length - 1 ||
                      isScreenshot ||
                      isWebpageScreenshot(form.images[index + 1] || '')
                    }
                    className="rounded-full bg-white/90 p-1 text-foreground transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bladevault-gold)] focus-visible:ring-offset-2 disabled:opacity-30 disabled:hover:bg-white/90"
                    aria-label="Move image later"
                    title="Move later"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
                {isSelected && (
                  <div className="absolute right-1 bottom-1 rounded-full bg-emerald-500 p-1">
                    <Check className="h-2.5 w-2.5 text-white" />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        <div className="flex w-full justify-center rounded-xl border border-dashed border-[var(--bladevault-line)] bg-[color:var(--bladevault-surface-soft)]/45 px-6 py-10">
          <div className="text-center">
            <div className="text-sm xl:text-base font-medium text-foreground/80">
              No images yet
            </div>
            <div className="mt-1 text-xs xl:text-sm text-muted-foreground/70">
              Scrape a URL or paste image URLs above
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

type KnifeScrapeEditorProps = {
  initialData: KnifeFormData
  customFieldDefinitions?: CustomField[]
  mode: 'add' | 'edit'
  title: string
  description?: string
  breadcrumbs?: BreadcrumbItemData[]
  onSave: (form: KnifeFormData, selectedImages: Set<string>) => Promise<void>
  onCancel: () => void
  isSaving?: boolean
  saveError?: string | null
  actions?: React.ReactNode
  screenshotKnife?: Knife
  onScreenshotCaptured?: (knife: Knife) => void
  /** Shows the price monitoring section for this saved knife (edit mode). */
  priceWatchKnifeId?: string
}

function getKnifeFormSnapshot(
  form: KnifeFormData,
  selectedImages: Set<string>,
): string {
  return JSON.stringify({
    ...form,
    images: form.images.filter((image) => selectedImages.has(image)),
  })
}

const CHANGE_LABELS: Record<keyof KnifeFormData, string> = {
  brand: 'Brand',
  name: 'Model name',
  modelNumber: 'Model number',
  designer: 'Designer',
  country: 'Country',
  price: 'Regular price',
  pricePaid: 'Price paid',
  overallLength: 'Overall length',
  bladeLength: 'Blade length',
  bladeThickness: 'Blade thickness',
  handleLength: 'Handle length',
  weight: 'Weight',
  bladeMaterial: 'Blade material',
  bladeStyle: 'Blade style',
  bladeCoating: 'Coating',
  handleMaterial: 'Handle material',
  lockingMechanism: 'Lock',
  hardness: 'Hardness',
  wishlistOnly: 'Ownership',
  sold: 'Sold',
  customFields: 'Custom fields',
  images: 'Photos',
  description: 'Notes',
  sourceUrl: 'Product URL',
}

/** Names of the form parts that differ from the saved knife, in form order. */
function listChangedFields(
  initial: KnifeFormData,
  form: KnifeFormData,
  selectedImages: Set<string>,
  urlChanged: boolean,
  pendingImageUrl: boolean,
): string[] {
  const keptImages = form.images.filter((image) => selectedImages.has(image))
  return (Object.keys(CHANGE_LABELS) as Array<keyof KnifeFormData>)
    .filter((field) => {
      if (field === 'images')
        return (
          pendingImageUrl ||
          JSON.stringify(keptImages) !== JSON.stringify(initial.images)
        )
      if (field === 'sourceUrl')
        return urlChanged || form.sourceUrl !== initial.sourceUrl
      return JSON.stringify(form[field]) !== JSON.stringify(initial[field])
    })
    .map((field) => CHANGE_LABELS[field])
}

const subscribeToNothing = () => () => {}

/** "⌘S" on Apple devices, "Ctrl+S" elsewhere; null while rendering on the server. */
function useSaveShortcutLabel(): string | null {
  return useSyncExternalStore(
    subscribeToNothing,
    () =>
      /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
        ? '⌘S'
        : 'Ctrl+S',
    () => null,
  )
}

export function KnifeScrapeEditor({
  initialData,
  customFieldDefinitions = [],
  mode,
  title,
  description,
  breadcrumbs,
  onSave,
  onCancel,
  isSaving = false,
  saveError = null,
  actions,
  screenshotKnife,
  onScreenshotCaptured,
  priceWatchKnifeId,
}: KnifeScrapeEditorProps) {
  const [priceWatchAvailable, setPriceWatchAvailable] = useState(true)
  const [priceEditorOpen, setPriceEditorOpen] = useState(false)
  const priceEditorId = useId()
  const saveShortcut = useSaveShortcutLabel()
  const editorId = useId()
  const previewToggleRef = useRef<HTMLButtonElement>(null)
  const scrapeRequestRef = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      scrapeRequestRef.current?.abort()
      scrapeRequestRef.current = null
    },
    [],
  )
  const [form, setForm] = useState<KnifeFormData>(initialData)
  const [imageUrlInput, setImageUrlInput] = useState('')
  const [url, setUrl] = useState(initialData.sourceUrl)
  const [isScraping, setIsScraping] = useState(false)
  const [scrapeError, setScrapeError] = useState<string | null>(null)
  const [hasScraped, setHasScraped] = useState(false)
  const [scrapedHtml, setScrapedHtml] = useState<string>('')
  const [scrapedFinalUrl, setScrapedFinalUrl] = useState<string>('')
  const [showPreview, setShowPreview] = useState(true)
  const [selectedImages, setSelectedImages] = useState<Set<string>>(
    new Set(initialData.images),
  )
  const [lastScrapedProduct, setLastScrapedProduct] =
    useState<ScrapedProduct | null>(null)
  const [initialSnapshot] = useState(() =>
    getKnifeFormSnapshot(initialData, new Set(initialData.images)),
  )
  const hasUnsavedChanges =
    getKnifeFormSnapshot(form, selectedImages) !== initialSnapshot ||
    imageUrlInput.trim().length > 0 ||
    url !== initialData.sourceUrl
  const { confirmDiscard } = useUnsavedChanges(hasUnsavedChanges)
  const changedFields = listChangedFields(
    initialData,
    form,
    selectedImages,
    url !== initialData.sourceUrl,
    imageUrlInput.trim().length > 0,
  )

  const handleCancel = () => {
    if (confirmDiscard()) onCancel()
  }

  const updateField = <K extends keyof KnifeFormData>(
    field: K,
    value: KnifeFormData[K],
  ) => {
    setForm((prev) => ({
      ...prev,
      [field]: field === 'images' ? screenshotsLast(value as string[]) : value,
    }))
  }

  const addImageUrl = () => {
    const trimmed = imageUrlInput.trim()
    if (!trimmed) return
    if (form.images.includes(trimmed)) {
      setImageUrlInput('')
      return
    }
    updateField('images', [...form.images, trimmed])
    setSelectedImages((prev) => new Set(prev).add(trimmed))
    setImageUrlInput('')
  }

  const handleImageFilesSelect = async (files: File[]) => {
    const dataUrls = await readImageFiles(files)
    if (dataUrls.length === 0) return

    setForm((prev) => ({
      ...prev,
      images: screenshotsLast([
        ...prev.images,
        ...dataUrls.filter((dataUrl) => !prev.images.includes(dataUrl)),
      ]),
    }))
    setSelectedImages((prev) => {
      const next = new Set(prev)
      dataUrls.forEach((dataUrl) => next.add(dataUrl))
      return next
    })
  }

  const removeImage = (index: number) => {
    const removed = form.images[index]
    updateField(
      'images',
      form.images.filter((_, i) => i !== index),
    )
    setSelectedImages((prev) => {
      const next = new Set(prev)
      next.delete(removed)
      return next
    })
  }

  const toggleImageSelection = (src: string) => {
    setSelectedImages((prev) => {
      const next = new Set(prev)
      if (next.has(src)) {
        next.delete(src)
      } else {
        next.add(src)
      }
      return next
    })
  }

  const selectAllImages = () => {
    setSelectedImages(new Set(form.images))
  }

  const deselectAllImages = () => {
    setSelectedImages(new Set())
  }

  const applyScrapedProduct = (product: ScrapedProduct) => {
    const applyValue = (current: string, scraped: string) =>
      mode === 'edit' && current.trim() ? current : scraped || current

    setForm((prev) => ({
      ...prev,
      brand: applyValue(prev.brand, product.brand),
      name: applyValue(prev.name, product.name),
      handleMaterial: applyValue(prev.handleMaterial, product.handleMaterial),
      bladeStyle: applyValue(prev.bladeStyle, product.bladeStyle),
      description: applyValue(prev.description, product.description),
      weight: applyValue(prev.weight, product.specs.weight),
      overallLength: applyValue(
        prev.overallLength,
        product.specs.overallLength,
      ),
      bladeLength: applyValue(prev.bladeLength, product.specs.bladeLength),
      bladeThickness: applyValue(
        prev.bladeThickness,
        product.specs.bladeThickness,
      ),
      bladeCoating: applyValue(prev.bladeCoating, product.specs.bladeCoating),
      bladeMaterial: applyValue(
        prev.bladeMaterial,
        product.specs.bladeMaterial,
      ),
      lockingMechanism: applyValue(
        prev.lockingMechanism,
        product.specs.lockingMechanism,
      ),
      designer: applyValue(prev.designer, product.specs.designer),
      modelNumber: applyValue(prev.modelNumber, product.specs.modelNumber),
      handleLength: applyValue(prev.handleLength, product.specs.handleLength),
      hardness: applyValue(prev.hardness, product.specs.hardness),
      price: applyValue(prev.price, product.specs.price),
      country: applyValue(prev.country, product.specs.country),
      sourceUrl: applyValue(prev.sourceUrl, product.sourceUrl),
    }))
  }

  const applyOverwriteScraped = (product: ScrapedProduct) => {
    setForm((prev) => ({
      ...prev,
      brand: product.brand || '',
      name: product.name || '',
      handleMaterial: product.handleMaterial || '',
      bladeStyle: product.bladeStyle || '',
      description: product.description || '',
      weight: product.specs.weight || '',
      overallLength: product.specs.overallLength || '',
      bladeLength: product.specs.bladeLength || '',
      bladeThickness: product.specs.bladeThickness || '',
      bladeCoating: product.specs.bladeCoating || '',
      bladeMaterial: product.specs.bladeMaterial || '',
      lockingMechanism: product.specs.lockingMechanism || '',
      designer: product.specs.designer || '',
      modelNumber: product.specs.modelNumber || '',
      handleLength: product.specs.handleLength || '',
      hardness: product.specs.hardness || '',
      price: product.specs.price || '',
      country: product.specs.country || '',
      sourceUrl: product.sourceUrl || prev.sourceUrl,
    }))
  }

  const applyScrapedImages = (product: ScrapedProduct) => {
    const existingScreenshot = form.images.find(isWebpageScreenshot)
    const scrapedImages = Array.isArray(product.images) ? product.images : []
    const replace =
      existingScreenshot && scrapedImages.some(isWebpageScreenshot)
        ? window.confirm(
            'Replace the saved webpage screenshot with this new capture?',
          )
        : false
    const newImages =
      existingScreenshot && !replace
        ? [
            ...scrapedImages.filter((image) => !isWebpageScreenshot(image)),
            existingScreenshot,
          ]
        : screenshotsLast(scrapedImages)
    setForm((prev) => ({
      ...prev,
      images: newImages,
    }))
    setSelectedImages(new Set(newImages))
  }

  const [screenshotWarning, setScreenshotWarning] = useState('')
  const [scrapeWarnings, setScrapeWarnings] = useState<string[]>([])

  const handleScrape = async () => {
    if (!url.trim() || scrapeRequestRef.current) return
    const controller = new AbortController()
    scrapeRequestRef.current = controller
    setIsScraping(true)
    setScreenshotWarning('')
    setScrapeWarnings([])
    setScrapeError(null)
    setHasScraped(false)
    setScrapedHtml('')
    setScrapedFinalUrl('')

    try {
      const data = await requestScrape<{
        product: ScrapedProduct
        html?: string
        screenshotWarning?: string
        warnings?: string[]
        finalUrl?: string
      }>('/api/scrape', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url.trim() }),
        signal: controller.signal,
      })
      if (scrapeRequestRef.current !== controller) return
      if (
        !data.product ||
        typeof data.product !== 'object' ||
        Array.isArray(data.product) ||
        typeof data.product.name !== 'string'
      ) {
        throw new ScrapeError('invalid_response')
      }

      setScreenshotWarning(data.screenshotWarning || '')
      setScrapeWarnings(data.warnings || [])
      const product = data.product
      setLastScrapedProduct(product)

      if (mode === 'add') {
        applyScrapedProduct(product)
      }
      setScrapedHtml(typeof data.html === 'string' ? data.html : '')
      setScrapedFinalUrl(
        typeof data.finalUrl === 'string' ? data.finalUrl : url.trim(),
      )
      setHasScraped(true)
      setShowPreview(true)
    } catch (error) {
      if (scrapeRequestRef.current !== controller) return
      setScrapeError(
        error instanceof Error ? error.message : 'Something went wrong',
      )
    } finally {
      if (scrapeRequestRef.current === controller) {
        scrapeRequestRef.current = null
        setIsScraping(false)
      }
    }
  }

  const handleSave = async () => {
    if (!form.name.trim()) return
    await onSave(form, selectedImages)
  }

  const handleScreenshotCaptured = (updatedKnife: Knife) => {
    const screenshotPath = updatedKnife.webpageScreenshot?.path
    if (!screenshotPath) return

    setForm((previous) => ({
      ...previous,
      images: screenshotsLast([
        ...previous.images.filter((image) => !isWebpageScreenshot(image)),
        screenshotPath,
      ]),
    }))
    setSelectedImages((previous) => {
      const next = new Set(
        Array.from(previous).filter((image) => !isWebpageScreenshot(image)),
      )
      next.add(screenshotPath)
      return next
    })
    onScreenshotCaptured?.(updatedKnife)
  }

  const canSave = form.name.trim().length > 0
  const saveFromShortcut = useEffectEvent(() => {
    if (canSave && !isSaving) void handleSave()
  })
  useEffect(() => {
    // Edit mode only; Add keeps its own flow.
    if (mode !== 'edit') return
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        !(event.metaKey || event.ctrlKey) ||
        event.altKey ||
        event.shiftKey ||
        event.key.toLowerCase() !== 's'
      )
        return
      event.preventDefault()
      saveFromShortcut()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mode])
  const showForm = mode === 'edit' || hasScraped
  const safeSourceUrl = getSafeExternalUrl(form.sourceUrl)
  const safePreviewBaseUrl =
    getSafeExternalUrl(scrapedFinalUrl) ?? safeSourceUrl
  const previewDocument = useMemo(
    () => (scrapedHtml ? replaceScrapePreviewEmbeds(scrapedHtml) : ''),
    [scrapedHtml],
  )
  const previewHtml = previewDocument
    ? `${safePreviewBaseUrl ? `<base href="${escapeHtmlAttribute(safePreviewBaseUrl)}">\n` : ''}${previewDocument}`
    : ''
  const isPreviewVisible = Boolean(previewHtml) && showPreview
  // Editing without a page preview: photos, ownership and prices in a
  // column beside one spec card. Add mode and the preview keep their layout.
  const summaryLayout = mode === 'edit' && !isPreviewVisible
  const showPriceWatch = Boolean(
    mode === 'edit' && priceWatchKnifeId && priceWatchAvailable,
  )
  const sourceCard = (
    <Card size="sm">
      <CardContent className="space-y-3">
        <div className="space-y-1.5">
          <label
            htmlFor={`${editorId}-product-url`}
            className="text-[10px] xl:text-xs font-medium uppercase tracking-wider text-muted-foreground"
          >
            Product URL
          </label>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Link2 className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id={`${editorId}-product-url`}
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleScrape()}
                placeholder="https://retailer.com/..."
                className="pl-9"
              />
            </div>
            <Button
              onClick={handleScrape}
              disabled={isScraping || !url.trim()}
              size="sm"
            >
              {isScraping && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {isScraping ? 'Scraping' : 'Scrape'}
            </Button>
          </div>
        </div>

        {scrapeWarnings.length > 0 && (
          <div
            role="status"
            className="space-y-1 text-sm text-amber-700 dark:text-amber-400"
          >
            {scrapeWarnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
          </div>
        )}
        {screenshotWarning && (
          <p
            role="status"
            className="text-sm xl:text-base text-amber-700 dark:text-amber-400"
          >
            Webpage screenshot unavailable: {screenshotWarning}
          </p>
        )}
        {scrapeError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs xl:text-sm text-destructive"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{scrapeError}</span>
          </div>
        )}

        {mode === 'add' && !hasScraped && !scrapeError && !isScraping && (
          <p className="text-xs xl:text-sm text-muted-foreground">
            Paste a knife product page URL and hit Scrape. The app will pull the
            title, brand, images, and specs when available. You can edit
            everything before saving.
          </p>
        )}

        {mode === 'edit' && !hasScraped && !scrapeError && !isScraping && (
          <p className="text-xs xl:text-sm text-muted-foreground">
            Paste a product URL to load a preview of the source page. Existing
            fields are not changed.
          </p>
        )}

        {mode === 'edit' && hasScraped && lastScrapedProduct && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2">
            <span className="text-[10px] xl:text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Apply scraped data:
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => applyScrapedProduct(lastScrapedProduct)}
              title="Fill only empty fields with scraped values"
            >
              <Merge className="h-3.5 w-3.5" />
              Fill empty fields
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => applyOverwriteScraped(lastScrapedProduct)}
              title="Replace all fields with scraped values"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Overwrite all fields
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => applyScrapedImages(lastScrapedProduct)}
              title="Replace all images with scraped images"
            >
              <ImageIcon className="h-3.5 w-3.5" />
              Refill all images
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
  const saveButton = (
    <Button
      size="sm"
      onClick={handleSave}
      disabled={!canSave || isSaving}
      title={
        mode === 'edit' && saveShortcut ? `Save (${saveShortcut})` : undefined
      }
      aria-keyshortcuts={mode === 'edit' ? 'Meta+S Control+S' : undefined}
    >
      {isSaving ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <Check className="h-3.5 w-3.5" />
      )}
      {isSaving ? 'Saving' : mode === 'edit' ? 'Save Changes' : 'Save Item'}
      {mode === 'edit' && saveShortcut && !isSaving && (
        <kbd
          aria-hidden="true"
          className="ml-0.5 hidden rounded-[4px] border border-[color-mix(in_srgb,currentColor_45%,transparent)] px-1 font-sans text-[10px] leading-4 md:inline"
        >
          {saveShortcut}
        </kbd>
      )}
    </Button>
  )
  const togglePreview = (visible: boolean) => {
    setShowPreview(visible)
    requestAnimationFrame(() =>
      previewToggleRef.current?.focus({ preventScroll: true }),
    )
  }

  return (
    <div className="flex flex-col min-h-0 flex-1 w-full">
      <PageHeader
        title={title}
        description={description}
        breadcrumbs={breadcrumbs}
        sticky
        actions={
          <>
            {actions}
            {previewHtml && !showPreview && (
              <Button
                variant="outline"
                size="sm"
                ref={previewToggleRef}
                onClick={() => togglePreview(true)}
              >
                <Eye className="h-3.5 w-3.5" />
                Show preview
              </Button>
            )}
            {mode === 'edit' && (
              <span
                role="status"
                data-knife-save-status
                title={changedFields.join(', ') || undefined}
                className={cn(
                  'flex basis-full items-center gap-1.5 text-xs sm:basis-auto',
                  // Keep the live region announced without an empty gap.
                  changedFields.length === 0 && 'sr-only',
                )}
              >
                {changedFields.length > 0 && (
                  <>
                    <span
                      aria-hidden="true"
                      className="size-2 shrink-0 rounded-full bg-[var(--forge-accent,var(--primary))]"
                    />
                    <span className="font-medium text-foreground">
                      {changedFields.length} unsaved{' '}
                      {changedFields.length === 1 ? 'change' : 'changes'}
                    </span>
                    <span className="sr-only">
                      : {changedFields.join(', ')}
                    </span>
                  </>
                )}
              </span>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={handleCancel}
              disabled={isSaving}
            >
              Cancel
            </Button>
            {saveButton}
          </>
        }
      />

      {saveError && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs xl:text-sm text-destructive"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{saveError}</span>
        </div>
      )}

      <div className="space-y-6 flex-1 min-h-0 flex flex-col">
        {!summaryLayout && sourceCard}

        {showForm && (
          <ResizablePreviewLayout
            preview={
              isPreviewVisible && (
                <Card className="flex flex-col overflow-hidden h-full min-h-[32rem] lg:min-h-0">
                  <CardHeader className="border-b flex flex-row flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Eye className="h-3.5 w-3.5 text-muted-foreground" />
                      <CardTitle className="text-sm xl:text-base">
                        Scraped page preview
                      </CardTitle>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        ref={previewToggleRef}
                        onClick={() => togglePreview(false)}
                        title="Hide preview"
                        aria-label="Hide preview"
                      >
                        <EyeOff className="h-3.5 w-3.5" />
                      </Button>
                      {safeSourceUrl && (
                        <a
                          href={safeSourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1 text-[10px] xl:text-xs font-medium uppercase tracking-wider text-muted-foreground hover:text-foreground transition-colors"
                        >
                          Open
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent className="relative flex-1 min-h-0 p-0">
                    <iframe
                      title="Scraped page preview"
                      srcDoc={previewHtml}
                      sandbox=""
                      className="absolute inset-0 w-full h-full border-0 bg-white"
                    />
                  </CardContent>
                </Card>
              )
            }
          >
            <KnifeFormFields
              wideLayout={!isPreviewVisible}
              summaryLayout={summaryLayout}
              sourceSlot={summaryLayout ? sourceCard : undefined}
              summaryColumnWide={showPriceWatch && priceEditorOpen}
              showSold={mode === 'edit'}
              form={form}
              updateField={updateField}
              customFieldDefinitions={customFieldDefinitions}
              imageUrlInput={imageUrlInput}
              setImageUrlInput={setImageUrlInput}
              addImageUrl={addImageUrl}
              onImageFilesSelect={handleImageFilesSelect}
              selectedImages={selectedImages}
              toggleImageSelection={toggleImageSelection}
              selectAllImages={selectAllImages}
              deselectAllImages={deselectAllImages}
              removeImage={removeImage}
              imageActions={
                mode === 'edit' && screenshotKnife ? (
                  <WebpageScreenshotAction
                    knife={screenshotKnife}
                    onCaptured={handleScreenshotCaptured}
                  />
                ) : undefined
              }
              extraSections={
                !showPriceWatch ||
                !priceWatchKnifeId ? undefined : summaryLayout ? (
                  <SummaryCard
                    title="Price monitoring"
                    data-price-monitoring-card
                    badge={
                      <span className="rounded-full bg-[color:var(--bladevault-local)]/10 px-2 py-0.5 text-[10px] xl:text-xs font-medium text-[color-mix(in_srgb,var(--bladevault-local)_70%,var(--foreground))] dark:text-[color-mix(in_srgb,var(--bladevault-local)_50%,var(--foreground))]">
                        Saves right away
                      </span>
                    }
                    action={
                      priceEditorOpen ? (
                        <Button
                          variant="ghost"
                          size="xs"
                          aria-controls={priceEditorId}
                          onClick={() => setPriceEditorOpen(false)}
                        >
                          Collapse
                          <ChevronUp className="h-3 w-3" />
                        </Button>
                      ) : undefined
                    }
                    className={cn(
                      priceEditorOpen && 'border-ring/60 ring-3 ring-ring/15',
                    )}
                  >
                    <div id={priceEditorId}>
                      <PriceWatchEditor
                        knifeId={priceWatchKnifeId}
                        compact={!priceEditorOpen}
                        onUnavailable={() => setPriceWatchAvailable(false)}
                      />
                    </div>
                    {!priceEditorOpen && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="mt-3 w-full"
                        aria-expanded={false}
                        aria-controls={priceEditorId}
                        onClick={() => setPriceEditorOpen(true)}
                      >
                        Edit sources
                        <ChevronDown className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </SummaryCard>
                ) : (
                  <FormSection
                    title="Price monitoring"
                    description="Watch store prices for this knife. Changes in this section save right away."
                    className={!isPreviewVisible ? 'xl:col-span-2' : undefined}
                  >
                    <PriceWatchEditor
                      knifeId={priceWatchKnifeId}
                      onUnavailable={() => setPriceWatchAvailable(false)}
                    />
                  </FormSection>
                )
              }
            />
          </ResizablePreviewLayout>
        )}
      </div>
    </div>
  )
}
