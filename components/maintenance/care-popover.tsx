import type { ReactNode } from 'react'
import { Popover } from '@base-ui/react/popover'
import styles from './care-page.module.css'

/** The small window of the Maintenance page; its trigger comes with it. */
export function CarePopover({
  open,
  onOpenChange,
  trigger,
  title,
  description,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  trigger: ReactNode
  title: string
  description: string
  children: ReactNode
}) {
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      {trigger}
      <Popover.Portal>
        <Popover.Positioner
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={8}
          className="isolate z-50"
        >
          <Popover.Popup className="max-h-(--available-height) w-[19rem] max-w-[calc(100vw-1rem)] overflow-y-auto rounded-xl border border-[var(--bladevault-line)] bg-popover p-3.5 text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95">
            <Popover.Title className="text-sm font-semibold">
              {title}
            </Popover.Title>
            <Popover.Description className="mt-0.5 text-xs text-muted-foreground">
              {description}
            </Popover.Description>
            <div className={styles.popover}>{children}</div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
