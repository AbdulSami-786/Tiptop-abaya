import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseAttribution } from '../src/lib/attribution'
import { toStoreCatalog } from '../src/lib/catalog'
import { checkoutSchema } from '../src/features/checkout/schema'
import { snapshotCatalog } from '../src/lib/snapshot'
import { createEnv } from './helpers/appsScriptEnv'

const UTM = {
  utm_source: 'facebook',
  utm_medium: 'paid',
  utm_campaign: 'TEST campaign',
  utm_content: 'video 1',
  utm_term: 'karachi',
  fbclid: 'AbC123',
  landing_page: '/products/classic-abaya-001',
}

describe('campaign values', () => {
  it('are read from the landing address, and only from an address that has them', () => {
    const q = new URLSearchParams(UTM)
    q.delete('landing_page')
    expect(parseAttribution(`https://shop.test/products/classic-abaya-001?${q}`, 5)).toEqual({
      ...UTM,
      clicked_at: 5,
    })
    expect(parseAttribution('https://shop.test/?q=black', 5)).toBeNull()
  })

  it('are saved with the order', () => {
    const env = createEnv()
    expect(env.order({ attribution: { ...UTM, clicked_at: 5 } }).ok).toBe(true)
    expect(env.sheet('Orders').records()[0]).toMatchObject(UTM)
  })

  it('cannot run as a formula, and cannot stop an order', () => {
    const env = createEnv()
    expect(env.order({ attribution: { utm_source: '=IMPORTXML("x")', utm_medium: { a: 1 } } }).ok).toBe(true)
    expect(env.sheet('Orders').records()[0]).toMatchObject({
      utm_source: '\'=IMPORTXML("x")',
      utm_medium: '',
    })
    expect(createEnv().order({ attribution: 'junk' }).ok).toBe(true)
  })

  it('get their columns in an older Orders tab, after the existing ones', () => {
    const env = createEnv()
    const orders = env.sheet('Orders')
    const old = [...orders.values[0]!]
    env.order({ attribution: UTM })
    expect(orders.values[0]!.slice(0, old.length)).toEqual(old)
    expect(orders.values[0]).toContain('utm_campaign')
  })
})

describe('checkout', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('a refresh keeps the id of the same order, a change or a finished order gets a new one', async () => {
    const data = new Map<string, string>()
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => data.set(k, v),
      removeItem: (k: string) => data.delete(k),
    })
    const load = async () => {
      vi.resetModules()
      return import('../src/lib/checkoutRequest')
    }
    const first = (await load()).requestIdFor('Ayesha, 1 abaya')
    expect(first).toMatch(/^[A-Za-z0-9-]{16,64}$/) // what Code.gs accepts
    expect(JSON.stringify([...data])).not.toContain('Ayesha')
    const refreshed = await load()
    expect(refreshed.requestIdFor('Ayesha, 1 abaya')).toBe(first)
    expect(refreshed.requestIdFor('Ayesha, 2 abayas')).not.toBe(first)
    const again = refreshed.requestIdFor('Ayesha, 1 abaya')
    refreshed.clearRequestId()
    expect(refreshed.requestIdFor('Ayesha, 1 abaya')).not.toBe(again)
  })

  it('refuses a name or landmark that the server would refuse', () => {
    const issues = checkoutSchema.safeParse({
      name: 'a'.repeat(61),
      phone: '03001234567',
      email: '',
      city: 'Karachi',
      otherCity: '',
      address: 'House 12, Street 4',
      landmark: 'b'.repeat(101),
      notes: '',
      paymentMethod: 'cod',
      paymentRef: '',
      screenshot: null,
      advanceConfirmed: false,
      website: '',
    }).error?.issues
    expect(issues?.map((i) => i.path[0])).toEqual(['name', 'landmark'])
  })
})

it('the catalogue in every page leaves out the long product texts', () => {
  const full = snapshotCatalog.catalog
  const slim = toStoreCatalog(full)
  expect(slim.products).toHaveLength(full.products.length)
  expect(slim.products[0]).not.toHaveProperty('description')
  expect(slim.products[0]).toMatchObject({ sku: full.products[0]!.sku, variants: full.products[0]!.variants })
  expect(JSON.stringify(slim).length).toBeLessThan(JSON.stringify(full).length * 0.7)
})
