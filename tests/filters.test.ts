import { describe, expect, it } from 'vitest'
import {
  applyFilters,
  computeFacets,
  EMPTY_FILTERS,
  parseFilters,
  productsForCollection,
  serializeFilters,
  sortProducts,
  type FilterState,
} from '../src/lib/filters'
import type { Collection } from '../src/lib/types'
import { product, variant } from './helpers/factories'

const noor = product({
  handle: 'noor',
  price: 5490,
  category: 'Everyday',
  fabric: 'Nida',
  colors: [
    { name: 'Black', hex: '#000' },
    { name: 'Navy', hex: '#123' },
  ],
  badges: ['Best Seller'],
  variants: [
    variant({ color: 'Black', size: '52', stock: 4 }),
    variant({ color: 'Navy', size: '54', stock: 0 }),
  ],
  sortOrder: 2,
})
const laila = product({
  handle: 'laila',
  price: 11990,
  category: 'Occasion',
  fabric: 'Georgette',
  style: 'embroidered',
  colors: [{ name: 'Burgundy', hex: '#600' }],
  compareAtPrice: 13990,
  variants: [variant({ color: 'Burgundy', size: '56', stock: 0, allowBackorder: true })],
  sortOrder: 1,
})
const sold = product({
  handle: 'sold',
  price: 3990,
  category: 'Everyday',
  fabric: 'Crepe',
  variants: [variant({ size: '52', stock: 0 })],
  sortOrder: 3,
})
const all = [noor, laila, sold]
const f = (over: Partial<FilterState>): FilterState => ({ ...EMPTY_FILTERS, ...over })
const handles = (list: { handle: string }[]) => list.map((p) => p.handle)

describe('URL ⇄ filters', () => {
  it('parses comma-separated values and ignores unknown ones', () => {
    const state = parseFilters(
      new URLSearchParams('size=52,54&color=Black&availability=in,maybe&min=3000&max=abc&sort=bogus'),
    )
    expect(state.sizes).toEqual(['52', '54'])
    expect(state.colors).toEqual(['Black'])
    expect(state.availability).toEqual(['in'])
    expect(state.priceMin).toBe(3000)
    expect(state.priceMax).toBeNull()
    expect(state.sort).toBe('featured')
  })

  it('round-trips and omits defaults', () => {
    const state = f({ sizes: ['52'], fabrics: ['Nida', 'Crepe'], priceMax: 8000, sort: 'price-asc' })
    const qs = serializeFilters(state)
    expect(qs.toString()).toBe('size=52&fabric=Nida%2CCrepe&max=8000&sort=price-asc')
    expect(parseFilters(qs)).toEqual(state)
    expect(serializeFilters(EMPTY_FILTERS).toString()).toBe('')
  })

  it('keeps unrelated params such as q', () => {
    expect(serializeFilters(f({ sizes: ['54'] }), new URLSearchParams('q=black&size=99')).toString()).toBe(
      'q=black&size=54',
    )
  })
})

describe('applyFilters', () => {
  it('returns everything for empty filters', () => {
    expect(applyFilters(all, EMPTY_FILTERS)).toHaveLength(3)
  })

  it('filters by availability (a back-orderable item counts as in stock)', () => {
    expect(handles(applyFilters(all, f({ availability: ['in'] })))).toEqual(['noor', 'laila'])
    expect(handles(applyFilters(all, f({ availability: ['out'] })))).toEqual(['sold'])
  })

  it('filters by size using only sizes that can be bought', () => {
    expect(handles(applyFilters(all, f({ sizes: ['52'] })))).toEqual(['noor']) // sold-out 52 excluded
    expect(handles(applyFilters(all, f({ sizes: ['54'] })))).toEqual([]) // Navy 54 has no stock
    expect(handles(applyFilters(all, f({ sizes: ['56'] })))).toEqual(['laila']) // back-order
  })

  it('matches colour, fabric, category and style case-insensitively', () => {
    expect(handles(applyFilters(all, f({ colors: ['navy'] })))).toEqual(['noor'])
    expect(handles(applyFilters(all, f({ fabrics: ['georgette'] })))).toEqual(['laila'])
    expect(handles(applyFilters(all, f({ categories: ['everyday'] })))).toEqual(['noor', 'sold'])
    expect(handles(applyFilters(all, f({ styles: ['EMBROIDERED'] })))).toEqual(['laila'])
  })

  it('combines filters with AND and values inside one filter with OR', () => {
    expect(handles(applyFilters(all, f({ categories: ['Everyday'], fabrics: ['Nida', 'Crepe'] })))).toEqual([
      'noor',
      'sold',
    ])
    expect(handles(applyFilters(all, f({ categories: ['Everyday'], fabrics: ['Nida'] })))).toEqual(['noor'])
  })

  it('applies an inclusive price range', () => {
    expect(handles(applyFilters(all, f({ priceMin: 3990, priceMax: 5490 })))).toEqual(['noor', 'sold'])
    expect(handles(applyFilters(all, f({ priceMin: 6000 })))).toEqual(['laila'])
  })

  it('can skip one facet (used for facet counts)', () => {
    const state = f({ fabrics: ['Nida'], categories: ['Occasion'] })
    expect(applyFilters(all, state)).toHaveLength(0)
    expect(handles(applyFilters(all, state, 'fabrics'))).toEqual(['laila'])
  })
})

describe('sortProducts', () => {
  it('sorts by price both ways and does not mutate the input', () => {
    const before = handles(all)
    expect(handles(sortProducts(all, 'price-asc'))).toEqual(['sold', 'noor', 'laila'])
    expect(handles(sortProducts(all, 'price-desc'))).toEqual(['laila', 'noor', 'sold'])
    expect(handles(all)).toEqual(before)
  })

  it('features by sort order, best sellers first, newest by id', () => {
    expect(handles(sortProducts(all, 'featured'))).toEqual(['laila', 'noor', 'sold'])
    expect(handles(sortProducts(all, 'best-sellers'))[0]).toBe('noor')
    expect(handles(sortProducts(all, 'newest'))).toEqual(['sold', 'laila', 'noor'])
  })
})

describe('computeFacets', () => {
  it('counts options as if their own facet were not applied', () => {
    const facets = computeFacets(all, f({ categories: ['Occasion'] }))
    const category = facets.categories.find((o) => o.value === 'Everyday')
    expect(category?.count).toBe(2) // still shown with its count while Occasion is selected
  })
})

describe('collections', () => {
  const rule = (filterField: string, filterValue: string): Collection => ({
    handle: 'c',
    title: 'C',
    description: '',
    filterField,
    filterValue,
    tileImage: '',
    showOnHome: false,
    sortOrder: 0,
  })
  it('applies a category rule with several values', () => {
    expect(handles(productsForCollection(all, rule('category', 'Everyday, Occasion')))).toEqual([
      'noor',
      'laila',
      'sold',
    ])
  })
  it('applies badge and sale rules', () => {
    expect(handles(productsForCollection(all, rule('badge', 'Best Seller')))).toEqual(['noor'])
    expect(handles(productsForCollection(all, rule('compare_at_price', '')))).toEqual(['laila'])
  })
})
