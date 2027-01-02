'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { Popover } from '@base-ui/react/popover'
import { ChevronDown, Pause, Settings } from 'lucide-react'
import { useKnives } from '@/components/providers/knives-provider'
import { Button, buttonVariants } from '@/components/ui/button'
import type { MonitoredSource } from '@/lib/price-monitor/insights'
import { savePriceMonitoring } from '@/lib/save-price-monitoring'
import { hasAgentActivity, type AgentState } from './agent-panel'
import { relativeTime, storeLabel } from './price-format'
import {
  checksPerDay,
  checkStatus,
  dayIn,
  gapLabel,
  shortDay,
  type CheckStatus,
  type DayChecks,
  type StatusQueue,
} from './price-highlights-model'
import { needsAttention } from './price-table-model'
import styles from './price-highlights.module.css'

const DAYS_SHOWN = 14
const DAILY_REFRESH_MS = 10 * 60_000
const SETTINGS_HREF = '/settings?tab=prices'

type DailyChecks = { day: string; checks: number }[]

/** Checks per store and day for the small chart; null until they load. */
function useDailyChecks(): DailyChecks | null {
  const [daily, setDaily] = useState<DailyChecks | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const response = await fetch(
          `/api/prices/activity?days=${DAYS_SHOWN}`,
          { cache: 'no-store', signal: controller.signal },
        )
        if (!response.ok) return
        const data = (await response.json()) as { daily?: DailyChecks }
        if (data.daily && !controller.signal.aborted) setDaily(data.daily)
      } catch {
        // The chart is optional; the status works without it.
      }
    }
    void load()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load()
    }, DAILY_REFRESH_MS)
    return () => {
      controller.abort()
      clearInterval(timer)
    }
  }, [])
  return daily
}

const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`

/** The status in one line: what is going on, then the number behind it. */
function statusText(
  status: CheckStatus,
  lastPrice: string | null,
): { title: string; detail: React.ReactNode } {
  const done = `${status.done} of ${status.knives}`
  // The word leaves on a phone, where the line is short.
  const knives = <span className={styles.wide}> knives</span>
  switch (status.kind) {
    case 'off':
      return {
        title: 'Price checks are off',
        detail: lastPrice ? `last price ${lastPrice}` : 'no price read yet',
      }
    case 'nothing':
      return { title: 'No knife is monitored', detail: null }
    case 'all':
      return {
        title: 'Checking every knife now',
        detail: (
          <>
            {done}
            {knives}
          </>
        ),
      }
    case 'waiting':
      return {
        title: 'Waiting for the next check',
        detail: lastPrice ? `last price ${lastPrice}` : 'no price read yet',
      }
    case 'attention':
      return {
        title: `${plural(status.pages, 'store page needs', 'store pages need')} you`,
        detail: 'the rest is running',
      }
    case 'catching-up':
      return {
        title: `Catching up after ${plural(status.daysOff, 'day', 'days')} off`,
        detail: (
          <>
            {done}
            {knives} so far
          </>
        ),
      }
    case 'unknown':
      return {
        title: 'Price checks',
        detail: (
          <>
            {done}
            <span className={styles.wide}> knives in 24 h</span>
          </>
        ),
      }
    case 'running':
      return {
        title: 'Price checks are running',
        detail: (
          <>
            {done}
            <span className={styles.wide}> knives in 24 h</span>
          </>
        ),
      }
  }
}

/** One plain sentence or two for the popup. */
function statusNote(
  status: CheckStatus,
  lastPrice: string | null,
  gap: string | null,
): string {
  const last = lastPrice
    ? `Last price read ${lastPrice}.`
    : 'No price has been read yet.'
  switch (status.kind) {
    case 'off':
      return 'Prices stay as they were until you turn the checks on.'
    case 'nothing':
      return status.scope === 'wishlist'
        ? 'Only Wishlist knives are checked, and your Wishlist is empty.'
        : status.scope === 'selected'
          ? 'Only Wishlist and selected knives are checked, and there are none.'
          : 'Add a price and a product link to a knife to have it checked.'
    case 'all':
      return `${last} Each store is asked at its own pace, so this takes a while.`
    case 'waiting':
      return `${last} Checks run only while BladeVault is on, and go on by themselves.`
    case 'attention':
      return `${last} These pages could not be read without your help.`
    case 'catching-up':
      return `No checks on ${gap ?? 'some days'}. They run only while BladeVault is on.`
    case 'unknown':
    case 'running':
      return last
  }
}

/** "Works by itself, 22 actions today". */
function supervisorText(state: AgentState, now: number): string {
  if (state.mode === 'off') return 'Off'
  const today = new Date(now).toDateString()
  const runs = state.runs.filter(
    (run) => new Date(run.startedAt).toDateString() === today,
  )
  if (runs[0] && !runs[0].ok) return 'Last run failed'
  const act = state.mode === 'act'
  const actions = runs.reduce(
    (sum, run) =>
      sum +
      run.actions.filter(
        (action) => action.status === (act ? 'applied' : 'proposed'),
      ).length,
    0,
  )
  // Only the latest runs are loaded: when all are from today, there may be
  // more.
  const more = runs.length > 0 && runs.length === state.runs.length ? '+' : ''
  const count = `${actions}${actions ? more : ''}`
  return act
    ? `Works by itself, ${count} ${actions === 1 && !more ? 'action' : 'actions'} today`
    : `Only suggests, ${count} today`
}

/** Checks per day as small bars; a day without any is hatched. */
function DayBars({ days }: { days: DayChecks[] }) {
  const peak = Math.max(1, ...days.map((day) => day.checks))
  const gaps = days.filter((day) => day.gap)
  return (
    <span
      className={styles.bars}
      role="img"
      aria-label={`Checks per day, last ${days.length} days. ${
        gaps.length
          ? `None on ${gaps.map((day) => shortDay(day.day)).join(', ')}.`
          : 'No day was missed.'
      }`}
    >
      {days.map((day, index) => (
        <i
          key={day.day}
          data-gap={day.gap || undefined}
          data-today={index === days.length - 1 || undefined}
          title={`${shortDay(day.day)}: ${
            day.checks ? plural(day.checks, 'check', 'checks') : 'no checks'
          }`}
          style={
            day.gap ? undefined : { height: `${(day.checks / peak) * 100}%` }
          }
        />
      ))}
    </span>
  )
}

const TONE: Record<CheckStatus['kind'], 'ok' | 'warn' | 'bad' | 'idle'> = {
  running: 'ok',
  all: 'ok',
  'catching-up': 'warn',
  waiting: 'warn',
  attention: 'bad',
  off: 'idle',
  nothing: 'idle',
  unknown: 'idle',
}

/**
 * Whether prices are being checked, in one line, with the days behind it.
 * The line opens a popup with the details and Pause.
 */
export function CheckStatusStrip({
  sources,
  queue,
  lastPriceAt,
  slowStores,
  agent,
  now,
  onShowAttention,
  onOpenLog,
}: {
  sources: MonitoredSource[]
  queue: (StatusQueue & { timeZone?: string }) | null
  lastPriceAt: string | null
  /** Stores too slow to check every link in time. */
  slowStores: readonly {
    laneKey: string
    links: number
    cycleHours: number
  }[]
  agent: AgentState | null
  now: number
  onShowAttention: () => void
  onOpenLog: () => void
}) {
  const { showFeedback } = useKnives()
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  /** Read out after the user pauses the checks or turns them on. */
  const [announcement, setAnnouncement] = useState('')
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popupRef = useRef<HTMLDivElement>(null)
  const openingLog = useRef(false)
  const daily = useDailyChecks()

  const timeZone =
    queue?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  const oldest = sources.reduce<string | null>(
    (first, { lastCheckedAt }) =>
      lastCheckedAt && (!first || lastCheckedAt < first)
        ? lastCheckedAt
        : first,
    null,
  )
  const days = daily
    ? checksPerDay(daily, {
        today: dayIn(now, timeZone),
        firstDay: oldest ? dayIn(Date.parse(oldest), timeZone) : null,
        count: DAYS_SHOWN,
      })
    : []
  const status = checkStatus({
    sources,
    queue,
    days,
    attention: sources.filter(needsAttention).length,
    now,
  })
  const lastPrice = lastPriceAt ? relativeTime(lastPriceAt, now) : null
  const gap = gapLabel(days)
  const { title, detail } = statusText(status, lastPrice)
  const slowest = [...slowStores].sort((a, b) => b.cycleHours - a.cycleHours)[0]
  const slowestChecks = queue?.lanes.find(
    (lane) => lane.laneKey === slowest?.laneKey,
  )?.last24h.checks

  const setEnabled = async (enabled: boolean) => {
    const failure = enabled
      ? 'Could not turn price checks on.'
      : 'Could not pause price checks.'
    setSaving(true)
    try {
      await savePriceMonitoring({ enabled }, failure)
      setAnnouncement(`Price checks are ${enabled ? 'on' : 'off'}.`)
      return true
    } catch (error) {
      showFeedback(error instanceof Error ? error.message : failure, 'error')
      return false
    } finally {
      setSaving(false)
    }
  }
  // Gone once the checks are on, so focus goes back to the status.
  const turnOn = async () => {
    if (await setEnabled(true)) triggerRef.current?.focus()
  }

  return (
    <div className={styles.strip} data-check-status={status.kind}>
      <div className={styles.status}>
        <Popover.Root
          open={open}
          onOpenChange={(next) => {
            openingLog.current = false
            setOpen(next)
          }}
        >
          <Popover.Trigger ref={triggerRef} className={styles.statusButton}>
            <span
              className={styles.dot}
              data-tone={TONE[status.kind]}
              aria-hidden="true"
            />
            <span>
              <b>{title}</b>
              {detail ? <> · {detail}</> : null}
            </span>
            <ChevronDown aria-hidden="true" />
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Positioner
              side="bottom"
              align="start"
              sideOffset={6}
              collisionPadding={12}
              className="z-50"
            >
              <Popover.Popup
                ref={popupRef}
                // Not Pause, the first button: a second Enter would stop checks.
                initialFocus={popupRef}
                className={styles.popup}
                finalFocus={() => !openingLog.current}
              >
                <div>
                  <Popover.Title className={styles.popupTitle}>
                    {title}
                  </Popover.Title>
                  <Popover.Description className={styles.muted}>
                    {statusNote(status, lastPrice, gap)}
                  </Popover.Description>
                </div>
                {days.length ? (
                  <div className={styles.popupDays}>
                    <DayBars days={days} />
                    <span className={styles.captions}>
                      <span>{shortDay(days[0].day)}</span>
                      {gap ? <span>none on {gap}</span> : null}
                      <span>Today</span>
                    </span>
                  </div>
                ) : null}
                <dl className={styles.facts}>
                  {status.kind === 'nothing' ? null : (
                    <div>
                      <dt>
                        {status.kind === 'all'
                          ? 'Knives checked so far'
                          : 'Knives checked in 24 h'}
                      </dt>
                      <dd>
                        {status.done} of {status.knives}
                      </dd>
                    </div>
                  )}
                  {slowest && slowestChecks !== undefined ? (
                    <div>
                      <dt>Slowest store</dt>
                      <dd>
                        {storeLabel(slowest.laneKey)},{' '}
                        {plural(slowestChecks, 'check', 'checks')} for{' '}
                        {slowest.links} links
                      </dd>
                    </div>
                  ) : null}
                  {agent?.aiConfigured ? (
                    <div>
                      <dt>AI supervisor</dt>
                      <dd>{supervisorText(agent, now)}</dd>
                    </div>
                  ) : null}
                </dl>
                <div className={styles.popupActions}>
                  {queue?.enabled ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className={styles.busyAware}
                      disabled={saving}
                      focusableWhenDisabled
                      onClick={() => void setEnabled(false)}
                    >
                      <Pause aria-hidden="true" />
                      Pause
                    </Button>
                  ) : queue ? (
                    <Button
                      size="sm"
                      className={styles.busyAware}
                      disabled={saving}
                      focusableWhenDisabled
                      onClick={() => void setEnabled(true)}
                    >
                      Turn on
                    </Button>
                  ) : null}
                  <Link
                    href={SETTINGS_HREF}
                    className={buttonVariants({
                      variant: 'outline',
                      size: 'sm',
                    })}
                  >
                    <Settings aria-hidden="true" />
                    Settings
                  </Link>
                  {hasAgentActivity(agent) ? (
                    <button
                      type="button"
                      className={styles.link}
                      onClick={() => {
                        openingLog.current = true
                        setOpen(false)
                        onOpenLog()
                      }}
                    >
                      AI log
                    </button>
                  ) : null}
                </div>
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
        {status.kind === 'off' ? (
          <Button
            size="sm"
            className={styles.busyAware}
            disabled={saving}
            focusableWhenDisabled
            onClick={() => void turnOn()}
          >
            Turn on
          </Button>
        ) : null}
        {status.kind === 'attention' ? (
          <Button size="sm" variant="outline" onClick={onShowAttention}>
            Show them
          </Button>
        ) : null}
        {status.kind === 'nothing' ? (
          <Link
            href={SETTINGS_HREF}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            Choose knives
          </Link>
        ) : null}
        <span role="status" className="sr-only">
          {announcement}
        </span>
      </div>
      {daily ? (
        <DayBars days={days} />
      ) : (
        <span className={styles.bars} aria-hidden="true" />
      )}
    </div>
  )
}
