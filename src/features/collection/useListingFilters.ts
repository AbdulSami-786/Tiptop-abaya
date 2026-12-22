'use client'

import { useCallback, useMemo } from 'react'
import { useQueryParams } from '@/hooks/useQueryParams'
import { EMPTY_FILTERS, parseFilters, serializeFilters, type FilterState } from '@/lib/filters'

/** Filters and sort live in the URL query string, so every state is shareable and survives refresh. */
export function useListingFilters() {
  const [params, setParams] = useQueryParams()
  const filters = useMemo(() => parseFilters(params), [params])
  const setFilters = useCallback(
    (next: FilterState) => setParams(serializeFilters(next, params)),
    [params, setParams],
  )
  const clearFilters = useCallback(
    () => setParams(serializeFilters({ ...EMPTY_FILTERS, sort: filters.sort }, params)),
    [filters.sort, params, setParams],
  )
  /** changes whenever filters or sort change; used to reset "Load more" */
  const key = useMemo(() => serializeFilters(filters).toString(), [filters])
  return { filters, setFilters, clearFilters, key }
}
