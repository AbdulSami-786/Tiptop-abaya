import type { Metadata } from 'next'
import { HydratedGate } from '@/components/HydratedGate'
import WishlistPage from '@/features/wishlist/WishlistPage'
import { noIndex } from '@/lib/seoMeta'

export const metadata: Metadata = noIndex('Wishlist')

export default function Page() {
  return (
    <HydratedGate>
      <WishlistPage />
    </HydratedGate>
  )
}
