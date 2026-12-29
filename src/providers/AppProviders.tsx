'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ErrorBoundary } from '@/components/ui/ErrorBoundary'
import { MetaPixel } from '@/components/MetaPixel'
import type { StoreCatalog } from '@/lib/types'
import { rehydrateAll } from '@/store/hydrate'
import { StoreProvider } from './StoreProvider'

/** Loads what is saved on this device (cart, wishlist, login) once the page is in the browser. */
function Hydrator() {
  useEffect(() => {
    void rehydrateAll()
  }, [])
  return null
}

export function AppProviders({ catalog, children }: { catalog: StoreCatalog; children: ReactNode }) {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } } }),
  )
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <StoreProvider catalog={catalog}>
          <Hydrator />
          <MetaPixel />
          {children}
        </StoreProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  )
}
