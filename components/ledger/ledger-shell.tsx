'use client'

import {
  WishlistSaleBadge,
  formatNavCount,
  useWishlistNavCounts,
  wishlistCountLabel,
} from '@/components/wishlist/wishlist-nav-count'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { BrandMark } from '@/components/brand-mark'
import { GlobalKnifeSearch } from '@/components/global-knife-search'
import { AddKnifeSplit } from '@/components/add-knife-split'
import { useCurrentTabInView } from '@/hooks/use-current-tab-in-view'
import { WorkspaceFooter } from '@/components/workspace-footer'
import { WorkspaceHeaderActionsContext } from '@/components/workspace-header-actions'
import { CarryNavBadge } from '@/components/carry/carry-nav-count'
import { useKnives } from '@/components/providers/knives-provider'
import { useCareInbox } from '@/components/providers/care-inbox-provider'
import { useComparisons } from '@/components/providers/comparisons-provider'
import { revealFocusedItem } from '@/lib/reveal-focused-item'
import { hasServerRuntime } from '@/lib/runtime-capabilities'

const tabs = [
  { href: '/insights', label: 'Insights' },
  { href: '/inbox', label: 'Inbox' },
  { href: '/collection', label: 'Collection' },
  { href: '/carry', label: 'Carry' },
  { href: '/studio', label: 'Studio' },
  { href: '/compare', label: 'Compare' },
  { href: '/wishlist', label: 'Wishlist' },
  { href: '/price-drops', label: 'Price Drops' },
  { href: '/chat', label: 'Chat' },
  { href: '/maintenance', label: 'Maintenance' },
  { href: '/logs', label: 'History' },
] as const

/** Keys typed here belong to the field, dialog or open menu, not to Ledger. */
export function isEditableTarget(target: EventTarget | null) {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement &&
      (target.isContentEditable ||
        Boolean(
          target.closest('[role="dialog"], [role="menu"], [role="listbox"]'),
        )))
  )
}

/**
 * Ledger: a dense, keyboard-friendly layout styled like a bound account book.
 * A cloth-green header carries the navigation as index tabs; pages fill the
 * ruled paper below without a sidebar, above the shared workspace footer,
 * which carries the theme switcher.
 */
export function LedgerShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const navRef = useCurrentTabInView(pathname)
  const router = useRouter()
  const { isAutoBackupActive, isLoading } = useKnives()
  const { active } = useComparisons()
  const [headerActions, setHeaderActions] = useState<HTMLElement | null>(null)
  const showSearch = pathname !== '/collection' && pathname !== '/studio'
  const compareCount = active?.ids.length ?? 0
  const wishlist = useWishlistNavCounts()
  const inbox = useCareInbox()

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (
        event.key.toLowerCase() !== 'n' ||
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        isEditableTarget(event.target)
      )
        return
      event.preventDefault()
      router.push('/add')
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [router])

  return (
    <div data-modern-shell data-lumen-shell="ledger">
      <a href="#ledger-content" data-ledger-skip>
        Skip to content
      </a>
      <header data-ledger-head>
        <Link href="/collection" data-ledger-brand aria-label="BladeVault">
          <span data-ledger-logo>
            <BrandMark />
          </span>
          <span data-ledger-wordmark>
            <b>BladeVault</b>
            <small>Ledger</small>
          </span>
        </Link>
        <nav
          ref={navRef}
          aria-label="Main navigation"
          data-ledger-tabs
          onFocus={revealFocusedItem}
        >
          {tabs
            .filter(
              ({ href }) =>
                (href !== '/price-drops' &&
                  href !== '/wishlist' &&
                  href !== '/chat') ||
                hasServerRuntime(),
            )
            .filter(({ href }) => href !== '/inbox' || inbox.visible)
            .map(({ href, label }) => {
              const selected =
                pathname === href || pathname.startsWith(href + '/')
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={selected ? 'page' : undefined}
                >
                  {label}
                  {href === '/inbox' && inbox.unreadCount > 0 && (
                    <>
                      <span className="sr-only">
                        {inbox.unreadCount} unread
                      </span>
                      <small data-unread aria-hidden="true">
                        {inbox.unreadCount > 9 ? '9+' : inbox.unreadCount}
                      </small>
                    </>
                  )}
                  {href === '/carry' && <CarryNavBadge as="small" />}
                  {href === '/wishlist' && wishlist.total > 0 && (
                    <>
                      <span className="sr-only">
                        {wishlistCountLabel(wishlist.total, wishlist.onSale)}
                      </span>
                      {wishlist.onSale > 0 && (
                        <WishlistSaleBadge count={wishlist.onSale} />
                      )}
                      <small aria-hidden="true">
                        {formatNavCount(wishlist.total)}
                      </small>
                    </>
                  )}
                  {href === '/compare' && compareCount > 0 && (
                    <small>
                      {compareCount}
                      <span className="sr-only"> in comparison</span>
                    </small>
                  )}
                </Link>
              )
            })}
        </nav>
        <div data-ledger-head-right>
          {showSearch && (
            <div data-ledger-search>
              <GlobalKnifeSearch embedded />
            </div>
          )}
          {pathname === '/studio' && (
            <span id="studio-header-actions" ref={setHeaderActions} />
          )}
          <Link
            href="/settings?tab=backup"
            data-ledger-vault
            data-backup={isAutoBackupActive ? 'on' : 'off'}
            title={
              isAutoBackupActive
                ? 'Cloud auto backup is active'
                : 'Cloud auto backup is inactive'
            }
            onClick={() =>
              window.dispatchEvent(
                new Event('bladevault:open-cloud-backup-settings'),
              )
            }
          >
            <span data-ledger-vault-text>
              {isLoading
                ? 'Local vault · loading'
                : isAutoBackupActive
                  ? 'Local vault · backed up'
                  : 'Local vault · saved'}
            </span>
          </Link>
          <AddKnifeSplit
            data-ledger-button="primary"
            label="New knife"
            shortcut="N"
          >
            <span data-ledger-wide-only>New knife</span>
            <kbd data-ledger-roomy-only aria-hidden="true">
              N
            </kbd>
          </AddKnifeSplit>
        </div>
      </header>
      <div data-workspace-body>
        <main id="ledger-content" tabIndex={-1}>
          <WorkspaceHeaderActionsContext.Provider value={headerActions}>
            {children}
          </WorkspaceHeaderActionsContext.Provider>
        </main>
      </div>
      <WorkspaceFooter />
    </div>
  )
}
