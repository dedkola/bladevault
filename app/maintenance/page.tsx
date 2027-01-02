import type { Metadata } from 'next'
import { CarePage } from '@/components/maintenance/care-page'
import { PageHeader } from '@/components/page-header'

export const metadata: Metadata = {
  title: 'BladeVault | Maintenance',
  description: 'Log care for your knives and see what needs it next.',
}

export default function MaintenancePage() {
  return (
    <div
      data-page-gutter
      className="flex w-full flex-1 flex-col p-4 sm:p-6 lg:p-8"
    >
      <PageHeader
        title="Maintenance"
        description="What you did today, and what needs care next."
      />
      <CarePage />
    </div>
  )
}
