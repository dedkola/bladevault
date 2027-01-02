import {
  Droplet,
  Puzzle,
  Slice,
  SprayCan,
  createLucideIcon,
  type LucideIcon,
} from 'lucide-react'
import type { CareJobType } from '@/lib/care-day'

/** A paddle strop, which Lucide does not have. */
const Strop = createLucideIcon('strop', [
  [
    'rect',
    { x: '2', y: '8.5', width: '14', height: '7', rx: '1.5', key: 'paddle' },
  ],
  ['path', { d: 'M16 12h6', key: 'handle' }],
  ['path', { d: 'M5.5 12h7', key: 'leather' }],
])

const ICONS: Record<CareJobType, LucideIcon> = {
  sharpening: Slice,
  stropping: Strop,
  cleaning: SprayCan,
  lubrication: Droplet,
  disassembly: Puzzle,
}

export function CareJobIcon({ job }: { job: CareJobType }) {
  const Icon = ICONS[job]
  return <Icon aria-hidden="true" />
}
