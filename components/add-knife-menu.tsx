'use client'

import type { ComponentProps, RefObject } from 'react'
import Link from 'next/link'
import { Menu as MenuPrimitive } from '@base-ui/react/menu'
import { ChevronDown, Layers, Link2, PenLine } from 'lucide-react'

const ADD_MENU_ITEMS = [
  { href: '/add', label: 'From a product link', icon: Link2 },
  { href: '/add?start=batch', label: 'Batch scrape links', icon: Layers },
  { href: '/add?start=manual', label: 'Enter manually', icon: PenLine },
]

/**
 * The chevron half of an "Add knife" split button, with its menu of other
 * ways to add. Remaining props go to the trigger; `anchor` is the whole split.
 */
export function AddKnifeMenu({
  anchor,
  align = 'start',
  onNavigate,
  ...triggerProps
}: ComponentProps<typeof MenuPrimitive.Trigger> & {
  anchor: RefObject<HTMLElement | null>
  align?: 'start' | 'end'
  onNavigate?: () => void
}) {
  return (
    <MenuPrimitive.Root>
      <MenuPrimitive.Trigger
        aria-label="More ways to add a knife"
        {...triggerProps}
      >
        <ChevronDown aria-hidden="true" />
      </MenuPrimitive.Trigger>
      <MenuPrimitive.Portal>
        <MenuPrimitive.Positioner
          anchor={anchor}
          align={align}
          sideOffset={6}
          className="isolate z-50"
        >
          <MenuPrimitive.Popup
            data-add-knife-popup
            className="w-(--anchor-width) min-w-52 rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none"
          >
            {ADD_MENU_ITEMS.map(({ href, icon: Icon, label }) => (
              <MenuPrimitive.Item
                key={href}
                className="flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
                render={<Link href={href} onClick={onNavigate} />}
              >
                <Icon aria-hidden="true" />
                {label}
              </MenuPrimitive.Item>
            ))}
          </MenuPrimitive.Popup>
        </MenuPrimitive.Positioner>
      </MenuPrimitive.Portal>
    </MenuPrimitive.Root>
  )
}
