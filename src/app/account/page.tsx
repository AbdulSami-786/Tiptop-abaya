import type { Metadata } from 'next'
import { HydratedGate } from '@/components/HydratedGate'
import AccountPage from '@/features/account/AccountPage'
import { noIndex } from '@/lib/seo/metadata'

export const metadata: Metadata = noIndex('My account')

export default function Page() {
  return (
    <HydratedGate>
      <AccountPage />
    </HydratedGate>
  )
}
