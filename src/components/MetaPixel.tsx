'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { captureAttribution } from '@/lib/attribution'
import { trackPageView } from '@/lib/pixel'

/** outside the component: React runs effects twice in development, which must not count as two views */
let lastPath: string | null = null

/** One PageView per page. Must stay before the page content, so PageView is sent before ViewContent. */
export function MetaPixel() {
  const pathname = usePathname()
  useEffect(() => {
    if (lastPath === pathname) return
    lastPath = pathname
    captureAttribution()
    trackPageView()
  }, [pathname])
  return null
}
