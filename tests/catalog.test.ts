import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import parsedSnapshot from '../src/data/catalog.parsed.json'
import rawSnapshot from '../src/data/catalog.snapshot.json'
import { parseCatalog, toBool } from '../src/lib/catalog'
import {
  colorSlug,
  defaultColor,
  imagesForColor,
  isSoldOut,
  lowStockMessage,
  sizesAvailableFor,
} from '../src/lib/product'
import { readSettings } from '../src/lib/settings'
import { product, variant } from './helpers/factories'

type Row = Record<string, unknown>
const clone = () =>
  structuredClone(rawSnapshot) as unknown as Row & {
    products: Row[]
    inventory: Row[]
    collections: Row[]
    banners: Row[]
    reviews: Row[]
    settings: Row
  }

afterEach(() => vi.restoreAllMocks())

describe('sample catalogue (the data the store ships with)', () => {
  const catalog = parseCatalog(rawSnapshot)

  it('loads every tab', () => {
    expect(catalog.products.length).toBeGreaterThanOrEqual(20)
    expect(catalog.collections.length).toBeGreaterThan(0)
    expect(catalog.cities.length).toBeGreaterThan(0)
    expect(catalog.settings.store_name).toBeTruthy()
  })

  it('gives every product a unique handle, a price and at least one photo', () => {
    const handles = catalog.products.map((p) => p.handle)
    expect(new Set(handles).size).toBe(handles.length)
    for (const p of catalog.products) {
      expect(p.price, p.handle).toBeGreaterThan(0)
      expect(p.images.length, p.handle).toBeGreaterThan(0)
      if (p.compareAtPrice !== null) expect(p.compareAtPrice, p.handle).toBeGreaterThan(p.price)
    }
  })

  it('has unique variant SKUs and every variant matches a real colour and size', () => {
    const skus = catalog.products.flatMap((p) => p.variants.map((v) => v.sku))
    expect(new Set(skus).size).toBe(skus.length)
    for (const p of catalog.products) {
      expect(p.variants.length, p.handle).toBeGreaterThan(0)
      const colours = new Set(p.colors.map((c) => c.name))
      for (const v of p.variants) {
        expect(colours.has(v.color), `${v.sku} colour`).toBe(true)
        expect(p.sizes.includes(v.size), `${v.sku} size`).toBe(true)
        expect(v.stock).toBeGreaterThanOrEqual(0)
      }
    }
  })

  it('has a photo file reference for every product image', () => {
    for (const p of catalog.products)
      for (const img of p.images)
        expect(img.startsWith('/') || /^https?:/.test(img), `${p.handle}: ${img}`).toBe(true)
  })

  it('has every local photo and banner on disk', () => {
    const paths = [
      ...catalog.products.flatMap((p) => p.images),
      ...catalog.banners.flatMap((b) => [b.desktopImage, b.mobileImage]),
      ...catalog.collections.map((c) => c.tileImage),
    ].filter((src) => src.startsWith('/'))
    for (const src of paths) expect(existsSync(join(process.cwd(), 'public', src)), src).toBe(true)
  })

  it('gives each colour at least one photo, and never shows another colour’s photo for it', () => {
    for (const p of catalog.products) {
      for (const c of p.colors) {
        const own = imagesForColor(p, c.name)
        const key = `-${colorSlug(c.name)}-`
        expect(own.length, `${p.handle} / ${c.name}`).toBeGreaterThan(0)
        for (const img of own) expect(img.toLowerCase(), `${p.handle} / ${c.name}`).toContain(key)
        // the colour's photos must be exactly the files named for it (no "dusty-blue" file matching "blue")
        const named = p.images.filter((i) => i.toLowerCase().includes(key))
        expect(own.length, `${p.handle} / ${c.name}`).toBe(named.length)
      }
    }
  })

  it('points every collection tile and banner at something that exists in the data', () => {
    for (const c of catalog.collections) {
      if (c.filterField === 'category')
        expect(
          catalog.products.some((p) =>
            c.filterValue
              .split(',')
              .map((s) => s.trim())
              .includes(p.category),
          ),
          c.handle,
        ).toBe(true)
    }
  })

  it('reads settings, hiding payment methods whose details are blank', () => {
    const s = readSettings(catalog.settings)
    expect(s.payments.map((p) => p.method)).toEqual(['cod'])
    expect(s.pricing.deliveryFee).toBe(200)
    expect(s.pricing.freeDeliveryThreshold).toBe(5000)
    const withBank = readSettings({
      ...catalog.settings,
      bank_name: 'HBL',
      bank_account_number: '123',
      jazzcash_number: '0300 1234567',
    })
    expect(withBank.payments.map((p) => p.method)).toEqual(['cod', 'bank', 'jazzcash'])
  })
})

describe('pre-parsed snapshot (what the browser renders from first)', () => {
  it('is exactly what parseCatalog makes of the raw snapshot, so the two files can never drift apart', () => {
    // If this fails, run: npm run snapshot:parse
    expect(parsedSnapshot).toEqual(JSON.parse(JSON.stringify(parseCatalog(rawSnapshot))))
  })
})

describe('parseCatalog is forgiving about bad data', () => {
  it('skips a bad row with a console warning instead of crashing the page', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const raw = clone()
    const total = raw.products.length
    raw.products[0] = { ...raw.products[0], title: '' }
    const c = parseCatalog(raw)
    expect(c.products).toHaveLength(total - 1)
    expect(warn).toHaveBeenCalledOnce()
    expect(String(warn.mock.calls[0][0])).toContain('Products row 2 skipped')
  })

  it('hides rows whose Active checkbox is blank (raw sheet data) but keeps rows when the column is absent (API data)', () => {
    const raw = clone()
    raw.products[0] = { ...raw.products[0], active: '' }
    raw.products[1] = { ...raw.products[1], active: 'TRUE' }
    const hidden = parseCatalog(raw).products.map((p) => p.handle)
    expect(hidden).not.toContain(String(raw.products[0].handle))
    expect(hidden).toContain(String(raw.products[1].handle))
    const apiRow = clone()
    for (const p of apiRow.products) delete p.active
    expect(parseCatalog(apiRow).products).toHaveLength(apiRow.products.length)
  })

  it('does not mix up rows when an earlier row is dropped (index drift)', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const raw = clone()
    raw.banners = [
      { id: 'a', placement: 'bogus', desktop_image: '/x.jpg', active: 'TRUE' },
      { id: 'b', placement: 'hero', desktop_image: '/y.jpg', active: '' },
      { id: 'c', placement: 'hero', desktop_image: '/z.jpg', active: 'TRUE' },
    ]
    expect(parseCatalog(raw).banners.map((b) => b.id)).toEqual(['c'])
  })

  it('shows only approved reviews', () => {
    const raw = clone()
    raw.reviews = [
      { id: 'r1', product_handle: 'noor-abaya', name: 'A', rating: '5', text: 'Great', approved: 'TRUE' },
      {
        id: 'r2',
        product_handle: 'noor-abaya',
        name: 'B',
        rating: '1',
        text: 'Not yet approved',
        approved: '',
      },
    ]
    expect(parseCatalog(raw).reviews.map((r) => r.id)).toEqual(['r1'])
  })

  it('rejects a response that is not an object', () => {
    expect(() => parseCatalog(null)).toThrow()
  })

  it('coerces checkbox text', () => {
    expect([
      toBool('TRUE'),
      toBool('true'),
      toBool(true),
      toBool('FALSE'),
      toBool(''),
      toBool(undefined),
    ]).toEqual([true, true, true, false, false, false])
  })
})

describe('product helpers', () => {
  const p = product({
    colors: [
      { name: 'Black', hex: '#000' },
      { name: 'Navy', hex: '#123' },
    ],
    images: ['/a/p-black-1.jpg', '/a/p-black-2.jpg', '/a/p-navy-1.jpg'],
    variants: [
      variant({ color: 'Black', size: '52', stock: 0 }),
      variant({ color: 'Black', size: '54', stock: 2 }),
      variant({ color: 'Navy', size: '52', stock: 9 }),
    ],
  })

  it('shows the photos for the chosen colour and falls back to all photos', () => {
    expect(imagesForColor(p, 'Black')).toHaveLength(2)
    expect(imagesForColor(p, 'Navy')).toEqual(['/a/p-navy-1.jpg'])
    expect(imagesForColor(p, 'Green')).toHaveLength(3)
  })

  it('knows which sizes can be bought per colour', () => {
    expect([...sizesAvailableFor(p, 'Black')]).toEqual(['54'])
    expect([...sizesAvailableFor(p, 'Navy')]).toEqual(['52'])
  })

  it('warns about low stock only for 1–3 left', () => {
    expect(lowStockMessage(p, 'Black', '54')).toBe('Only 2 left in size 54')
    expect(lowStockMessage(p, 'Navy', '52')).toBeNull()
    expect(lowStockMessage(p, 'Black', '52')).toBeNull()
  })

  it('opens on a colour that is in stock', () => {
    const soldFirst = product({
      colors: [
        { name: 'Black', hex: '#000' },
        { name: 'Navy', hex: '#123' },
      ],
      variants: [variant({ color: 'Black', stock: 0 }), variant({ color: 'Navy', stock: 3 })],
    })
    expect(defaultColor(soldFirst)).toBe('Navy')
  })

  it('treats back-orderable stock as available', () => {
    expect(isSoldOut(product({ variants: [variant({ stock: 0, allowBackorder: true })] }))).toBe(false)
    expect(isSoldOut(product({ variants: [variant({ stock: 0 })] }))).toBe(true)
  })
})
