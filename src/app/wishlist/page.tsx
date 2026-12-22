import type { Metadata } from 'next'
import { HydratedGate } from '@/components/HydratedGate'
import WishlistPage from '@/features/wishlist/WishlistPage'
import { noIndex } from '@/lib/seo/metadata'

export const metadata: Metadata = noIndex('Wishlist')

export default function Page() {
  return (
    <HydratedGate>
      <WishlistPage />
    </HydratedGate>
  )
}
