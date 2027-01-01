import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { calculateTotals } from '../src/lib/pricing'
import { createEnv, SCREENSHOT, type Cell } from './helpers/appsScriptEnv'

const SKU = 'TT-ABY-001-WHI-58' // Classic Abaya 001, White, size 58 (stock set to 10 by the harness)
const PRICE = 7500 // its real price in the Products tab (design-details.json)
/** A product priced below Rs 5,000: Rs 4,500 (e.g. Georgette uppers). */
const CHEAP = 4500
function cheapSku(env: ReturnType<typeof createEnv>): string {
  const product = env
    .sheet('Products')
    .records()
    .find((r) => r.price === CHEAP)
  if (!product) throw new Error('no Rs 4,500 sample product found')
  const row = env
    .sheet('Inventory')
    .records()
    .find((r) => String(r.variant_sku).startsWith(`${String(product.sku)}-`))
  if (!row) throw new Error('inventory for the cheap sample product not found')
  env.setStock(String(row.variant_sku), 10)
  return String(row.variant_sku)
}

const stockOf = (env: ReturnType<typeof createEnv>, sku: string) =>
  Number(env.sheet('Inventory').find('variant_sku', sku)?.stock)

describe('catalogue', () => {
  it('returns active products with their variants and only approved reviews', () => {
    const env = createEnv()
    env
      .sheet('Reviews')
      .appendRow([
        'R1',
        'classic-abaya-001',
        'Sana',
        'Lahore',
        5,
        'Lovely fabric and fit',
        '',
        true,
        true,
        '2026-01-01',
      ])
    env
      .sheet('Reviews')
      .appendRow([
        'R2',
        'classic-abaya-001',
        'Bot',
        'X',
        1,
        'Not approved yet',
        '',
        false,
        false,
        '2026-01-02',
      ])
    env.sheet('Products').set('handle', 'classic-abaya-003', 'active', false)

    const catalog = env.get({ action: 'catalog' }) as {
      products: { handle: string; variants: unknown[] }[]
      reviews: { id: string }[]
      settings: Record<string, string>
    }
    expect(catalog.products).toHaveLength(278)
    expect(catalog.products.find((p) => p.handle === 'classic-abaya-003')).toBeUndefined()
    expect(catalog.products.find((p) => p.handle === 'classic-abaya-001')?.variants.length).toBe(1)
    expect(catalog.reviews.map((r) => r.id)).toEqual(['R1'])
  })

  it('never exposes orders, newsletter e-mails or private settings', () => {
    const env = createEnv()
    env.order()
    env.sheet('Settings').appendRow(['private_telegram', 'SECRET', ''])
    env.api.doGet({ parameter: { action: 'ping' } })
    const text = JSON.stringify(env.get({ action: 'catalog' }))
    expect(text).not.toContain('ayesha@example.com')
    expect(text).not.toContain('SECRET')
    expect(text).not.toContain('items_json')
  })

  it('splits a catalogue bigger than 100 KB across cache keys and serves it back intact', () => {
    const env = createEnv()
    const products = env.sheet('Products')
    const template = products.values[1]
    for (let i = 0; i < 300; i++)
      products.values.push(template.map((c, ci) => (ci === 1 ? `bulk-${i}` : c)) as Cell[])
    const first = JSON.stringify(env.get({ action: 'catalog' }))
    expect(first.length).toBeGreaterThan(100 * 1024)
    expect(env.cacheKeys().filter((k) => k.startsWith('tt_catalog_v1_')).length).toBeGreaterThan(2)
    expect(JSON.stringify(env.get({ action: 'catalog' }))).toBe(first)
  })

  it('clears the cache after an order so stock is fresh', () => {
    const env = createEnv()
    env.get({ action: 'catalog' })
    expect(env.cacheKeys().length).toBeGreaterThan(0)
    env.order()
    expect(env.cacheKeys().some((k) => k.startsWith('tt_catalog_v1_'))).toBe(false)
  })
})

describe('placing an order', () => {
  it('recomputes the price from the Sheet and ignores everything the browser says about money', () => {
    const env = createEnv()
    const res = env.order({
      total: 1,
      subtotal: 1,
      delivery_fee: 0,
      items: [{ variant_sku: SKU, qty: 2, hijab: false, price: 1, unit_price: 1, line_total: 1 }],
    }) as { ok: boolean; total: number; subtotal: number; items: { unit_price: number }[]; order_id: string }
    expect(res.ok).toBe(true)
    expect(res.items[0].unit_price).toBe(PRICE)
    expect(res.subtotal).toBe(PRICE * 2)
    expect(res.total).toBe(PRICE * 2 + 300) // only Karachi is free, also for big orders
    expect(res.order_id).toMatch(/^TT-\d{6}-[A-HJ-NP-Z2-9]{4}$/)
  })

  it('writes one row, normalises the phone, decrements stock and e-mails the owner', () => {
    const env = createEnv()
    const res = env.order({ items: [{ variant_sku: SKU, qty: 3, hijab: false }] }) as { order_id: string }
    const rows = env.sheet('Orders').records()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      order_id: res.order_id,
      status: 'New',
      phone: '923001234567',
      city: 'Lahore',
      payment_method: 'cod',
      source: 'web',
    })
    expect(JSON.parse(String(rows[0].items_json))[0]).toMatchObject({ sku: SKU, qty: 3, unit_price: PRICE })
    expect(stockOf(env, SKU)).toBe(7)
    expect(env.mails).toHaveLength(1)
    expect(env.mails[0].subject).toContain(res.order_id)
    expect(env.mails[0].to).toBe('owner@example.com')
  })

  it('adds delivery below the free-delivery threshold and counts the hijab add-on towards it', () => {
    const env = createEnv()
    const sku = cheapSku(env) // Rs 4,500
    const plain = env.order({ items: [{ variant_sku: sku, qty: 1, hijab: false }] }) as {
      total: number
      delivery_fee: number
    }
    expect(plain.delivery_fee).toBe(300)
    expect(plain.total).toBe(CHEAP + 300)

    const env2 = createEnv()
    env2.setSetting('free_delivery_threshold', 4900) // between 4,500 and 4,999
    const sku2 = cheapSku(env2)
    const withHijab = env2.order({ items: [{ variant_sku: sku2, qty: 1, hijab: true }] }) as {
      total: number
      delivery_fee: number
      subtotal: number
    }
    expect(withHijab.subtotal).toBe(CHEAP + 499)
    expect(withHijab.delivery_fee).toBe(0) // 4,999 ≥ 4,900
    expect(withHijab.total).toBe(CHEAP + 499)
  })

  it('charges the COD fee only for cash on delivery', () => {
    const env = createEnv()
    env.setSetting('cod_fee', 150)
    const cod = env.order() as { cod_fee: number; total: number }
    expect(cod.cod_fee).toBe(150)
    expect(cod.total).toBe(PRICE + 300 + 150)

    const bank = env.order({
      payment_method: 'bank',
      payment_ref: 'TXN123456',
      customer: {
        name: 'Ayesha Khan',
        phone: '0301 7654321',
        city: 'Lahore',
        address: 'House 12, Street 4, DHA Phase 5',
      },
    }) as { cod_fee: number; total: number }
    expect(bank.cod_fee).toBe(0)
    expect(bank.total).toBe(PRICE + 300)
  })

  it('matches the front-end price calculation exactly', () => {
    const cfg = { deliveryFee: 300, freeDeliveryThreshold: 0, codFee: 150, hijabAddonPrice: 499 }
    const cases: { qty: number; hijab: boolean; method: 'cod' | 'bank' }[] = [
      { qty: 1, hijab: false, method: 'cod' },
      { qty: 2, hijab: true, method: 'cod' },
      { qty: 1, hijab: true, method: 'bank' },
    ]
    for (const c of cases) {
      const env = createEnv()
      env.setSetting('cod_fee', 150)
      const sku = cheapSku(env)
      const server = env.order({
        payment_method: c.method,
        payment_ref: c.method === 'bank' ? 'TXN998877' : '',
        items: [{ variant_sku: sku, qty: c.qty, hijab: c.hijab }],
      }) as { total: number }
      const client = calculateTotals([{ unitPrice: CHEAP, qty: c.qty, hijab: c.hijab }], cfg, c.method)
      expect(server.total).toBe(client.total)
    }
  })

  it('rejects the whole order and changes nothing when any line is out of stock', () => {
    const env = createEnv()
    const sku = cheapSku(env)
    env.setStock(sku, 1)
    const res = env.order({
      items: [
        { variant_sku: SKU, qty: 1, hijab: false },
        { variant_sku: sku, qty: 2, hijab: false },
      ],
    }) as {
      ok: boolean
      code: string
      line_errors: { variant_sku: string; available: number; message: string }[]
    }
    expect(res.ok).toBe(false)
    expect(res.code).toBe('line_errors')
    expect(res.line_errors).toHaveLength(1)
    expect(res.line_errors[0]).toMatchObject({ variant_sku: sku, available: 1 })
    expect(res.line_errors[0].message).toContain('Only 1 left')
    expect(stockOf(env, SKU)).toBe(10) // untouched
    expect(stockOf(env, sku)).toBe(1)
    expect(env.sheet('Orders').records()).toHaveLength(0)
  })

  it('reports a sold-out size and an unknown SKU per line', () => {
    const env = createEnv()
    env.setStock(SKU, 0)
    const res = env.order({
      items: [
        { variant_sku: SKU, qty: 1, hijab: false },
        { variant_sku: 'NOPE-123', qty: 1, hijab: false },
      ],
    }) as { line_errors: { variant_sku: string; message: string }[] }
    expect(res.line_errors.map((e) => e.variant_sku).sort()).toEqual(['NOPE-123', SKU].sort())
    expect(res.line_errors.find((e) => e.variant_sku === SKU)?.message).toContain('sold out')
  })

  it('accepts made-to-order variants (back-order allowed) and quotes the longer delivery time', () => {
    const env = createEnv()
    // The shipped catalogue is all ready-to-ship, so turn one product into a made-to-order one for this test.
    env.sheet('Products').set('handle', 'classic-abaya-001', 'stock_status', 'made_to_order')
    env.setStock(SKU, 0, true)
    const res = env.order({ items: [{ variant_sku: SKU, qty: 1, hijab: false }] }) as {
      ok: boolean
      eta: string
    }
    expect(res.ok).toBe(true)
    expect(res.eta).toBe('10\u201312 working days')
  })

  it('rejects an item whose product has been switched off', () => {
    const env = createEnv()
    env.sheet('Products').set('handle', 'classic-abaya-001', 'active', false)
    const res = env.order() as { ok: boolean; code: string }
    expect(res.ok).toBe(false)
    expect(res.code).toBe('line_errors')
  })

  it('estimates delivery as dispatch days + city days, and understands a Sheets-mangled date', () => {
    const env = createEnv()
    const karachi = env.order({
      customer: {
        name: 'Ayesha Khan',
        phone: '0300 1234567',
        city: 'Karachi',
        address: 'Flat 4, Block 7, Gulshan',
      },
    }) as { eta: string }
    expect(karachi.eta).toBe('4\u20136 working days') // 2–3 dispatch + 2–3 transit

    // typing "3-5" into Sheets stores the DATE 5 March: the script reads it back as 3–5
    const env2 = createEnv()
    const lahore = env2.sheet('Cities').find('city', 'Lahore')!
    expect(lahore).toBeDefined()
    env2.sheet('Cities').set('city', 'Lahore', 'delivery_days', new Date(2026, 2, 5))
    const res = env2.order() as { eta: string }
    expect(res.eta).toBe('5\u20138 working days')
  })

  it('handles the "Other" city option and the cash-on-delivery switch per city', () => {
    const env = createEnv()
    const other = env.order({
      customer: {
        name: 'Ayesha Khan',
        phone: '0300 1234567',
        city: 'Chitral',
        address: 'Main bazaar, near the polo ground',
      },
    }) as { ok: boolean; city: string }
    expect(other.ok).toBe(true)
    expect(other.city).toBe('Chitral')

    env.setSetting('allow_other_cities', false)
    const blocked = env.order({
      customer: {
        name: 'Ayesha Khan',
        phone: '0300 7654321',
        city: 'Chitral',
        address: 'Main bazaar, near the polo ground',
      },
    }) as { ok: boolean }
    expect(blocked.ok).toBe(false)

    env.sheet('Cities').set('city', 'Quetta', 'cod_available', false)
    const noCod = env.order({
      customer: {
        name: 'Ayesha Khan',
        phone: '0302 1111111',
        city: 'quetta',
        address: 'Jinnah Road, near the market',
      },
    }) as { ok: boolean; code: string }
    expect(noCod.code).toBe('cod_unavailable')
  })

  it('validates name, phone, address, quantity and payment details', () => {
    const env = createEnv()
    const base = {
      name: 'Ayesha Khan',
      phone: '0300 1234567',
      city: 'Lahore',
      address: 'House 12, Street 4, DHA Phase 5',
    }
    const code = (res: unknown) => res as { code?: string; field?: string }
    expect(code(env.order({ customer: { ...base, name: 'A' } })).field).toBe('name')
    expect(code(env.order({ customer: { ...base, phone: '0200 1234567' } })).field).toBe('phone')
    expect(code(env.order({ customer: { ...base, phone: '12345' } })).field).toBe('phone')
    expect(code(env.order({ customer: { ...base, address: 'short' } })).field).toBe('address')
    expect(code(env.order({ customer: { ...base, email: 'not-an-email' } })).field).toBe('email')
    expect(code(env.order({ items: [{ variant_sku: SKU, qty: 6, hijab: false }] })).code).toBe('validation')
    expect(code(env.order({ items: [{ variant_sku: SKU, qty: 0, hijab: false }] })).code).toBe('validation')
    expect(code(env.order({ items: [] })).code).toBe('validation')
    expect(code(env.order({ payment_method: 'jazzcash', payment_ref: '' })).field).toBe('payment_ref')
    expect(code(env.order({ payment_method: 'crypto' })).field).toBe('payment_method')
    expect(env.sheet('Orders').records()).toHaveLength(0)
  })

  it('accepts every common way of writing a Pakistani mobile number', () => {
    const env = createEnv()
    for (const ok of [
      '03001234567',
      '0300 1234567',
      '0300-1234567',
      '+923001234567',
      '+92 300 1234567',
      '923001234567',
    ]) {
      expect(env.api.normalizePhone_(ok)).toBe('923001234567')
    }
    for (const bad of ['', '0300123456', '030012345678', '0200 1234567', '+913001234567', 'abcdefghijk']) {
      expect(env.api.normalizePhone_(bad)).toBeNull()
    }
  })

  it('silently drops bot submissions that fill the honeypot', () => {
    const env = createEnv()
    const res = env.order({ website: 'http://spam.example' }) as { ok: boolean }
    expect(res.ok).toBe(true)
    expect(env.sheet('Orders').records()).toHaveLength(0)
    expect(env.mails).toHaveLength(0)
    expect(stockOf(env, SKU)).toBe(10)
  })

  it('limits each phone number to 3 orders per 10 minutes', () => {
    const env = createEnv()
    for (let i = 0; i < 3; i++) expect((env.order() as { ok: boolean }).ok).toBe(true)
    const fourth = env.order() as { ok: boolean; code: string }
    expect(fourth).toMatchObject({ ok: false, code: 'rate_limited' })
    expect(env.sheet('Orders').records()).toHaveLength(3)
  })

  it('refuses oversized and malformed bodies', () => {
    const env = createEnv()
    expect(env.postRaw('x'.repeat(20001))).toMatchObject({ ok: false, code: 'too_large' })
    expect(env.postRaw('{not json')).toMatchObject({ ok: false, code: 'bad_request' })
    expect(env.postRaw('')).toMatchObject({ ok: false, code: 'bad_request' })
    expect(env.post({ action: 'drop-tables' })).toMatchObject({ ok: false, code: 'bad_request' })
  })
})

describe('order tracking', () => {
  it('needs both the order number and the phone, and reveals only status data', () => {
    const env = createEnv()
    const { order_id } = env.order() as { order_id: string }
    env.sheet('Orders').set('order_id', order_id, 'status', 'Dispatched')
    env.sheet('Orders').set('order_id', order_id, 'tracking_number', 'CN-778899')

    const ok = env.get({ action: 'track', order_id, phone: '+92 300 1234567' }) as Record<string, unknown>
    expect(ok).toMatchObject({
      ok: true,
      order_id,
      status: 'Dispatched',
      tracking_number: 'CN-778899',
      city: 'Lahore',
    })
    expect(JSON.stringify(ok)).not.toContain('DHA') // no address
    expect(JSON.stringify(ok)).not.toContain('ayesha@example.com') // no e-mail

    expect(env.get({ action: 'track', order_id, phone: '0333 0000000' })).toMatchObject({
      ok: false,
      code: 'not_found',
    })
    expect(env.get({ action: 'track', order_id: 'TT-000000-AAAA', phone: '0300 1234567' })).toMatchObject({
      ok: false,
      code: 'not_found',
    })
    expect(env.get({ action: 'track', order_id })).toMatchObject({ ok: false })
  })

  it('rate-limits repeated lookups', () => {
    const env = createEnv()
    let last: Record<string, unknown> = {}
    for (let i = 0; i < 12; i++)
      last = env.get({ action: 'track', order_id: `TT-000000-AB${i}`, phone: '0300 1234567' })
    expect(last).toMatchObject({ ok: false, code: 'rate_limited' })
  })
})

describe('newsletter and reviews', () => {
  it('stores each e-mail once and ignores the honeypot', () => {
    const env = createEnv()
    expect(env.post({ action: 'newsletter', email: 'Sana@Example.com', source: 'footer' })).toEqual({
      ok: true,
    })
    expect(env.post({ action: 'newsletter', email: 'sana@example.com', source: 'home' })).toEqual({
      ok: true,
    })
    expect(env.post({ action: 'newsletter', email: 'bot@example.com', website: 'x' })).toEqual({ ok: true })
    expect(
      env
        .sheet('Newsletter')
        .records()
        .map((r) => r.email),
    ).toEqual(['sana@example.com'])
    expect(env.post({ action: 'newsletter', email: 'nope' })).toMatchObject({ ok: false })
  })

  it('saves reviews as unapproved and unverified, and validates them', () => {
    const env = createEnv()
    const good = {
      action: 'review',
      product_handle: 'classic-abaya-001',
      name: 'Sana',
      city: 'Lahore',
      rating: 5,
      text: 'Beautiful fabric, fits perfectly.',
      photo_url: '',
    }
    expect(env.post(good)).toEqual({ ok: true })
    const saved = env.sheet('Reviews').records()
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({
      product_handle: 'classic-abaya-001',
      rating: 5,
      approved: false,
      verified: false,
    })

    expect(env.post({ ...good, name: 'Sara', rating: 9 })).toMatchObject({ ok: false, field: 'rating' })
    expect(env.post({ ...good, name: 'Sara', text: 'short' })).toMatchObject({ ok: false, field: 'text' })
    expect(env.post({ ...good, name: 'Sara', product_handle: 'ghost' })).toMatchObject({ ok: false })
    expect(env.post({ ...good, name: 'Sara', photo_url: 'http://insecure.example/x.jpg' })).toMatchObject({
      ok: false,
      field: 'photo_url',
    })
    expect(env.sheet('Reviews').records()).toHaveLength(1)

    // an unapproved review never reaches the public catalogue
    const catalog = env.get({ action: 'catalog' }) as { reviews: unknown[] }
    expect(catalog.reviews).toHaveLength(0)
  })
})

describe('building the Sheet from the menu (no CSV import)', () => {
  it('creates every tab with its headers and the starter data in a blank spreadsheet', () => {
    const env = createEnv({ blank: true })
    env.call('menuCreateTabs')
    expect(env.tabNames().sort()).toEqual(
      [
        'Banners',
        'Chats',
        'Cities',
        'Collections',
        'Inventory',
        'Newsletter',
        'Orders',
        'Products',
        'Reviews',
        'Settings',
        'Users',
      ].sort(),
    ) // Sheet1 is removed
    expect(env.sheet('Products').records()).toHaveLength(279)
    expect(env.sheet('Cities').records().length).toBeGreaterThan(20)
    expect(env.sheet('Orders').values[0]).toContain('order_id')
    expect(env.alerts.join('\n')).toContain('Created:')
  })

  it('generates the same inventory as the CSV, and the site can then take an order', () => {
    const env = createEnv({ blank: true })
    env.call('menuCreateTabs')
    const csv = createEnv()
    const mine = env.sheet('Inventory').records()
    const expected = csv.sheet('Inventory').records()
    expect(mine).toHaveLength(expected.length)
    expect(mine.map((r) => r.variant_sku).sort()).toEqual(expected.map((r) => r.variant_sku).sort())
    const catalog = env.get({ action: 'catalog' }) as { products: unknown[] }
    expect(catalog.products).toHaveLength(279)
    const res = env.order({ items: [{ variant_sku: 'TT-ABY-001-WHI-58', qty: 1, hijab: false }] }) as {
      ok: boolean
    }
    expect(res.ok).toBe(true)
  })

  it('never overwrites tabs that already have data, and running it twice changes nothing', () => {
    const env = createEnv()
    env.sheet('Products').set('handle', 'classic-abaya-001', 'price', 1234)
    env.call('menuCreateTabs')
    expect(env.sheet('Products').find('handle', 'classic-abaya-001')?.price).toBe(1234)
    const before = env.sheet('Inventory').records().length
    env.call('menuCreateTabs')
    expect(env.sheet('Inventory').records()).toHaveLength(before)
  })

  it('adds Inventory rows only for new colours and sizes, with unique SKUs', () => {
    const env = createEnv()
    env.sheet('Products').appendRow(
      env.sheet('Products').values[0].map((h) => {
        const row: Record<string, Cell> = {
          id: 99,
          handle: 'new-abaya',
          title: 'New',
          sku: 'TT-ABY-099',
          colors: 'Dusty Blue,Deep Blue',
          sizes: '52,54',
          price: 6000,
          stock_status: 'ready_to_ship',
          active: true,
        }
        return row[String(h)] ?? ''
      }),
    )
    env.call('menuBuildInventory') // the fake prompt answers 4
    const rows = env
      .sheet('Inventory')
      .records()
      .filter((r) => r.handle === 'new-abaya')
    expect(rows.map((r) => r.variant_sku).sort()).toEqual(
      ['TT-ABY-099-DB-52', 'TT-ABY-099-DB-54', 'TT-ABY-099-DB2-52', 'TT-ABY-099-DB2-54'].sort(),
    )
    expect(rows.every((r) => r.stock === 4)).toBe(true)
    const again = env.sheet('Inventory').records().length
    env.call('menuBuildInventory')
    expect(env.sheet('Inventory').records()).toHaveLength(again)
  })
})

describe('add new products only', () => {
  it('adds the missing products and their stock rows, and leaves existing prices and stock alone', () => {
    const env = createEnv()
    const products = env.sheet('Products')
    const inventory = env.sheet('Inventory')
    const total = products.records().length
    const isNew = (v: Cell) => String(v).startsWith('sleeve-cut-dana-abaya-')
    // the Sheet as it was before the new arrivals, with the owner's own edits
    products.values = products.values.filter((r) => !isNew(r[1]))
    inventory.values = inventory.values.filter((r) => !isNew(r[1]))
    expect(products.records()).toHaveLength(total - 9)
    products.set('handle', 'classic-abaya-001', 'price', 1234)
    inventory.set('variant_sku', 'TT-ABY-001-WHI-58', 'stock', 2)

    env.call('menuAddNewProducts')
    expect(products.records()).toHaveLength(total)
    expect(products.find('handle', 'classic-abaya-001')?.price).toBe(1234)
    expect(inventory.find('variant_sku', 'TT-ABY-001-WHI-58')?.stock).toBe(2)
    const added = products.find('handle', 'sleeve-cut-dana-abaya-343')
    expect(added?.price).toBe(8000)
    expect(added?.compare_at_price).toBe(10000)
    expect(added?.badges).toBe('New Year Sale')
    expect(inventory.records().filter((r) => isNew(r.handle))).toHaveLength(9)

    env.call('menuAddNewProducts')
    expect(products.records()).toHaveLength(total)
  })
})

describe('delete discontinued products', () => {
  const removed = JSON.parse(readFileSync('data/source/removed-products.json', 'utf8')) as {
    sku: string
    title: string
  }[]
  /** The Sheet as it is before the clean-up: the discontinued products are scattered between the others. */
  const before = () => {
    const env = createEnv()
    const products = env.sheet('Products')
    const inventory = env.sheet('Inventory')
    removed.forEach((r, i) => {
      const handle = r.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')
      const row = products.values[0].map((h) => ({ handle, title: r.title, sku: r.sku })[String(h)] ?? '')
      products.values.splice(1 + i * 2 + (i % 3), 0, row)
      inventory.values.splice(1 + i * 2 + (i % 3), 0, [`${r.sku}-X-58`, handle, 'X', 58, 6, false])
    })
    return env
  }

  it('deletes exactly the 80 listed products and their stock, after a backup', () => {
    const clean = createEnv()
    const env = before()
    const orders = env.sheet('Orders').records()
    expect(removed).toHaveLength(80)
    expect(env.sheet('Products').records()).toHaveLength(359)

    env.call('menuDeleteDiscontinued')
    expect(env.sheet('Products').records()).toEqual(clean.sheet('Products').records())
    expect(env.sheet('Inventory').records()).toEqual(clean.sheet('Inventory').records())
    expect(env.sheet('Orders').records()).toEqual(orders)
    const text = env.alerts.join('\n')
    expect(text).toContain('80 products and 80 Inventory rows deleted. 279 products are left.')
    for (const tab of ['Products', 'Inventory']) {
      const name = new RegExp(`Backup ${tab} [^,\\n]+`).exec(text)![0]
      expect(env.sheet(name).records()).toHaveLength(359)
    }

    // they do not come back, and running it again changes nothing
    env.call('menuAddNewProducts')
    env.call('menuDeleteDiscontinued')
    expect(env.sheet('Products').records()).toHaveLength(279)
    expect(env.alerts.at(-1)).toContain('already gone')
  })

  it('changes nothing when a title differs or a product is missing', () => {
    const renamed = before()
    renamed.sheet('Products').set('sku', removed[0].sku, 'title', 'Another abaya')
    const missing = before()
    missing.sheet('Products').values = missing.sheet('Products').values.filter((r) => r[3] !== removed[5].sku)
    for (const env of [renamed, missing]) {
      const total = env.sheet('Products').records().length
      env.call('menuDeleteDiscontinued')
      expect(env.alerts.at(-1)).toContain('Nothing was deleted')
      expect(env.sheet('Products').records()).toHaveLength(total)
      expect(env.sheet('Inventory').records()).toHaveLength(359)
    }
  })
})

describe('replace all products (one photo = one product)', () => {
  it('rewrites Products and Inventory but keeps orders, and every product has one photo and one colour', () => {
    const env = createEnv()
    // an old-style product with several colours, plus a stock edit the owner made
    env.sheet('Products').set('handle', 'classic-abaya-001', 'colors', 'White,Black')
    env.sheet('Inventory').set('variant_sku', 'TT-ABY-001-WHI-58', 'stock', 99)
    const ordersBefore = env.sheet('Orders').records().length
    env.promptAnswer = '3'
    env.call('menuReplaceProducts')
    expect(env.alerts.join('\n')).toMatch(/Done\. \d+ products and \d+ Inventory rows/)

    const products = env.sheet('Products').records()
    expect(products.length).toBeGreaterThan(250)
    for (const p of products) {
      // one photo per product, except one abaya shown front and back
      expect(String(p.images).split('|').length).toBeLessThanOrEqual(
        p.handle === 'embroidered-back-abaya-336' ? 2 : 1,
      )
      expect(String(p.colors).split(',')).toHaveLength(1)
    }
    expect(new Set(products.map((p) => p.handle)).size).toBe(products.length)
    const photos = products.flatMap((p) => String(p.images).split('|'))
    expect(new Set(photos).size).toBe(photos.length) // no photo is used twice

    const inventory = env.sheet('Inventory').records()
    expect(inventory).toHaveLength(products.length) // one size per abaya
    expect(inventory.every((r) => r.stock === 3)).toBe(true)
    expect(new Set(inventory.map((r) => r.variant_sku)).size).toBe(inventory.length)
    expect(env.sheet('Orders').records()).toHaveLength(ordersBefore)

    // the public catalogue now lists the single-photo products
    const catalog = (
      env.get({ action: 'catalog' }) as { products: { images: string[]; variants: unknown[] }[] }
    ).products
    expect(catalog.length).toBe(products.length)
    expect(catalog.every((p) => p.images.length <= 2 && p.variants.length === 1)).toBe(true)
  })
})

describe('customer accounts', () => {
  type R = Record<string, unknown>
  const signup = (env: ReturnType<typeof createEnv>, over: R = {}) =>
    env.post({
      action: 'signup',
      name: 'Ayesha Khan',
      email: 'Ayesha@Example.com',
      phone: '0300 1234567',
      password: 'correct-horse',
      ...over,
    })

  it('signs a customer up, stores only a salted hash, and logs them in', () => {
    const env = createEnv()
    const res = signup(env) as { ok: boolean; token: string; user: R }
    expect(res.ok).toBe(true)
    expect(res.user).toMatchObject({
      name: 'Ayesha Khan',
      email: 'ayesha@example.com',
      phone: '923001234567',
    })
    const row = env.sheet('Users').records()[0]
    expect(String(row.password_hash)).toMatch(/^[0-9a-f]{64}$/)
    expect(JSON.stringify(row)).not.toContain('correct-horse')
    expect(row.salt).toBeTruthy()

    const login = env.post({ action: 'login', email: 'AYESHA@example.com', password: 'correct-horse' }) as {
      ok: boolean
      token: string
    }
    expect(login.ok).toBe(true)
    const me = env.post({ action: 'me', token: login.token }) as { ok: boolean; user: R }
    expect(me.user.email).toBe('ayesha@example.com')
  })

  it('rejects bad sign-ups: short password, bad email or phone, duplicate email, honeypot', () => {
    const env = createEnv()
    expect(signup(env, { password: 'short' })).toMatchObject({
      ok: false,
      code: 'validation',
      field: 'password',
    })
    expect(signup(env, { email: 'nope' })).toMatchObject({ ok: false, field: 'email' })
    expect(signup(env, { phone: '12345' })).toMatchObject({ ok: false, field: 'phone' })
    expect(signup(env, { name: 'A' })).toMatchObject({ ok: false, field: 'name' })
    expect(signup(env, { website: 'spam' })).toMatchObject({ ok: false })
    expect(env.sheet('Users').records()).toHaveLength(0)
    expect(signup(env)).toMatchObject({ ok: true })
    expect(signup(env, { email: 'ayesha@example.com' })).toMatchObject({ ok: false, code: 'exists' })
    expect(env.sheet('Users').records()).toHaveLength(1)
  })

  it('gives the same answer for a wrong password and an unknown e-mail, and slows guessing down', () => {
    const env = createEnv()
    signup(env)
    const wrong = env.post({ action: 'login', email: 'ayesha@example.com', password: 'nope-nope-1' })
    const unknown = env.post({ action: 'login', email: 'nobody@example.com', password: 'nope-nope-1' })
    expect(wrong).toEqual(unknown)
    expect(wrong).toMatchObject({ ok: false, code: 'bad_login' })
    for (let i = 0; i < 4; i++)
      env.post({ action: 'login', email: 'ayesha@example.com', password: 'nope-nope-1' })
    // five wrong guesses used up: even the right password is refused for a while
    expect(
      env.post({ action: 'login', email: 'ayesha@example.com', password: 'correct-horse' }),
    ).toMatchObject({
      ok: false,
      code: 'rate_limited',
    })
  })

  it('refuses forged, tampered and missing tokens', () => {
    const env = createEnv()
    const { token } = signup(env) as { token: string }
    expect(env.post({ action: 'me', token: '' })).toMatchObject({ ok: false, code: 'auth' })
    expect(env.post({ action: 'me', token: 'U1.9999999999.abcdef12.' + '0'.repeat(40) })).toMatchObject({
      code: 'auth',
    })
    const parts = token.split('.')
    parts[1] = String(Number(parts[1]) + 99999) // a longer expiry, same signature
    expect(env.post({ action: 'me', token: parts.join('.') })).toMatchObject({ code: 'auth' })
    expect(env.post({ action: 'my_orders', token: 'x.y.z' })).toMatchObject({ code: 'auth' })
  })

  it('updates the profile and validates it', () => {
    const env = createEnv()
    const { token } = signup(env) as { token: string }
    const res = env.post({
      action: 'update_profile',
      token,
      name: 'Ayesha K',
      phone: '+92 321 7654321',
      city: 'Lahore',
      address: 'House 12, Street 4, DHA Phase 5',
    }) as { ok: boolean; user: R }
    expect(res.user).toMatchObject({ name: 'Ayesha K', phone: '923217654321', city: 'Lahore' })
    expect(env.sheet('Users').records()[0].city).toBe('Lahore')
    expect(
      env.post({ action: 'update_profile', token, name: 'A', phone: '', city: '', address: '' }),
    ).toMatchObject({ ok: false })
    expect(
      env.post({ action: 'update_profile', token, name: 'Ayesha K', phone: 'abc', city: '', address: '' }),
    ).toMatchObject({ ok: false, field: 'phone' })
  })

  it('changes the password: checks the old one, logs old sessions out, keeps the new one working', () => {
    const env = createEnv()
    const { token } = signup(env) as { token: string }
    expect(
      env.post({
        action: 'change_password',
        token,
        current_password: 'wrong-one',
        new_password: 'brand-new-pass',
      }),
    ).toMatchObject({ ok: false, field: 'current_password' })
    expect(
      env.post({
        action: 'change_password',
        token,
        current_password: 'correct-horse',
        new_password: 'short',
      }),
    ).toMatchObject({ ok: false, field: 'new_password' })
    const done = env.post({
      action: 'change_password',
      token,
      current_password: 'correct-horse',
      new_password: 'brand-new-pass',
    }) as { ok: boolean; token: string }
    expect(done.ok).toBe(true)
    expect(env.post({ action: 'me', token })).toMatchObject({ code: 'auth' }) // the old session is gone
    expect(env.post({ action: 'me', token: done.token })).toMatchObject({ ok: true })
    expect(
      env.post({ action: 'login', email: 'ayesha@example.com', password: 'correct-horse' }),
    ).toMatchObject({ ok: false })
    expect(
      env.post({ action: 'login', email: 'ayesha@example.com', password: 'brand-new-pass' }),
    ).toMatchObject({ ok: true })
  })

  it('never exposes accounts or chats through the public catalogue', () => {
    const env = createEnv()
    signup(env)
    const raw = JSON.stringify(env.get({ action: 'catalog' }))
    expect(raw).not.toContain('password_hash')
    expect(raw).not.toContain('ayesha@example.com')
  })

  it('links orders to the logged-in customer, and only they can list them', () => {
    const env = createEnv()
    const a = signup(env) as { token: string }
    const b = signup(env, { email: 'sana@example.com', name: 'Sana Ali' }) as { token: string }
    const placed = env.post({
      action: 'order',
      token: a.token,
      customer: {
        name: 'Ayesha Khan',
        phone: '0300 1234567',
        email: '',
        city: 'Lahore',
        address: 'House 12, Street 4, DHA Phase 5',
        landmark: '',
        notes: '',
      },
      items: [{ variant_sku: SKU, qty: 1, hijab: false }],
      payment_method: 'cod',
      payment_ref: '',
      advance_confirmed: true,
      advance_screenshot: { data: SCREENSHOT },
      website: '',
    }) as { ok: boolean; order_id: string }
    expect(placed.ok).toBe(true)
    // a guest order and one with a garbage token are saved without an account
    expect((env.order() as { ok: boolean }).ok).toBe(true)
    expect((env.order({ token: 'garbage' }) as { ok: boolean }).ok).toBe(true)

    const mine = env.post({ action: 'my_orders', token: a.token }) as {
      orders: { order_id: string; items: { title: string }[] }[]
    }
    expect(mine.orders.map((o) => o.order_id)).toEqual([placed.order_id])
    expect(mine.orders[0].items[0].title).toBe('Classic Abaya 001')
    expect((env.post({ action: 'my_orders', token: b.token }) as { orders: unknown[] }).orders).toEqual([])
    const rows = env.sheet('Orders').records()
    expect(rows.filter((r) => r.user_id).length).toBe(1)
  })

  it('adds the user_id column to an older Orders tab by itself', () => {
    const env = createEnv()
    const orders = env.sheet('Orders')
    orders.values[0] = orders.values[0].filter((h) => h !== 'user_id')
    expect(env.order()).toMatchObject({ ok: true })
    expect(orders.values[0]).toContain('user_id')
  })

  it('creates the Users and Chats tabs by itself in a Sheet that does not have them', () => {
    const env = createEnv({ blank: true })
    expect(signup(env)).toMatchObject({ ok: true })
    expect(env.tabNames()).toContain('Users')
    expect(env.sheet('Users').values[0]).toContain('password_hash')
  })

  it('resets a password from the menu so the customer can log in with the temporary one', () => {
    const env = createEnv()
    signup(env)
    env.promptAnswer = 'ayesha@example.com'
    env.call('menuResetPassword')
    const temp = /\n\n(\S{10})\n\n/.exec(env.alerts.at(-1) ?? '')?.[1]
    expect(temp).toBeTruthy()
    expect(
      env.post({ action: 'login', email: 'ayesha@example.com', password: 'correct-horse' }),
    ).toMatchObject({ ok: false })
    expect(env.post({ action: 'login', email: 'ayesha@example.com', password: temp })).toMatchObject({
      ok: true,
    })
  })
})

describe('chat with the store', () => {
  const login = (env: ReturnType<typeof createEnv>, email = 'ayesha@example.com') =>
    (
      env.post({ action: 'signup', name: 'Ayesha Khan', email, phone: '', password: 'correct-horse' }) as {
        token: string
      }
    ).token

  it('needs a login', () => {
    const env = createEnv()
    expect(env.post({ action: 'chat_send', token: '', text: 'hello' })).toMatchObject({ code: 'auth' })
    expect(env.post({ action: 'chat_list', token: '' })).toMatchObject({ code: 'auth' })
  })

  it('stores a message, shows the store reply, counts unread and marks it read once opened', () => {
    const env = createEnv()
    const token = login(env)
    const sent = env.post({ action: 'chat_send', token, text: '  Is the black abaya in size 56?  ' }) as {
      ok: boolean
      message: { text: string }
    }
    expect(sent.message.text).toBe('Is the black abaya in size 56?')
    const row = env.sheet('Chats').records()[0]
    expect(row).toMatchObject({
      sender: 'customer',
      message: 'Is the black abaya in size 56?',
      email: 'ayesha@example.com',
    })

    // the owner answers by adding a row (the menu does exactly this)
    env
      .sheet('Chats')
      .appendRow([
        'M2',
        row.user_id,
        'Ayesha Khan',
        'ayesha@example.com',
        'store',
        'Yes, we have it.',
        new Date(),
        false,
      ])
    expect(env.post({ action: 'chat_unread', token })).toMatchObject({ unread: 1 })
    const list = env.post({ action: 'chat_list', token }) as { messages: { sender: string; text: string }[] }
    expect(list.messages.map((m) => [m.sender, m.text])).toEqual([
      ['customer', 'Is the black abaya in size 56?'],
      ['store', 'Yes, we have it.'],
    ])
    expect(env.post({ action: 'chat_unread', token })).toMatchObject({ unread: 0 })
  })

  it('keeps every customer’s conversation private', () => {
    const env = createEnv()
    const a = login(env)
    const b = login(env, 'sana@example.com')
    env.post({ action: 'chat_send', token: a, text: 'my secret question' })
    const theirs = env.post({ action: 'chat_list', token: b }) as { messages: unknown[] }
    expect(theirs.messages).toEqual([])
  })

  it('rejects empty or huge messages and floods', () => {
    const env = createEnv()
    const token = login(env)
    expect(env.post({ action: 'chat_send', token, text: '   ' })).toMatchObject({ ok: false })
    expect(env.post({ action: 'chat_send', token, text: 'x'.repeat(1001) })).toMatchObject({ ok: false })
    for (let i = 0; i < 20; i++) env.post({ action: 'chat_send', token, text: 'hi ' + i })
    expect(env.post({ action: 'chat_send', token, text: 'one more' })).toMatchObject({
      ok: false,
      code: 'rate_limited',
    })
  })

  it('lets the owner reply from the Chats tab menu', () => {
    const env = createEnv()
    const token = login(env)
    env.post({ action: 'chat_send', token, text: 'Hello?' })
    env.activeRow = { sheet: 'Chats', row: 2 }
    env.promptAnswer = 'Hi! How can we help?'
    env.call('menuReplyChat')
    const rows = env.sheet('Chats').records()
    expect(rows.map((r) => r.sender)).toEqual(['customer', 'store'])
    expect(rows[0].read).toBe(true) // the customer's message is now answered
    const list = env.post({ action: 'chat_list', token }) as { messages: { text: string }[] }
    expect(list.messages.at(-1)?.text).toBe('Hi! How can we help?')
  })
})

describe('shop links and address in Settings', () => {
  it('fills empty social links and the address, adds missing keys, and never overwrites a value you typed', () => {
    const env = createEnv()
    const settings = env.sheet('Settings')
    // an older Sheet: no youtube_url / store_address rows, facebook typed by the owner, others blank
    settings.values = settings.values.filter((r) => r[0] !== 'youtube_url' && r[0] !== 'store_address')
    settings.set('key', 'facebook_url', 'value', 'https://www.facebook.com/my-own-page')
    settings.set('key', 'instagram_url', 'value', '')
    settings.set('key', 'tiktok_url', 'value', '')
    const phoneBefore = settings.find('key', 'phone_display')

    env.call('menuCreateTabs')

    const get = (k: string) => settings.find('key', k)?.value
    expect(get('facebook_url')).toBe('https://www.facebook.com/my-own-page') // kept
    expect(get('instagram_url')).toBe('https://www.instagram.com/tiptopabayahouse.pk')
    expect(get('tiktok_url')).toContain('tiktok.com')
    expect(get('youtube_url')).toBe('https://www.youtube.com/@tiptopabayahouse')
    expect(String(get('store_address'))).toContain('Azizabad')
    expect(settings.find('key', 'phone_display')).toEqual(phoneBefore)
    expect(env.alerts.join('\n')).toContain('Settings updated')

    // running it again changes nothing
    const snapshot = JSON.stringify(settings.values)
    env.call('menuCreateTabs')
    expect(JSON.stringify(settings.values)).toBe(snapshot)
  })

  it('the public catalogue carries them so the website footer can show them', () => {
    const env = createEnv()
    const cat = env.get({ action: 'catalog' }) as { settings: Record<string, string> }
    expect(cat.settings.facebook_url).toBe('https://www.facebook.com/tiptopabaya')
    expect(cat.settings.youtube_url).toContain('youtube.com/@tiptopabayahouse')
    expect(cat.settings.store_address).toContain('Karachi')
  })
})
