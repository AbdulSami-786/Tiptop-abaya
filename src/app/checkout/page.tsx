import type { Metadata } from 'next'
import { HydratedGate } from '@/components/HydratedGate'
import CheckoutPage from '@/features/checkout/CheckoutPage'
import { noIndex } from '@/lib/seoMeta'

export const metadata: Metadata = noIndex('Checkout')

export default function Page() {
  return (
    <HydratedGate>
      <CheckoutPage />
    </HydratedGate>
  )
}
