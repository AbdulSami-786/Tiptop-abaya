import type { Metadata } from 'next'
import { Suspense } from 'react'
import TrackPage from '@/features/track/TrackPage'
import { noIndex } from '@/lib/seo/metadata'

export const metadata: Metadata = noIndex('Track your order')

export default function Page() {
  return (
    <Suspense>
      <TrackPage />
    </Suspense>
  )
}
