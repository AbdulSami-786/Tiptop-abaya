import type { Metadata } from 'next'
import { Suspense } from 'react'
import SearchPage from '@/features/collection/SearchPage'
import { noIndex } from '@/lib/seoMeta'

export const metadata: Metadata = noIndex('Search')

export default function Page() {
  return (
    <Suspense>
      <SearchPage />
    </Suspense>
  )
}
