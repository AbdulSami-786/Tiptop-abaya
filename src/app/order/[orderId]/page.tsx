import type { Metadata } from 'next'
import { HydratedGate } from '@/components/HydratedGate'
import OrderPage from '@/features/checkout/OrderPage'
import { noIndex } from '@/lib/seoMeta'

export const metadata: Metadata = noIndex('Order confirmation')

export default async function Page({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params
  return (
    <HydratedGate>
      <OrderPage orderId={orderId} />
    </HydratedGate>
  )
}
