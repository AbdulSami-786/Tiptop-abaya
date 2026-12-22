import type { Metadata } from 'next'
import { HydratedGate } from '@/components/HydratedGate'
import CartPage from '@/features/cart/CartPage'
import { noIndex } from '@/lib/seo/metadata'

export const metadata: Metadata = noIndex('Your cart')

export default function Page() {
  return (
    <HydratedGate>
      <CartPage />
    </HydratedGate>
  )
}
