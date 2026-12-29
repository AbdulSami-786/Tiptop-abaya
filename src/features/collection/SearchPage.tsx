'use client'

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useQueryParams } from '@/hooks/useQueryParams'
import { Search } from 'lucide-react'
import { useSearch } from '@/lib/search'
import { useStore } from '@/providers/storeContext'
import { Button } from '@/components/ui/Button'
import { parseFilters, serializeFilters, sortProducts } from '@/lib/filters'
import { pluralize } from '@/lib/format'
import { trackSearch } from '@/lib/pixel'
import { ProductGrid } from './ProductGrid'
import { SortSelect } from './SortControls'

/** Restarts (via key) when the URL query changes, e.g. after searching from the header overlay. */
function SearchBox({ initial, onSearch }: { initial: string; onSearch: (q: string) => void }) {
  const [input, setInput] = useState(initial)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    onSearch(input.trim())
  }
  return (
    <form onSubmit={submit} role="search" className="mt-6 flex max-w-xl gap-2">
      <label htmlFor="search-page-input" className="sr-only">
        Search products
      </label>
      <input
        id="search-page-input"
        type="search"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder="Search abayas, fabrics, colours…"
        className="field flex-1"
      />
      <Button type="submit" aria-label="Search">
        <Search className="h-5 w-5" aria-hidden />
      </Button>
    </form>
  )
}

export default function SearchPage() {
  const [params, setParams] = useQueryParams()
  const q = params.get('q')?.trim() ?? ''
  const filters = parseFilters(params)
  const search = useSearch()
  const { nav } = useStore()
  const found = useMemo(() => search(q, 200), [search, q])
  // "featured" = relevance for search: keep the order the fuzzy search returned
  const results = useMemo(
    () => (filters.sort === 'featured' ? found : sortProducts(found, filters.sort)),
    [found, filters.sort],
  )

  const sentFor = useRef('')
  useEffect(() => {
    if (q.length < 2 || sentFor.current === q) return
    sentFor.current = q
    trackSearch(q, found)
  }, [q, found])

  const onSearch = (text: string) => setParams(serializeFilters(filters, new URLSearchParams({ q: text })))

  return (
    <div className="container py-8 md:py-12">
      <h1 className="h1">{q ? `Results for “${q}”` : 'Search'}</h1>

      <SearchBox key={q} initial={q} onSearch={onSearch} />

      {q.length >= 2 && (
        <div className="mt-8 flex items-center justify-between gap-4">
          <p className="text-sm text-muted" aria-live="polite">
            {pluralize(results.length, 'result')}
          </p>
          {results.length > 1 && (
            <SortSelect
              value={filters.sort}
              firstLabel="Relevance"
              onChange={(sort) => setParams(serializeFilters({ ...filters, sort }, params))}
            />
          )}
        </div>
      )}

      <div className="mt-6">
        {q.length < 2 ? (
          <p className="text-muted">
            Type at least two letters to search by name, fabric, colour or category.
          </p>
        ) : results.length > 0 ? (
          <ProductGrid products={results} resetKey={`${q}|${filters.sort}`} />
        ) : (
          <div className="py-12 text-center">
            <p className="font-serif text-3xl">No results for “{q}”</p>
            <p className="mx-auto mt-3 max-w-md text-muted">
              Check the spelling, or try a colour, fabric or style. Here are some places to start:
            </p>
            <ul className="mt-6 flex flex-wrap justify-center gap-2">
              {nav
                .filter((n) => !n.sale)
                .slice(0, 6)
                .map((n) => (
                  <li key={n.handle}>
                    <Link
                      href={n.href}
                      className="inline-block border border-line px-4 py-2 text-sm hover:border-ink"
                    >
                      {n.label}
                    </Link>
                  </li>
                ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  )
}
