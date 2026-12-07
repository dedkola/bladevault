import { FolderIcon, HomeIcon } from 'lucide-react'
import { PiKnife } from 'react-icons/pi'
import Breadcrumb3, {
  type BreadcrumbSegment,
} from '@/components/ui/breadcrumb-3'

export type BreadcrumbItemData = {
  label: string
  href?: string
}

type PageHeaderProps = {
  title: React.ReactNode
  titleAction?: React.ReactNode
  description?: string
  breadcrumbs?: BreadcrumbItemData[]
  actions?: React.ReactNode
  /** Keep the header, and its actions, in view while the page scrolls. */
  sticky?: boolean
}

export function PageHeader({
  title,
  titleAction,
  description,
  breadcrumbs = [],
  actions,
  sticky = false,
}: PageHeaderProps) {
  const segments: BreadcrumbSegment[] = breadcrumbs.map((item, index) => {
    const isLast = index === breadcrumbs.length - 1

    if (isLast || !item.href) {
      return { label: item.label, icon: PiKnife, current: true }
    }

    return { label: item.label, href: item.href, icon: FolderIcon }
  })

  return (
    <div
      className="mb-8"
      data-page-header
      data-sticky-header={sticky || undefined}
    >
      {breadcrumbs.length > 0 && (
        <Breadcrumb3
          className="mb-4"
          segments={[{ label: 'Home', href: '/', icon: HomeIcon }, ...segments]}
        />
      )}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex min-w-0 items-center gap-2">
            <h1 className="page-title min-w-0 text-[length:var(--bladevault-page-title-size)] font-semibold leading-tight tracking-tight text-[var(--bladevault-title)]">
              {title}
            </h1>
            {titleAction}
          </div>
          {description && (
            <p
              className="mt-1 text-sm text-muted-foreground xl:text-base"
              data-page-description
            >
              {description}
            </p>
          )}
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            {actions}
          </div>
        )}
      </div>
    </div>
  )
}
