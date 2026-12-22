import { hasBadge, isSoldOut, isVariantAvailable, sortSizes, uniqueSorted } from './product'
import type { Collection, Product } from './types'

export type SortKey = 'featured' | 'newest' | 'price-asc' | 'price-desc' | 'best-sellers'
export type Availability = 'in' | 'out'

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'featured', label: 'Featured' },
  { value: 'newest', label: 'Newest' },
  { value: 'price-asc', label: 'Price: low to high' },
  { value: 'price-desc', label: 'Price: high to low' },
  { value: 'best-sellers', label: 'Best sellers' },
]

export interface FilterState {
  availability: Availability[]
  sizes: string[]
  colors: string[]
  fabrics: string[]
  styles: string[]
  categories: string[]
  priceMin: number | null
  priceMax: number | null
  sort: SortKey
}

export const EMPTY_FILTERS: FilterState = {
  availability: [],
  sizes: [],
  colors: [],
  fabrics: [],
  styles: [],
  categories: [],
  priceMin: null,
  priceMax: null,
  sort: 'featured',
}

export type FacetKey = 'availability' | 'sizes' | 'colors' | 'fabrics' | 'styles' | 'categories' | 'price'

const csv = (v: string | null): string[] =>
  v
    ? v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : []
const numOrNull = (v: string | null): number | null => {
  if (v === null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? n : null
}

/** Query string → filter state. Unknown values are ignored so shared links never break. */
export function parseFilters(params: URLSearchParams): FilterState {
  const sort = params.get('sort') as SortKey | null
  return {
    availability: csv(params.get('availability')).filter((v): v is Availability => v === 'in' || v === 'out'),
    sizes: csv(params.get('size')),
    colors: csv(params.get('color')),
    fabrics: csv(params.get('fabric')),
    styles: csv(params.get('style')),
    categories: csv(params.get('category')),
    priceMin: numOrNull(params.get('min')),
    priceMax: numOrNull(params.get('max')),
    sort: SORT_OPTIONS.some((o) => o.value === sort) ? (sort as SortKey) : 'featured',
  }
}

/** Filter state → query string (defaults are omitted). Keeps unrelated params such as `q`. */
export function serializeFilters(
  state: FilterState,
  base: URLSearchParams = new URLSearchParams(),
): URLSearchParams {
  const out = new URLSearchParams(base)
  for (const k of ['availability', 'size', 'color', 'fabric', 'style', 'category', 'min', 'max', 'sort'])
    out.delete(k)
  const set = (k: string, list: string[]) => list.length && out.set(k, list.join(','))
  set('availability', state.availability)
  set('size', state.sizes)
  set('color', state.colors)
  set('fabric', state.fabrics)
  set('style', state.styles)
  set('category', state.categories)
  if (state.priceMin !== null) out.set('min', String(state.priceMin))
  if (state.priceMax !== null) out.set('max', String(state.priceMax))
  if (state.sort !== 'featured') out.set('sort', state.sort)
  return out
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const anyMatch = (selected: string[], value: string) => selected.some((s) => same(s, value))

/** `skip` leaves one facet out, which is how facet counts are computed. */
export function applyFilters(products: Product[], f: FilterState, skip?: FacetKey): Product[] {
  return products.filter((p) => {
    if (skip !== 'availability' && f.availability.length) {
      const state: Availability = isSoldOut(p) ? 'out' : 'in'
      if (!f.availability.includes(state)) return false
    }
    if (skip !== 'sizes' && f.sizes.length) {
      if (!p.variants.some((v) => anyMatch(f.sizes, v.size) && isVariantAvailable(v))) return false
    }
    if (skip !== 'colors' && f.colors.length && !p.colors.some((c) => anyMatch(f.colors, c.name)))
      return false
    if (skip !== 'fabrics' && f.fabrics.length && !anyMatch(f.fabrics, p.fabric)) return false
    if (skip !== 'styles' && f.styles.length && !anyMatch(f.styles, p.style)) return false
    if (skip !== 'categories' && f.categories.length && !anyMatch(f.categories, p.category)) return false
    if (skip !== 'price') {
      if (f.priceMin !== null && p.price < f.priceMin) return false
      if (f.priceMax !== null && p.price > f.priceMax) return false
    }
    return true
  })
}

export function sortProducts(products: Product[], sort: SortKey): Product[] {
  const list = [...products]
  const featured = (a: Product, b: Product) => a.sortOrder - b.sortOrder || a.id - b.id
  switch (sort) {
    case 'newest':
      return list.sort((a, b) => b.id - a.id)
    case 'price-asc':
      return list.sort((a, b) => a.price - b.price || featured(a, b))
    case 'price-desc':
      return list.sort((a, b) => b.price - a.price || featured(a, b))
    case 'best-sellers':
      return list.sort(
        (a, b) => Number(hasBadge(b, 'Best Seller')) - Number(hasBadge(a, 'Best Seller')) || featured(a, b),
      )
    default:
      return list.sort(featured)
  }
}

export interface FacetOption {
  value: string
  count: number
  hex?: string
}

export interface Facets {
  availability: FacetOption[]
  sizes: FacetOption[]
  colors: FacetOption[]
  fabrics: FacetOption[]
  styles: FacetOption[]
  categories: FacetOption[]
}

/** Counts per option, computed with every OTHER filter applied (so choices never dead-end silently). */
export function computeFacets(products: Product[], f: FilterState): Facets {
  const count = (skip: FacetKey, keyFn: (p: Product) => string[]): Map<string, number> => {
    const m = new Map<string, number>()
    for (const p of applyFilters(products, f, skip))
      for (const k of new Set(keyFn(p))) if (k) m.set(k, (m.get(k) ?? 0) + 1)
    return m
  }
  const toOptions = (m: Map<string, number>, values: string[]): FacetOption[] =>
    values.map((value) => ({ value, count: m.get(value) ?? 0 }))

  const sizeCounts = count('sizes', (p) => p.variants.filter(isVariantAvailable).map((v) => v.size))
  const colorCounts = count('colors', (p) => p.colors.map((c) => c.name))
  const fabricCounts = count('fabrics', (p) => [p.fabric])
  const styleCounts = count('styles', (p) => [p.style])
  const categoryCounts = count('categories', (p) => [p.category])
  const availabilityCounts = count('availability', (p) => [isSoldOut(p) ? 'out' : 'in'])

  const hexByName = new Map<string, string>()
  for (const p of products) for (const c of p.colors) if (!hexByName.has(c.name)) hexByName.set(c.name, c.hex)

  return {
    availability: [
      { value: 'in', count: availabilityCounts.get('in') ?? 0 },
      { value: 'out', count: availabilityCounts.get('out') ?? 0 },
    ],
    sizes: toOptions(sizeCounts, sortSizes(products.flatMap((p) => p.variants.map((v) => v.size)))),
    colors: toOptions(colorCounts, uniqueSorted(products.flatMap((p) => p.colors.map((c) => c.name)))).map(
      (o) => ({
        ...o,
        hex: hexByName.get(o.value),
      }),
    ),
    fabrics: toOptions(fabricCounts, uniqueSorted(products.map((p) => p.fabric))),
    styles: toOptions(styleCounts, uniqueSorted(products.map((p) => p.style))),
    categories: toOptions(categoryCounts, uniqueSorted(products.map((p) => p.category))),
  }
}

export function priceBounds(products: Product[]): [number, number] {
  if (!products.length) return [0, 0]
  const prices = products.map((p) => p.price)
  return [Math.min(...prices), Math.max(...prices)]
}

export function activeFilterCount(f: FilterState): number {
  return (
    f.availability.length +
    f.sizes.length +
    f.colors.length +
    f.fabrics.length +
    f.styles.length +
    f.categories.length +
    (f.priceMin !== null || f.priceMax !== null ? 1 : 0)
  )
}

/** Toggle a value in one of the list filters. */
export function toggleValue(list: string[], value: string): string[] {
  return list.some((v) => same(v, value)) ? list.filter((v) => !same(v, value)) : [...list, value]
}

// ---------- collections ----------
export const ALL_COLLECTION: Collection = {
  handle: 'all',
  title: 'All Abayas',
  description: 'Every abaya from TipTop Abaya House.',
  filterField: '',
  filterValue: '',
  tileImage: '',
  showOnHome: false,
  sortOrder: 0,
}

/** Applies a Collections-tab rule (category / badge / compare_at_price / style / fabric / color). */
export function productsForCollection(products: Product[], c: Collection): Product[] {
  const values = c.filterValue
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  switch (c.filterField) {
    case 'category':
      return products.filter((p) => anyMatch(values, p.category))
    case 'badge':
      return products.filter((p) => p.badges.some((b) => anyMatch(values, b)))
    case 'compare_at_price':
      return products.filter((p) => p.compareAtPrice !== null)
    case 'style':
      return products.filter((p) => anyMatch(values, p.style))
    case 'fabric':
      return products.filter((p) => anyMatch(values, p.fabric))
    case 'color':
    case 'colour':
      return products.filter((p) => p.colors.some((col) => anyMatch(values, col.name)))
    default:
      return products
  }
}
