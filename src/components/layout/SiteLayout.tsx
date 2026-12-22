'use client'

import { lazy, Suspense, useEffect, useRef, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { ErrorBoundary } from '@/components/ui/ErrorBoundary'
import { Skeleton } from '@/components/ui/Skeleton'
import { useUi } from '@/store/ui'
import { AnnouncementBar } from './AnnouncementBar'
import { Footer } from './Footer'
import { Header } from './Header'
import { ChatWidget } from './ChatWidget'

/** On every page change: close overlays, scroll to top and move focus to <main> (for screen readers). */
function RouteEffects() {
  const pathname = usePathname()
  const { closeCart, closeSearch, closeMenu } = useUi()
  const first = useRef(true)
  useEffect(() => {
    closeCart()
    closeSearch()
    closeMenu()
    if (first.current) {
      first.current = false
      return
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    document.getElementById('main')?.focus({ preventScroll: true })
  }, [pathname, closeCart, closeSearch, closeMenu])
  return null
}

// Tall on purpose: keeps the footer below the fold while a page loads, so it does not jump when the content arrives.
function PageFallback() {
  return (
    <div className="container min-h-[110vh] py-12" aria-busy="true" aria-label="Loading page">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="mt-6 h-64 w-full" />
    </div>
  )
}

// Only needed after a click, so they are downloaded on first use instead of with the first page.
const CartDrawer = lazy(() => import('@/features/cart/CartDrawer').then((m) => ({ default: m.CartDrawer })))
const SearchOverlay = lazy(() => import('./SearchOverlay').then((m) => ({ default: m.SearchOverlay })))
const MobileMenu = lazy(() => import('./MobileMenu').then((m) => ({ default: m.MobileMenu })))

export function SiteLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const { cartOpen, searchOpen, menuOpen } = useUi()
  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="skip-link">
        Skip to main content
      </a>
      <RouteEffects />
      <AnnouncementBar />
      <Header />
      <main id="main" tabIndex={-1} className="flex-1 outline-none focus-visible:ring-0">
        <ErrorBoundary key={pathname}>
          <Suspense fallback={<PageFallback />}>{children}</Suspense>
        </ErrorBoundary>
      </main>
      <Footer />
      <ChatWidget />
      <Suspense fallback={null}>
        {cartOpen && <CartDrawer />}
        {searchOpen && <SearchOverlay />}
        {menuOpen && <MobileMenu />}
      </Suspense>
    </div>
  )
}
