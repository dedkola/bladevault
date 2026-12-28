'use client'

import {
  describeCollectionPurchases,
  describeCollectionValue,
  summarizeCollectionPurchases,
  summarizeCollectionTotal,
} from '@/lib/collection-value'
import { formatMoneyTotal } from '@/lib/lumen-collection'
import { formatKnifeCount } from '@/lib/knife-count'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { ArrowUpRight, Plus } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { useKnives } from '@/components/providers/knives-provider'
import { ForgeActivityMap } from '@/components/forge-activity-map'
import { useCare } from '@/components/providers/care-provider'
import { CarryLog, useCarryLogVisible } from '@/components/carry/carry-log'
import { CareStatusSummary } from '@/components/care-status-summary'
import {
  AchievementTrophyCase,
  useTrophyCaseVisible,
} from '@/components/achievement-trophy-case'
import { ACHIEVEMENTS_HREF } from '@/lib/achievements/messages'
import { readJsonResponse } from '@/lib/api-response'
import {
  createCollectionStats,
  formatStatsMeasurement,
  type CategoryStat,
  type MeasurementKey,
} from '@/lib/collection-stats'
import {
  getImageUrl,
  type Knife,
  type KnifeActivityEvent,
  type KnifeRemoval,
} from '@/lib/data'
import { groupKnifeFamilies } from '@/lib/knife-families'
import { buildCatalogueSeries } from '@/lib/modern-insights'
import { revealFocusedItem } from '@/lib/reveal-focused-item'
import { cn } from '@/lib/utils'
import styles from './modern-insights.module.css'

const number = new Intl.NumberFormat('en-US')
const MEASUREMENTS: { value: MeasurementKey; label: string }[] = [
  { value: 'bladeLength', label: 'Blade' },
  { value: 'overallLength', label: 'Overall' },
  { value: 'weight', label: 'Weight' },
  { value: 'bladeThickness', label: 'Thickness' },
]
const COLORS = [
  'var(--bv-chart-1)',
  'var(--bv-chart-2)',
  'var(--bv-chart-3)',
  'var(--bv-chart-4)',
  'var(--bv-chart-5)',
  'var(--bv-chart-6)',
]

function Panel({
  eyebrow,
  title,
  description,
  action,
  children,
  className,
}: {
  /** Small section label; shown only by themes that style it (Forge). */
  eyebrow?: string
  title: string
  description: string
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className={cn(styles.panel, className)}>
      <div className={styles.panelHeader}>
        <div>
          {eyebrow && <span data-insight-eyebrow>{eyebrow}</span>}
          <h2 id={id}>{title}</h2>
          <p>{description}</p>
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

function DetailLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={styles.detailLink}>
      {children}
      <ArrowUpRight size={13} aria-hidden="true" />
    </Link>
  )
}

function DualDimension({ value }: { value: string }) {
  const [primary, secondary] = value.split(' / ')
  const [amount, unit] = primary.split(' ')
  return (
    <span className={styles.dualMeasurement}>
      <span className={styles.primaryDimension}>
        {amount}
        <small> {unit}</small>
      </span>
      <span className={styles.secondaryDimension}>
        <span className="sr-only"> / </span>
        {secondary}
      </span>
    </span>
  )
}

function Metric({
  label,
  value,
  unit,
  detail,
  note,
  href,
}: {
  label: string
  value: ReactNode
  unit?: string
  detail: string
  /** A second line, shown when there is something to say. */
  note?: string
  href: string
}) {
  return (
    <div role="group" aria-label={label} className={styles.metric}>
      <Link href={href} className={styles.metricLabel}>
        {label}
        <ArrowUpRight size={12} aria-hidden="true" />
      </Link>
      <div className={styles.metricValue}>
        {value}
        {unit && <span> {unit}</span>}
      </div>
      <p>{detail}</p>
      {note && <p>{note}</p>}
    </div>
  )
}

// Stats combine case variants; include each stored spelling in the drilldown.
function categoryHref(
  category: CategoryStat,
  key: 'brand' | 'bladeMaterial',
  knivesById: Map<string, Knife>,
): string {
  const values = new Set<string>()
  for (const id of category.knifeIds) {
    const knife = knivesById.get(id)
    const value = key === 'brand' ? knife?.brand : knife?.specs.bladeMaterial
    if (value?.trim()) values.add(value)
  }
  const params = new URLSearchParams()
  for (const value of values) params.append(key, value)
  return `/collection?${params.toString()}`
}

function formatDate(value: string): string {
  const date = new Date(value)
  return Number.isFinite(date.getTime())
    ? date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    : 'Date not recorded'
}

function compactBinLabel(label: string): string {
  return label.includes(' / ')
    ? label
    : label.replace(/\.0(?=–|″|\s)/g, '').replace(/″|\s(?:oz|mm|in|g)/g, '')
}

type BarDatum = {
  key: string
  label: string
  count: number
  description: string
  highlighted: boolean
}

function Bars({
  label,
  data,
  selectedKey,
  onSelect,
  minBarWidth = 0,
}: {
  label: string
  data: BarDatum[]
  selectedKey?: string
  onSelect: (key: string) => void
  minBarWidth?: number
}) {
  const peak = Math.max(1, ...data.map((item) => item.count))
  return (
    <div
      className={styles.chartScroll}
      role="region"
      aria-label={`${label}; scroll to see all ranges`}
      tabIndex={0}
      onFocus={revealFocusedItem}
    >
      <div
        role="group"
        aria-label={label}
        className={styles.barChart}
        style={{
          gridTemplateColumns: `repeat(${data.length}, minmax(0, 1fr))`,
          minWidth: minBarWidth
            ? data.length * minBarWidth + (data.length - 1) * 12
            : undefined,
        }}
      >
        <span className={styles.chartGrid} aria-hidden="true" />
        {data.map((item) => (
          <button
            key={item.key}
            type="button"
            className={styles.barButton}
            aria-label={item.description}
            aria-pressed={selectedKey === item.key}
            title={item.description}
            onClick={() => onSelect(item.key)}
          >
            <span className={styles.barPlot} aria-hidden="true">
              <span
                className={cn(
                  styles.barColumn,
                  item.highlighted && styles.barHighlighted,
                )}
                style={{ height: `${(item.count / peak) * 100}%` }}
              >
                <span className={styles.barCount}>
                  {number.format(item.count)}
                </span>
              </span>
            </span>
            <span
              aria-hidden="true"
              className={cn(
                styles.barLabel,
                item.highlighted && styles.barLabelHighlighted,
              )}
            >
              {item.label}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

export function ModernInsights() {
  const {
    ownedKnives: knives,
    isLoading,
    themeStyle,
    dimensionUnit = 'in',
    collectionCurrency = 'USD',
  } = useKnives()
  const { reminders: careReminders } = useCare()
  const showTrophyCase = useTrophyCaseVisible()
  const showCarryLog = useCarryLogVisible()
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>()
  const [measurementKey, setMeasurementKey] =
    useState<MeasurementKey>('bladeLength')
  const [selectedBinLabel, setSelectedBinLabel] = useState<string>()
  // Every style that renders this page (all but Classic) shows the activity map.
  const showActivity = themeStyle !== 'classic'
  const [activity, setActivity] = useState<KnifeActivityEvent[]>()
  const [removals, setRemovals] = useState<KnifeRemoval[]>([])
  const stats = useMemo(
    () =>
      createCollectionStats(
        knives,
        'all',
        undefined,
        activity,
        dimensionUnit,
        removals,
      ),
    [knives, activity, dimensionUnit, removals],
  )

  useEffect(() => {
    if (!showActivity) return
    let cancelled = false
    async function loadActivity() {
      try {
        const response = await fetch('/api/activity', { cache: 'no-store' })
        const data = await readJsonResponse<{
          activity?: KnifeActivityEvent[]
          removals?: KnifeRemoval[]
        }>(response)
        if (!cancelled && response.ok && Array.isArray(data.activity)) {
          setActivity(data.activity)
          setRemovals(data.removals ?? [])
        }
      } catch {
        // Keep the additions-only fallback if activity history cannot load.
      }
    }
    void loadActivity()
    return () => {
      cancelled = true
    }
  }, [showActivity])
  const catalogue = useMemo(
    () => buildCatalogueSeries(knives, '12m', new Date()),
    [knives],
  )
  const families = useMemo(() => groupKnifeFamilies(knives), [knives])
  const knivesById = useMemo(
    () => new Map(knives.map((knife) => [knife.id, knife])),
    [knives],
  )
  const incomplete = new Set(
    stats.missingFields.flatMap((field) => field.knifeIds),
  ).size
  const steelCategories = stats.categories.bladeMaterial
  const steelKnown = steelCategories.reduce((sum, item) => sum + item.count, 0)
  const otherSteel = steelCategories
    .slice(5)
    .reduce((sum, item) => sum + item.count, 0)
  const steelSegments = [
    ...steelCategories.slice(0, 5).map((item, index) => ({
      name: item.name,
      count: item.count,
      color: COLORS[index],
      href: categoryHref(item, 'bladeMaterial', knivesById),
    })),
    ...(otherSteel
      ? [
          {
            name: 'Other steels',
            count: otherSteel,
            color: COLORS[5],
            href: '/insights/blade-steels',
          },
        ]
      : []),
    ...(stats.total > steelKnown
      ? [
          {
            name: 'Not recorded',
            count: stats.total - steelKnown,
            color: 'var(--bv-chart-track)',
            href: '/collection?bladeMaterial=__not_set__',
          },
        ]
      : []),
  ]
  const makers = stats.categories.brand
  const median = stats.measurements.bladeLength.median
  const medianText = formatStatsMeasurement(
    median,
    stats.measurements.bladeLength,
  )
  const [medianValue, ...medianUnits] = medianText.split(' ')
  const soldCount = knives.filter((knife) => knife.sold).length
  const value = useMemo(
    () => summarizeCollectionTotal(knives, collectionCurrency),
    [knives, collectionCurrency],
  )
  const purchases = useMemo(
    () => summarizeCollectionPurchases(knives, collectionCurrency),
    [knives, collectionCurrency],
  )
  const valueText = formatMoneyTotal(value.total, value.currency).value
  const currentMonth = catalogue.points.at(-1)!
  const selectedMonth =
    catalogue.points.find((point) => point.monthKey === selectedMonthKey) ??
    currentMonth
  const measurement = stats.measurements[measurementKey]
  const measurementText = formatStatsMeasurement(
    measurement.median,
    measurement,
  )
  const [measurementValue, ...measurementUnits] = measurementText.split(' ')
  const showBothDimensions =
    measurement.dimensionUnit === 'both' && measurement.median !== undefined
  const peakBin = measurement.bins.reduce((peak, bin) =>
    bin.count > peak.count ? bin : peak,
  )
  const selectedBin = measurement.bins.find(
    (bin) => bin.label === selectedBinLabel,
  )

  return (
    <div
      className={styles.root}
      data-modern-insights
      data-alloy-insights={themeStyle === 'alloy' || undefined}
    >
      {themeStyle === 'alloy' && (
        <h1 className="sr-only">Collection Insights</h1>
      )}
      {isLoading ? (
        <div
          className={styles.loading}
          role="status"
          aria-label="Loading collection insights"
        >
          <div />
          <div />
          <div />
          <span className="sr-only">Loading collection insights</span>
        </div>
      ) : stats.total === 0 ? (
        <section className={styles.empty}>
          <div className={styles.emptyArt} aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
            <span />
          </div>
          <h2>Your collection starts here</h2>
          <p>
            Add a knife to see your makers, materials and measurements take
            shape.
          </p>
          <Link href="/add" className={buttonVariants({ size: 'sm' })}>
            <Plus size={15} /> Add your first knife
          </Link>
        </section>
      ) : (
        <>
          <div className={styles.metrics}>
            <Metric
              label="Total value"
              value={valueText}
              unit={value.currency}
              detail={describeCollectionValue(value)}
              note={describeCollectionPurchases(purchases)}
              href="/collection"
            />
            <Metric
              label="Catalogued knives"
              value={number.format(stats.total)}
              detail={`${stats.pinnedCount} pinned${soldCount ? ` · ${soldCount} marked sold` : ' in your collection'}`}
              href="/insights/library"
            />
            <Metric
              label="Makers"
              value={makers.length}
              detail={`${number.format(families.length)} model families`}
              href="/insights/makers"
            />
            <Metric
              label="Median blade"
              value={
                dimensionUnit === 'both' && median !== undefined ? (
                  <DualDimension value={medianText} />
                ) : (
                  medianValue
                )
              }
              unit={
                dimensionUnit === 'both' ? undefined : medianUnits.join(' ')
              }
              detail={`${stats.measurements.bladeLength.knownCount} readable measurements`}
              href="/insights/measurements?tab=bladeLength"
            />
            <Metric
              label="Field coverage"
              value={`${stats.completeness}%`}
              detail={`${incomplete} ${incomplete === 1 ? 'record has' : 'records have'} missing fields`}
              href="/insights/completeness"
            />
          </div>
          <div className={styles.grid}>
            {showActivity && (
              <Panel
                eyebrow="Activity"
                title="Collection activity"
                description="Additions, edits, maintenance and removals over the last 52 weeks."
                action={
                  <DetailLink href="/insights/activity">Details</DetailLink>
                }
              >
                <ForgeActivityMap stats={stats} knivesById={knivesById} />
              </Panel>
            )}

            {showCarryLog && (
              <Panel
                eyebrow="Carry"
                title="Carry log"
                description="What was in your pocket over the last five weeks."
                action={<DetailLink href="/carry">Details</DetailLink>}
              >
                <div className={styles.careBody}>
                  <CarryLog summary />
                </div>
              </Panel>
            )}

            {careReminders.enabled && (
              <Panel
                eyebrow="Maintenance"
                title="Care status"
                description="Knives due for sharpening, cleaning or lubrication."
                action={<DetailLink href="/maintenance">Details</DetailLink>}
              >
                <div className={styles.careBody}>
                  <CareStatusSummary />
                </div>
              </Panel>
            )}

            {showTrophyCase && (
              <Panel
                eyebrow="Achievements"
                title="Trophy case"
                description="Your rank, latest badges and the ones closest to unlocking."
                action={
                  <DetailLink href={ACHIEVEMENTS_HREF}>
                    All achievements
                  </DetailLink>
                }
              >
                <div className={styles.careBody}>
                  <AchievementTrophyCase />
                </div>
              </Panel>
            )}

            <Panel
              eyebrow="Library"
              title="Collection additions"
              description="A month-by-month view of your catalogue."
              className={styles.growth}
            >
              <div className={styles.chartSummary}>
                <div>
                  <strong className={styles.chartValue}>
                    +{number.format(catalogue.addedInRange)}
                  </strong>
                  <p>added in the last 12 months</p>
                </div>
                <div className={styles.summaryAside}>
                  <strong>
                    {(
                      catalogue.addedInRange / catalogue.points.length
                    ).toLocaleString('en-US', {
                      maximumFractionDigits: 1,
                    })}{' '}
                    per month
                  </strong>
                  <p>average over this period</p>
                </div>
              </div>
              {catalogue.datedCount > 0 ? (
                <>
                  <Bars
                    label="Monthly catalogue additions"
                    data={catalogue.points.map((point) => ({
                      key: point.monthKey,
                      label:
                        catalogue.points.length > 6
                          ? point.label
                          : point.label.split(' ')[0],
                      count: point.added,
                      description: `${point.label}: ${formatKnifeCount(point.added, number.format(point.added))} added`,
                      highlighted: point.monthKey === currentMonth.monthKey,
                    }))}
                    selectedKey={selectedMonthKey}
                    onSelect={setSelectedMonthKey}
                    minBarWidth={catalogue.points.length > 6 ? 46 : 0}
                  />
                  <div className={styles.chartContext}>
                    <span aria-live="polite">
                      {selectedMonth.label}:{' '}
                      {number.format(selectedMonth.added)} additions
                    </span>
                    <span className={styles.currentMonth}>
                      Current month · in progress
                    </span>
                  </div>
                  <details className={styles.chartData}>
                    <summary>View monthly data</summary>
                    <table>
                      <caption className="sr-only">
                        Monthly additions and cumulative catalogue totals
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col">Month</th>
                          <th scope="col">Added</th>
                          <th scope="col">Catalogue total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {catalogue.points.map((point) => (
                          <tr key={point.monthKey}>
                            <th scope="row">{point.label}</th>
                            <td>{number.format(point.added)}</td>
                            <td>{number.format(point.total)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </details>
                </>
              ) : (
                <p className={styles.chartEmpty}>
                  No valid catalogue dates to plot yet.
                </p>
              )}
              <div className={styles.panelFoot}>
                <span>
                  {catalogue.excludedCount
                    ? `${catalogue.excludedCount} invalid or future dates excluded.`
                    : 'By date added · includes records marked sold'}
                </span>
                <span>
                  {catalogue.points[0].label} – {currentMonth.label}
                </span>
                <DetailLink href="/insights/recent">View additions</DetailLink>
              </div>
            </Panel>

            <Panel
              eyebrow="Health"
              title="Catalogue coverage"
              description="A little detail makes a better catalogue."
              className={styles.coverage}
            >
              <div className={styles.coverageSummary}>
                <div className={styles.coverageRing}>
                  <svg viewBox="0 0 100 100" aria-hidden="true">
                    <circle
                      cx="50"
                      cy="50"
                      r="42"
                      className={styles.ringTrack}
                    />
                    <circle
                      cx="50"
                      cy="50"
                      r="42"
                      pathLength="100"
                      strokeDasharray={`${stats.completeness} 100`}
                      className={styles.ringValue}
                    />
                  </svg>
                  <strong>
                    {stats.completeness}
                    <span>%</span>
                  </strong>
                </div>
                <div>
                  <strong>Core details filled</strong>
                  <p>Filled values across 10 core fields.</p>
                </div>
              </div>
              {stats.missingFields.length ? (
                <div className={styles.missingFields}>
                  <span className={styles.eyebrow}>Where to fill the gaps</span>
                  {stats.missingFields.slice(0, 3).map((field) => (
                    <Link
                      key={field.key}
                      href={`/collection?${field.key}=__not_set__`}
                    >
                      <span>{field.label}</span>
                      <span>
                        {field.count} missing{' '}
                        <ArrowUpRight size={12} aria-hidden="true" />
                      </span>
                    </Link>
                  ))}
                </div>
              ) : (
                <p className={styles.complete}>
                  All 10 core fields are filled across your catalogue.
                </p>
              )}
              <div className={styles.panelFoot}>
                <span>Coverage measures presence, not accuracy.</span>
                <DetailLink href="/insights/completeness">
                  Review fields
                </DetailLink>
              </div>
            </Panel>

            <Panel
              eyebrow="Brands"
              title="Maker mix"
              description={`${makers.length} makers across your catalogue.`}
              className={styles.makers}
            >
              {makers.length ? (
                <div className={styles.makerList}>
                  {makers.slice(0, 6).map((maker, index) => (
                    <Link
                      key={maker.name}
                      href={categoryHref(maker, 'brand', knivesById)}
                      className={styles.makerRow}
                    >
                      <span className={styles.makerRank}>
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <span className={styles.makerBody}>
                        <span className={styles.makerMeta}>
                          <span>{maker.name}</span>
                          <span>
                            <strong>{maker.count}</strong>
                            <small>{maker.percent}%</small>
                          </span>
                        </span>
                        <span className={styles.makerTrack}>
                          <span
                            style={{
                              width: `${(maker.count / stats.total) * 100}%`,
                            }}
                          />
                        </span>
                      </span>
                    </Link>
                  ))}
                </div>
              ) : (
                <p className={styles.chartEmpty}>No makers recorded yet.</p>
              )}
              <div className={styles.panelFoot}>
                <span>Share of all knives</span>
                <DetailLink href="/insights/makers">All makers</DetailLink>
              </div>
            </Panel>

            <Panel
              eyebrow="Dimensions"
              title="Measurement distribution"
              description="See the sizes and weights you collect most."
              className={styles.carry}
              action={
                <div
                  className={styles.range}
                  role="group"
                  aria-label="Measurement"
                >
                  {MEASUREMENTS.map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      aria-pressed={measurementKey === item.value}
                      onClick={() => {
                        setMeasurementKey(item.value)
                        setSelectedBinLabel(undefined)
                      }}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              }
            >
              <div
                className={cn(
                  styles.chartSummary,
                  showBothDimensions && styles.dualSummary,
                )}
              >
                <div>
                  <strong className={styles.chartValue}>
                    {showBothDimensions ? (
                      <DualDimension value={measurementText} />
                    ) : (
                      <>
                        {measurementValue}
                        <small> {measurementUnits.join(' ')}</small>
                      </>
                    )}
                  </strong>
                  <p>median {measurement.label.toLowerCase()}</p>
                </div>
                {peakBin.count > 0 && (
                  <div className={styles.summaryAside}>
                    <strong>
                      {measurement.dimensionUnit === 'both'
                        ? peakBin.label.split(' / ').map((part, index) => (
                            <span className={styles.rangeDimension} key={part}>
                              {index > 0 && (
                                <span className="sr-only"> / </span>
                              )}
                              {part}
                            </span>
                          ))
                        : peakBin.label}
                    </strong>
                    <p>
                      most common ·{' '}
                      {formatKnifeCount(
                        peakBin.count,
                        number.format(peakBin.count),
                      )}
                    </p>
                  </div>
                )}
              </div>
              {measurement.knownCount > 0 ? (
                <Bars
                  label={`${measurement.label} distribution`}
                  data={measurement.bins.map((bin) => ({
                    key: bin.label,
                    label: compactBinLabel(bin.label),
                    count: bin.count,
                    description: `${bin.label}: ${formatKnifeCount(bin.count, number.format(bin.count))}, ${Math.round((bin.count / measurement.knownCount) * 100)}% of measured`,
                    highlighted: bin.count === peakBin.count,
                  }))}
                  selectedKey={selectedBinLabel}
                  onSelect={setSelectedBinLabel}
                  minBarWidth={measurement.dimensionUnit === 'both' ? 110 : 44}
                />
              ) : (
                <div className={styles.chartEmpty}>
                  <p>
                    No readable {measurement.label.toLowerCase()} measurements
                    yet.
                  </p>
                  <DetailLink href="/insights/completeness">
                    Find missing measurements
                  </DetailLink>
                </div>
              )}
              <div className={styles.chartContext}>
                <span>
                  {number.format(measurement.knownCount)} measured ·{' '}
                  {number.format(measurement.missingCount)} missing
                  {measurement.uninterpretableCount > 0 &&
                    ` · ${number.format(measurement.uninterpretableCount)} unreadable`}
                </span>
                <span aria-live="polite">
                  {selectedBin && measurement.knownCount > 0
                    ? `${selectedBin.label} · ${formatKnifeCount(selectedBin.count, number.format(selectedBin.count))} · ${Math.round((selectedBin.count / measurement.knownCount) * 100)}%`
                    : 'Select a range to see its share'}
                </span>
              </div>
              {measurement.knownCount > 0 && (
                <details className={styles.chartData}>
                  <summary>View distribution data</summary>
                  <table>
                    <caption className="sr-only">
                      {measurement.label} distribution. Lower bounds inclusive,
                      upper bounds exclusive.
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Range</th>
                        <th scope="col">Knives</th>
                        <th scope="col">Share of measured</th>
                      </tr>
                    </thead>
                    <tbody>
                      {measurement.bins.map((bin) => (
                        <tr key={bin.label}>
                          <th scope="row">{bin.label}</th>
                          <td>{number.format(bin.count)}</td>
                          <td>
                            {Math.round(
                              (bin.count / measurement.knownCount) * 100,
                            )}
                            %
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              )}
              <div className={styles.panelFoot}>
                <span>
                  Recorded range:{' '}
                  {formatStatsMeasurement(measurement.min, measurement)}–
                  {formatStatsMeasurement(measurement.max, measurement)}
                </span>
                <DetailLink
                  href={`/insights/measurements?tab=${measurementKey}`}
                >
                  Explore measurements
                </DetailLink>
              </div>
            </Panel>

            <Panel
              eyebrow="Materials"
              title="Steel mix"
              description="The materials behind your collection."
              className={styles.steels}
              action={
                <span className={styles.sampleBadge}>
                  {steelCategories.length} steels recorded
                </span>
              }
            >
              {steelCategories[0] && (
                <div className={styles.steelLead}>
                  <div>
                    <strong>{steelCategories[0].name}</strong>
                    <span>Leading recorded steel</span>
                  </div>
                  <div>
                    <strong>
                      {steelCategories[0].percent}
                      <small>%</small>
                    </strong>
                    <span>of all knives</span>
                  </div>
                </div>
              )}
              <div className={styles.steelBand} aria-hidden="true">
                {steelSegments.map((item) => (
                  <span
                    key={item.name}
                    style={{ flex: item.count, background: item.color }}
                  />
                ))}
              </div>
              <div className={styles.steelLegend}>
                {steelSegments.map((item) => (
                  <Link key={item.name} href={item.href}>
                    <span
                      className={styles.swatch}
                      style={{ background: item.color }}
                    />
                    <span>{item.name}</span>
                    <strong>{item.count}</strong>
                    <small>
                      {Math.round((item.count / stats.total) * 100)}%
                    </small>
                  </Link>
                ))}
              </div>
              <div className={styles.panelFoot}>
                <span>
                  Every knife included · missing steel shown separately
                </span>
                <DetailLink href="/insights/blade-steels">
                  All steels
                </DetailLink>
              </div>
            </Panel>

            <Panel
              eyebrow="Latest"
              title="Recent additions"
              description="The latest knives in your catalogue."
              className={styles.recent}
            >
              <div className={styles.recentList}>
                {stats.recent.map((knife) => (
                  <Link
                    key={knife.id}
                    href={`/collection/${encodeURIComponent(knife.id)}`}
                    className={styles.recentRow}
                  >
                    <span className={styles.thumbnail}>
                      {knife.images[0] ? (
                        <Image
                          src={getImageUrl(knife.images[0])}
                          alt=""
                          fill
                          sizes="44px"
                          className="object-contain"
                        />
                      ) : (
                        <span aria-hidden="true">—</span>
                      )}
                    </span>
                    <span className={styles.recentIdentity}>
                      <strong>{knife.name}</strong>
                      <span>{knife.brand || 'Maker not recorded'}</span>
                    </span>
                    <time
                      dateTime={
                        Number.isFinite(Date.parse(knife.addedAt))
                          ? knife.addedAt
                          : undefined
                      }
                    >
                      {formatDate(knife.addedAt)}
                    </time>
                  </Link>
                ))}
              </div>
              <div className={styles.panelFoot}>
                <DetailLink href="/insights/recent">All additions</DetailLink>
              </div>
            </Panel>
          </div>
        </>
      )}
    </div>
  )
}
