'use client'

import { useCallback, useMemo } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'

/**
 * The page's query string as an editable URLSearchParams, plus a setter that replaces the URL without scrolling.
 * Only use it below a <Suspense> boundary: reading the query string makes the page wait for the browser.
 */
export function useQueryParams(): [URLSearchParams, (next: URLSearchParams) => void] {
  const search = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const params = useMemo(() => new URLSearchParams(search.toString()), [search])
  const setParams = useCallback(
    (next: URLSearchParams) => {
      const query = next.toString()
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false })
    },
    [router, pathname],
  )
  return [params, setParams]
}
