'use client'

import { useDeferredValue, useMemo, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Search, X } from 'lucide-react'
import { trackSearch } from '@/lib/pixel'
import { useSearch } from '@/lib/search'
import { Img } from '@/components/ui/Img'
import { Price } from '@/components/ui/Price'
import { useModal } from '@/hooks/useModal'
import { useUi } from '@/store/ui'

const SUGGESTIONS = ['Black abaya', 'Embroidered', 'Umrah', 'Ombré', 'Butterfly']

/** Instant, typo-tolerant search over title, fabric, colour, category and SKU. */
export function SearchOverlay() {
  const { searchOpen, closeSearch } = useUi()
  const search = useSearch()
  const [query, setQuery] = useState('')
  const deferred = useDeferredValue(query)
  const results = useMemo(() => search(deferred, 40), [search, deferred])
  const panelRef = useRef<HTMLDivElement>(null)
  const router = useRouter()

  const close = () => {
    setQuery('')
    closeSearch()
  }
  useModal(searchOpen, close, panelRef)

  if (!searchOpen) return null

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const q = query.trim()
    if (q) router.push(`/search?q=${encodeURIComponent(q)}`)
    close()
  }

  const trimmed = deferred.trim()
  return createPortal(
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 animate-fade-in bg-ink/45" onClick={close} aria-hidden />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Search"
        tabIndex={-1}
        className="absolute inset-x-0 top-0 max-h-full overflow-y-auto bg-ivory shadow-2xl outline-none md:max-h-[85vh]"
      >
        <div className="container py-5 md:py-8">
          <form onSubmit={submit} role="search" className="flex items-center gap-3 border-b border-ink pb-3">
            <Search className="h-5 w-5 shrink-0" aria-hidden />
            <label htmlFor="site-search" className="sr-only">
              Search products
            </label>
            <input
              id="site-search"
              data-autofocus
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search abayas, fabrics, colours…"
              autoComplete="off"
              className="h-10 min-w-0 flex-1 bg-transparent text-lg outline-none focus-visible:ring-0 md:text-xl"
            />
            <button
              type="button"
              onClick={close}
              aria-label="Close search"
              className="flex h-10 w-10 shrink-0 items-center justify-center hover:bg-surface"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          </form>

          <div className="py-6" aria-live="polite">
            {trimmed.length < 2 ? (
              <div>
                <p className="eyebrow mb-3">Popular searches</p>
                <ul className="flex flex-wrap gap-2">
                  {SUGGESTIONS.map((s) => (
                    <li key={s}>
                      <button
                        type="button"
                        onClick={() => setQuery(s)}
                        className="border border-line px-4 py-2 text-sm hover:border-ink"
                      >
                        {s}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : results.length === 0 ? (
              <p className="text-muted">
                No results for “{trimmed}”. Try a colour, fabric or style, or{' '}
                <Link href="/collections/all" onClick={close} className="underline underline-offset-4">
                  browse everything
                </Link>
                .
              </p>
            ) : (
              <>
                <p className="sr-only">{results.length} results</p>
                <ul className="grid gap-x-8 gap-y-1 md:grid-cols-2">
                  {results.slice(0, 6).map((p) => (
                    <li key={p.handle}>
                      <Link
                        href={`/products/${p.handle}`}
                        onClick={() => {
                          // the other ways out of this panel open /search, which reports the search itself
                          trackSearch(trimmed, results)
                          close()
                        }}
                        className="flex items-center gap-4 py-2 hover:bg-surface"
                      >
                        <div className="w-16 shrink-0 bg-surface">
                          <Img
                            src={p.images[0]}
                            alt=""
                            sizes="64px"
                            className="aspect-product w-full object-cover object-product"
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-medium uppercase tracking-brand">
                            {p.title}
                          </p>
                          <p className="text-[13px] text-muted">
                            {p.fabric} · {p.category}
                          </p>
                          <Price price={p.price} compareAt={p.compareAtPrice} size="sm" />
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
                <Link
                  href={`/search?q=${encodeURIComponent(trimmed)}`}
                  onClick={close}
                  className="mt-5 inline-block text-sm font-medium uppercase tracking-brand underline underline-offset-4"
                >
                  View all {results.length} results
                </Link>
              </>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
