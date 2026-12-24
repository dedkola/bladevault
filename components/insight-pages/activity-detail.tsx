'use client'

import { formatActivityCounts } from '@/lib/activity-format'
import { formatKnifeCount } from '@/lib/knife-count'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { useKnives } from '@/components/providers/knives-provider'
import { ForgeActivityMap } from '@/components/forge-activity-map'
import { ForgeActivityDetail } from '@/components/insight-pages/forge-activity-detail'
import {
  InsightMetrics,
  InsightPanel,
  InsightRecordPreview,
  type InsightSelection,
} from '@/components/insight-pages/detail-primitives'
import { readJsonResponse } from '@/lib/api-response'
import { getHourCycle } from '@/lib/time-format'
import { createCollectionStats } from '@/lib/collection-stats'
import { knifeRemovalHref } from '@/lib/knife-removals'
import type { KnifeActivityEvent, KnifeRemoval } from '@/lib/data'

const EVENT_LABELS: Record<KnifeActivityEvent['type'], string> = {
  created: 'Added',
  updated: 'Edited',
  maintained: 'Maintained',
}

export function ActivityDetail() {
  const { ownedKnives: knives, themeStyle, timeFormat } = useKnives(),
    [recordedActivity, setRecordedActivity] = useState<KnifeActivityEvent[]>(),
    [removals, setRemovals] = useState<KnifeRemoval[]>([]),
    [failed, setFailed] = useState(false),
    [now] = useState(() => new Date()),
    [selection, setSelection] = useState<InsightSelection | null>(null)
  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const response = await fetch('/api/activity', { cache: 'no-store' })
        const data = await readJsonResponse<{
          activity?: KnifeActivityEvent[]
          removals?: KnifeRemoval[]
        }>(response)
        if (!response.ok || !Array.isArray(data.activity))
          throw new Error('Activity unavailable')
        if (!cancelled) {
          setRecordedActivity(data.activity)
          setRemovals(data.removals ?? [])
        }
      } catch {
        if (!cancelled) setFailed(true)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [])
  const stats = useMemo(
    () =>
      createCollectionStats(
        knives,
        'all',
        now,
        recordedActivity,
        undefined,
        removals,
      ),
    [knives, now, recordedActivity, removals],
  )
  const byId = useMemo(
    () => new Map(knives.map((knife) => [knife.id, knife])),
    [knives],
  )
  const active = [...stats.activity].filter((day) => day.count).reverse()
  const events = useMemo(
    () =>
      recordedActivity
        ? [...recordedActivity]
            .filter((event) => byId.has(event.knifeId))
            .sort(
              (a, b) =>
                new Date(b.occurredAt).getTime() -
                new Date(a.occurredAt).getTime(),
            )
        : undefined,
    [recordedActivity, byId],
  )
  // Everything recorded, deleted knives included, newest first.
  const history = useMemo(
    () =>
      events
        ? [
            ...events.map((event, index) => ({
              key: `${event.knifeId}-${event.occurredAt}-${event.type}-${index}`,
              occurredAt: event.occurredAt,
              knife: byId.get(event.knifeId)!,
              href: `/collection/${encodeURIComponent(event.knifeId)}`,
              label: EVENT_LABELS[event.type],
              gone: false,
              dateOnly: false,
            })),
            ...removals.flatMap((removal) => {
              const href = knifeRemovalHref(removal)
              return [
                {
                  key: `removed-${removal.id}`,
                  occurredAt: removal.occurredAt,
                  knife: removal,
                  href,
                  label: 'Removed',
                  gone: false,
                  dateOnly: false,
                },
                ...removal.activity.map((event, index) => ({
                  key: `removed-${removal.id}-${index}`,
                  occurredAt: event.occurredAt,
                  knife: removal,
                  href,
                  label: EVENT_LABELS[event.type],
                  gone: true,
                  dateOnly: event.dateOnly ?? false,
                })),
              ]
            }),
          ].sort(
            (a, b) =>
              new Date(b.occurredAt).getTime() -
              new Date(a.occurredAt).getTime(),
          )
        : undefined,
    [events, removals, byId],
  )
  const date = (value: Date | string) =>
    new Date(value).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })
  const failedNotice = failed && (
    <p role="status" className="mb-4 text-sm text-muted-foreground">
      Recorded activity unavailable. Showing additions from collection records.
      Reload to try again.
    </p>
  )
  return (
    <div className="id-activity">
      {themeStyle !== 'classic' ? (
        <>
          {failedNotice}
          <ForgeActivityDetail
            stats={stats}
            events={events}
            removals={removals}
            knivesById={byId}
            onSelect={setSelection}
            timeFormat={timeFormat}
          />
        </>
      ) : (
        <>
          <InsightMetrics
            items={[
              {
                value: stats.additionsInActivityRange,
                label: 'Additions',
                helper: 'Knives added in the last 52 weeks',
              },
              {
                value: stats.editsInActivityRange,
                label: 'Edited knives',
                helper: 'Daily unique edited records, summed',
              },
              {
                value: stats.maintainedKnivesInActivityRange,
                label: 'Maintained knives',
                helper: 'Daily unique maintained records, summed',
              },
              {
                value: stats.removalsInActivityRange,
                label: 'Removed knives',
                helper: 'Knives deleted in the last 52 weeks',
              },
            ]}
          />
          {failedNotice}
          <InsightPanel
            title="Activity calendar"
            description="Pick a day or month to see what changed."
          >
            <ForgeActivityMap stats={stats} knivesById={byId} />
          </InsightPanel>
        </>
      )}
      <div className="id-grid id-two id-bottom">
        <InsightPanel
          title="Active days"
          description={`${active.length} days · select a date to inspect matching knives`}
        >
          <div className="id-scroll">
            {active.length ? (
              active.map((day) => (
                <div className="id-activity-day" key={day.dateKey}>
                  <button
                    type="button"
                    // A day with only deleted knives has no records to open.
                    disabled={!day.knifeIds.length}
                    onClick={() =>
                      setSelection({
                        title: `${date(day.date)} · activity`,
                        knifeIds: day.knifeIds,
                      })
                    }
                  >
                    <strong>{date(day.date)}</strong>
                    <span>
                      {formatKnifeCount(day.count)}
                      {day.knifeIds.length > 0 && ' ›'}
                    </span>
                  </button>
                  <p>
                    {formatActivityCounts(
                      day.addedCount,
                      day.editedCount,
                      day.maintainedCount,
                      day.removedCount,
                    )}
                  </p>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">
                No activity in the last 52 weeks
              </p>
            )}
          </div>
        </InsightPanel>
        <InsightPanel
          title="Recorded events"
          description={
            history
              ? `${history.length} events · newest first`
              : 'Original activity history'
          }
        >
          <div className="id-scroll">
            {history?.length ? (
              history.map((entry) => {
                const row = (
                  <>
                    <strong>
                      {[entry.knife.brand, entry.knife.name]
                        .filter(Boolean)
                        .join(' · ')}
                    </strong>
                    <span className="id-pill">{entry.label}</span>
                  </>
                )
                return (
                  <div className="id-activity-day" key={entry.key}>
                    {entry.href ? (
                      <Link href={entry.href} className="id-event-row">
                        {row}
                      </Link>
                    ) : (
                      <div className="id-event-row" data-removed>
                        {row}
                      </div>
                    )}
                    <p>
                      <time dateTime={entry.occurredAt}>
                        {entry.dateOnly
                          ? new Date(entry.occurredAt).toLocaleDateString()
                          : new Date(entry.occurredAt).toLocaleString(
                              undefined,
                              { hourCycle: getHourCycle(timeFormat) },
                            )}
                      </time>
                      {entry.gone && ' · Removed since'}
                    </p>
                  </div>
                )
              })
            ) : (
              <p className="text-sm text-muted-foreground">
                {failed
                  ? 'Recorded history unavailable.'
                  : history
                    ? 'No recorded events.'
                    : 'Loading recorded history…'}
              </p>
            )}
          </div>
        </InsightPanel>
      </div>
      <InsightRecordPreview
        selection={selection}
        onClose={() => setSelection(null)}
      />
    </div>
  )
}
