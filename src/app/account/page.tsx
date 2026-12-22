import type { Metadata } from 'next'
import { HydratedGate } from '@/components/HydratedGate'
import AccountPage from '@/features/account/AccountPage'
import { noIndex } from '@/lib/seoMeta'

export const metadata: Metadata = noIndex('My account')

export default function Page() {
  return (
    <HydratedGate>
      <AccountPage />
    </HydratedGate>
  )
}
