'use client'

import Link from 'next/link'
import {
  ChevronRight,
  NotebookPen,
  PackagePlus,
  Pencil,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import {
  buildHistoryRows,
  useKnifeNotes,
  useMaintenanceEvents,
  type HistoryRow,
} from '@/components/inspector-tabs'
import type { Knife } from '@/lib/data'

function rowIcon(row: HistoryRow): LucideIcon {
  if (row.key.startsWith('maintenance-')) return Wrench
  if (row.key.startsWith('note-')) return NotebookPen
  if (row.key === 'updated') return Pencil
  return PackagePlus
}

/**
 * The knife page's History tab: record milestones, maintenance entries and
 * the collector's notes, newest first. Each row opens that entry on the
 * History or care log page. It mounts only while the tab is open, so each
 * visit loads the latest log.
 */
export function KnifeHistoryPanel({ knife }: { knife: Knife }) {
  const maintenance = useMaintenanceEvents(knife.id, true)
  const notes = useKnifeNotes(knife.id, true)
  const rows = buildHistoryRows(
    knife,
    maintenance.status === 'ready' ? maintenance.events : [],
    notes.status === 'ready' ? notes.notes : [],
  )

  return (
    <div className="flex flex-col gap-1">
      <ul className="flex flex-col">
        {rows.map((row) => {
          const Icon = rowIcon(row)
          return (
            <li
              key={row.key}
              className="border-b border-border/65 last:border-b-0"
            >
              <Link
                href={row.href}
                className="group flex items-center gap-3 rounded-md px-1 py-3 hover:bg-[var(--bladevault-surface-hover)] focus-visible:outline-2 focus-visible:outline-ring"
              >
                <Icon
                  aria-hidden="true"
                  className="size-4 shrink-0 text-[var(--bladevault-title)]"
                />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-sm font-medium text-foreground">
                    {row.label}
                  </span>
                  <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                    {row.detail}
                  </span>
                </span>
                <ChevronRight
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                />
              </Link>
            </li>
          )
        })}
      </ul>
      {maintenance.status === 'loading' || notes.status === 'loading' ? (
        <p role="status" className="px-1 py-2 text-xs text-muted-foreground">
          Loading history…
        </p>
      ) : null}
      {maintenance.status === 'error' ? (
        <p role="status" className="px-1 py-2 text-xs text-muted-foreground">
          Maintenance history is unavailable. Reopen this tab to retry.
        </p>
      ) : null}
      {notes.status === 'error' ? (
        <p role="status" className="px-1 py-2 text-xs text-muted-foreground">
          Notes are unavailable. Reopen this tab to retry.
        </p>
      ) : null}
    </div>
  )
}
