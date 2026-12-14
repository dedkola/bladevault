'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { AddKnifeSplit } from '@/components/add-knife-split'
import { BrandMark } from '@/components/brand-mark'
import { WorkspaceFooter } from '@/components/workspace-footer'
import { WorkspaceHeaderActionsContext } from '@/components/workspace-header-actions'
import { BenchSidebar } from '@/components/bench/bench-sidebar'
import {
  BenchWorkspaceProvider,
  useBenchWorkspace,
} from '@/components/bench/bench-workspace'
import { workspaceCrumb } from '@/lib/workspace-crumb'

/**
 * Bench: everything about a knife on one screen. A slim header and footer
 * frame a search sidebar that stays on every page; the Collection page opens
 * a knife beside its market, maintenance and history.
 */
export function BenchShell({ children }: { children: React.ReactNode }) {
  return (
    <BenchWorkspaceProvider>
      <BenchFrame>{children}</BenchFrame>
    </BenchWorkspaceProvider>
  )
}

function BenchFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const { onCollection, openKnife } = useBenchWorkspace()
  const [headerActions, setHeaderActions] = useState<HTMLElement | null>(null)

  return (
    <div
      data-modern-shell
      data-lumen-shell="bench"
      data-bench-page={onCollection ? 'collection' : 'other'}
      data-bench-open={Boolean(openKnife) || undefined}
    >
      <a href="#bench-content" data-bench-skip>
        Skip to content
      </a>
      <header data-bench-head>
        <Link href="/collection" data-bench-brand aria-label="BladeVault">
          <BrandMark />
          <b>BladeVault</b>
        </Link>
        <span data-bench-crumb>
          {onCollection
            ? openKnife
              ? [
                  'Collection /',
                  openKnife.brand,
                  openKnife.name,
                  openKnife.specs.modelNumber,
                ]
                  .filter(Boolean)
                  .join(' ')
              : 'Collection'
            : workspaceCrumb(pathname)[1]}
        </span>
        <div data-bench-actions>
          {pathname === '/studio' && (
            <span id="studio-header-actions" ref={setHeaderActions} />
          )}
          <AddKnifeSplit data-bench-add />
        </div>
      </header>
      <div data-workspace-body>
        <BenchSidebar />
        <main id="bench-content" tabIndex={-1}>
          <WorkspaceHeaderActionsContext.Provider value={headerActions}>
            {children}
          </WorkspaceHeaderActionsContext.Provider>
        </main>
      </div>
      <WorkspaceFooter />
    </div>
  )
}
