import type { Metadata } from 'next'
import { Suspense } from 'react'
import SearchPage from '@/features/collection/SearchPage'
import { noIndex } from '@/lib/seo/metadata'

export const metadata: Metadata = noIndex('Search')

export default function Page() {
  return (
    <Suspense>
      <SearchPage />
    </Suspense>
  )
}
