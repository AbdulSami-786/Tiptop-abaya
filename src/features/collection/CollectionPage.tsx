'use client'

import { Suspense, useMemo, useState } from 'react'
import Link from 'next/link'
import { Grid2x2, Grid3x3, SlidersHorizontal } from 'lucide-react'
import { useStore } from '@/providers/storeContext'
import { Accordion } from '@/components/ui/Accordion'
import { Breadcrumbs } from '@/components/ui/Breadcrumbs'
import { Button } from '@/components/ui/Button'
import { Drawer } from '@/components/ui/Drawer'
import { RecentlyViewed } from '@/features/product/RecentlyViewed'
import NotFoundPage from '@/features/pages/NotFoundPage'
import { cn } from '@/lib/cn'
import { getMarkdown, parseFaq } from '@/lib/content'
import {
  ALL_COLLECTION,
  EMPTY_FILTERS,
  type FilterState,
  activeFilterCount,
  applyFilters,
  computeFacets,
  priceBounds,
  productsForCollection,
  sortProducts,
} from '@/lib/filters'
import { pluralize } from '@/lib/format'
import { collectionSeoText } from '@/lib/seo/landings'
import type { Collection } from '@/lib/types'
import { ActiveFilterChips } from './ActiveFilterChips'
import { FilterPanel } from './FilterPanel'
import { ProductGrid } from './ProductGrid'
import { SortSelect, SortSheet } from './SortControls'
import { useListingFilters } from './useListingFilters'

interface ViewProps {
  collection: Collection
  filters: FilterState
  setFilters: (next: FilterState) => void
  clearFilters: () => void
  /** changes whenever filters change (resets "Load more") */
  listKey: string
}

/** The whole listing page for a given set of filters. Pure: the filters come in as props. */
function CollectionView({ collection, filters, setFilters, clearFilters, listKey: key }: ViewProps) {
  const { catalog, settings } = useStore()
  const [sheet, setSheet] = useState<'filter' | 'sort' | null>(null)
  const [large, setLarge] = useState(false)

  const base = useMemo(
    () => productsForCollection(catalog.products, collection),
    [catalog.products, collection],
  )
  const facets = useMemo(() => computeFacets(base, filters), [base, filters])
  const results = useMemo(() => sortProducts(applyFilters(base, filters), filters.sort), [base, filters])
  const bounds = useMemo(() => priceBounds(base), [base])
  const activeCount = activeFilterCount(filters)
  const faq = useMemo(() => parseFaq(getMarkdown('faq')).slice(0, 4), [])
  const seoText = useMemo(
    () => collectionSeoText(collection.title, base, settings),
    [collection.title, base, settings],
  )

  const path = `/collections/${collection.handle}`
  const crumbs = [
    { name: 'Home', path: '/' },
    { name: collection.title, path },
  ]

  return (
    <>
      <div className="container pt-6 md:pt-8">
        <Breadcrumbs items={crumbs} />
        <header className="mt-4 md:mt-6">
          <h1 className="h1">{collection.title}</h1>
          {collection.description && <p className="mt-3 max-w-2xl text-muted">{collection.description}</p>}
          <p className="mt-3 text-sm text-muted" aria-live="polite">
            {pluralize(results.length, 'product')}
          </p>
        </header>
      </div>

      {/* mobile: sticky Filter / Sort bar */}
      <div className="sticky top-14 z-30 mt-5 border-y border-line bg-ivory/95 backdrop-blur lg:hidden">
        <div className="container flex">
          <button
            type="button"
            onClick={() => setSheet('filter')}
            className="flex h-12 flex-1 items-center justify-center gap-2 border-r border-line text-sm font-medium uppercase tracking-brand"
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden />
            Filter{activeCount > 0 && ` (${activeCount})`}
          </button>
          <button
            type="button"
            onClick={() => setSheet('sort')}
            className="flex h-12 flex-1 items-center justify-center text-sm font-medium uppercase tracking-brand"
          >
            Sort
          </button>
        </div>
      </div>

      <div className="container mt-6 grid gap-10 lg:mt-10 lg:grid-cols-[260px_minmax(0,1fr)]">
        <aside aria-label="Filters" className="hidden lg:block">
          <div className="sticky top-36 max-h-[calc(100vh-10rem)] overflow-y-auto pr-2">
            <FilterPanel facets={facets} filters={filters} bounds={bounds} onChange={setFilters} />
          </div>
        </aside>

        <div>
          <div className="mb-6 hidden items-center justify-between gap-4 lg:flex">
            <div className="flex items-center gap-1" role="group" aria-label="Grid size">
              <button
                type="button"
                aria-pressed={!large}
                aria-label="Smaller images, more per row"
                onClick={() => setLarge(false)}
                className={cn(
                  'flex h-10 w-10 items-center justify-center',
                  !large ? 'bg-ink text-ivory' : 'hover:bg-surface',
                )}
              >
                <Grid3x3 className="h-5 w-5" aria-hidden />
              </button>
              <button
                type="button"
                aria-pressed={large}
                aria-label="Larger images, fewer per row"
                onClick={() => setLarge(true)}
                className={cn(
                  'flex h-10 w-10 items-center justify-center',
                  large ? 'bg-ink text-ivory' : 'hover:bg-surface',
                )}
              >
                <Grid2x2 className="h-5 w-5" aria-hidden />
              </button>
            </div>
            <SortSelect value={filters.sort} onChange={(sort) => setFilters({ ...filters, sort })} />
          </div>

          <div className="mb-6 empty:hidden">
            <ActiveFilterChips filters={filters} onChange={setFilters} onClear={clearFilters} />
          </div>

          {results.length > 0 ? (
            <ProductGrid products={results} resetKey={key} large={large} />
          ) : (
            <div className="py-16 text-center">
              <p className="font-serif text-3xl">Nothing matches those filters</p>
              <p className="mx-auto mt-3 max-w-md text-muted">
                Try removing a filter or two, or look through everything we have.
              </p>
              <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Button onClick={clearFilters}>Clear all filters</Button>
                <Link href="/collections/all" className="text-sm underline underline-offset-4">
                  Browse all abayas
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>

      <RecentlyViewed />

      {seoText && (
        <section className="container py-10 md:py-14" aria-labelledby="about-collection">
          <h2 id="about-collection" className="h2">
            About {collection.title}
          </h2>
          <p className="mt-4 max-w-3xl text-muted">{seoText}</p>
          <p className="mt-3 text-sm text-muted">
            Popular searches:{' '}
            <Link href="/abaya-in-karachi" className="underline underline-offset-4">
              abaya in Karachi
            </Link>
            ,{' '}
            <Link href="/best-abaya-in-pakistan" className="underline underline-offset-4">
              best abaya in Pakistan
            </Link>
            ,{' '}
            <Link href="/black-abaya" className="underline underline-offset-4">
              black abaya
            </Link>
            .
          </p>
        </section>
      )}

      {faq.length > 0 && (
        <section className="container pb-6 md:pb-10" aria-labelledby="collection-faq">
          <h2 id="collection-faq" className="h2 mb-6">
            Good to know
          </h2>
          <div className="max-w-3xl">
            <Accordion
              items={faq.map((f, i) => ({
                id: `q${i}`,
                title: f.question,
                content: <p className="text-muted">{f.answer}</p>,
              }))}
            />
            <Link href="/pages/faq" className="mt-4 inline-block text-sm underline underline-offset-4">
              See all questions
            </Link>
          </div>
        </section>
      )}

      {/* mobile sheets */}
      <Drawer
        open={sheet === 'filter'}
        onClose={() => setSheet(null)}
        title="Filters"
        side="bottom"
        footer={
          <div className="flex gap-3">
            <Button variant="outline" className="flex-1" onClick={clearFilters} disabled={activeCount === 0}>
              Clear all
            </Button>
            <Button className="flex-1" onClick={() => setSheet(null)}>
              Show {results.length} {results.length === 1 ? 'result' : 'results'}
            </Button>
          </div>
        }
      >
        <div className="px-5">
          <ActiveFilterChips filters={filters} onChange={setFilters} onClear={clearFilters} />
          <FilterPanel facets={facets} filters={filters} bounds={bounds} onChange={setFilters} />
        </div>
      </Drawer>
      <SortSheet
        open={sheet === 'sort'}
        onClose={() => setSheet(null)}
        value={filters.sort}
        onChange={(sort) => setFilters({ ...filters, sort })}
      />
    </>
  )
}

/** Reads the filters from the address bar. Only rendered in the browser (see the Suspense fallback below). */
function LiveCollection({ collection }: { collection: Collection }) {
  const { filters, setFilters, clearFilters, key } = useListingFilters()
  return (
    <CollectionView
      collection={collection}
      filters={filters}
      setFilters={setFilters}
      clearFilters={clearFilters}
      listKey={key}
    />
  )
}

const noop = () => {}

export default function CollectionPage({ handle }: { handle: string }) {
  const { collectionByHandle } = useStore()
  const collection = handle === 'all' ? ALL_COLLECTION : collectionByHandle.get(handle)
  if (!collection) return <NotFoundPage />
  // The server (and search engines) get the full, unfiltered listing as real HTML; once the page is in the browser
  // the filters from the address bar (?size=…&sort=…) are applied on top.
  return (
    <Suspense
      fallback={
        <CollectionView
          collection={collection}
          filters={EMPTY_FILTERS}
          setFilters={noop}
          clearFilters={noop}
          listKey=""
        />
      }
    >
      <LiveCollection key={collection.handle} collection={collection} />
    </Suspense>
  )
}
