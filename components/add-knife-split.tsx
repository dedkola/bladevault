'use client'

import { useRef, type ComponentProps } from 'react'
import Link from 'next/link'
import { Plus } from 'lucide-react'
import { AddKnifeMenu } from '@/components/add-knife-menu'

/**
 * The header's "Add knife" split button: a link to the Add page and a chevron
 * with other ways to add. Props go to the wrapper, where each style hooks its
 * own look; `app/add-knife-split.css` holds what all styles share.
 */
export function AddKnifeSplit({
  label = 'Add knife',
  shortcut,
  children,
  ...wrapperProps
}: ComponentProps<'div'> & { label?: string; shortcut?: string }) {
  const splitRef = useRef<HTMLDivElement>(null)

  return (
    <div ref={splitRef} data-add-split {...wrapperProps}>
      <Link
        href="/add"
        data-add-split-main
        aria-label={label}
        aria-keyshortcuts={shortcut}
      >
        <Plus aria-hidden="true" />
        {children ?? <span>{label}</span>}
      </Link>
      <AddKnifeMenu data-add-split-menu anchor={splitRef} align="end" />
    </div>
  )
}
