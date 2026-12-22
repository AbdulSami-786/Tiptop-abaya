'use client'

import type { ReactNode } from 'react'
import { Skeleton } from '@/components/ui/Skeleton'
import { useHydrated } from '@/store/hydrate'

/**
 * Pages that show what is saved on the device (cart, account, wishlist …) wait here until it is loaded.
 * The server HTML shows a quiet placeholder, so the page never flashes an empty cart or sends a logged-in person to login.
 */
export function HydratedGate({ children }: { children: ReactNode }) {
  const done = useHydrated((s) => s.done)
  if (done) return <>{children}</>
  return (
    <div className="container min-h-[60vh] py-12" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="mt-6 h-48 w-full" />
    </div>
  )
}
