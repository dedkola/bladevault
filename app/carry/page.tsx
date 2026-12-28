import type { Metadata } from 'next'
import { CarryPage } from '@/components/carry/carry-page'
import { PageHeader } from '@/components/page-header'

export const metadata: Metadata = {
  title: 'BladeVault | Carry',
  description: 'The knives in your pocket today, and every day before it.',
}

export default function CarryRoute() {
  return (
    <div
      data-carry-page
      data-page-gutter
      className="flex w-full flex-1 flex-col p-4 sm:p-6 lg:p-8"
    >
      <PageHeader
        title="Carry"
        description="What is in your pocket today, and every day before it."
      />
      <CarryPage />
    </div>
  )
}
