import type { Metadata } from 'next'
import { Suspense } from 'react'
import { HydratedGate } from '@/components/HydratedGate'
import AuthPage from '@/features/account/AuthPage'
import { noIndex } from '@/lib/seo/metadata'

export const metadata: Metadata = noIndex('Create account')

export default function Page() {
  return (
    <Suspense>
      <HydratedGate>
        <AuthPage mode="signup" />
      </HydratedGate>
    </Suspense>
  )
}
