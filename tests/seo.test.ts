import { describe, expect, it } from 'vitest'
import { LANDINGS, collectionSeoText, getLanding, landingContext } from '../src/lib/seo/landings'
import { breadcrumbLd, faqLd, itemListLd, productLd, storeLd } from '../src/lib/seo/structuredData'
import { headTags, noIndex, pageMetadata } from '../src/lib/seo/metadata'
import { readSettings } from '../src/lib/settings'
import { snapshotCatalog } from '../src/lib/snapshot'

const catalog = snapshotCatalog.catalog
const settings = readSettings(catalog.settings)

describe('keyword landing pages', () => {
  it('have unique slugs that cannot clash with real routes', () => {
    const slugs = LANDINGS.map((l) => l.slug)
    expect(new Set(slugs).size).toBe(slugs.length)
    const reserved = [
      'cart',
      'checkout',
      'account',
      'login',
      'signup',
      'search',
      'track',
      'wishlist',
      'api',
      'products',
      'collections',
      'pages',
      'order',
      'sitemap.xml',
      'robots.txt',
    ]
    for (const s of slugs) {
      expect(reserved).not.toContain(s)
      expect(s).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    }
  })

  it('target the keywords the shop wants to rank for', () => {
    const all = LANDINGS.flatMap((l) => l.keywords).join(' ')
    for (const k of [
      'abaya in karachi',
      'best abaya in pakistan',
      'black abaya',
      'umrah abaya',
      'embroidered abaya',
    ]) {
      expect(all).toContain(k)
    }
  })

  it.each(LANDINGS.map((l) => [l.slug, l] as const))(
    '%s has search-friendly text and real products',
    (_slug, l) => {
      expect(l.title.length).toBeLessThanOrEqual(45) // the store name is added after it: stays under ~65 characters
      expect(l.description.length).toBeGreaterThan(100)
      expect(l.description.length).toBeLessThanOrEqual(160)
      const ctx = landingContext(l, catalog, settings)
      expect(ctx.count).toBeGreaterThan(0) // never an empty page in the sitemap
      expect(l.intro(ctx).join(' ')).not.toMatch(/undefined|NaN|\[object/)
      expect(l.faqs(ctx).length).toBeGreaterThanOrEqual(3)
      for (const r of l.related) expect(getLanding(r), `related ${r}`).toBeDefined()
    },
  )

  it('does not invent claims (no fabrics, no rankings, no WhatsApp ordering)', () => {
    const text = LANDINGS.map((l) => {
      const ctx = landingContext(l, catalog, settings)
      return [l.description, ...l.intro(ctx), ...l.faqs(ctx).map((f) => f.answer)].join(' ')
    }).join(' ')
    expect(text).not.toMatch(/whatsapp|cotton|silk|nida|crepe|#1|number one|handmade|guarantee/i)
  })

  it('writes an honest collection paragraph from the real products', () => {
    const text = collectionSeoText('Everyday Abayas', catalog.products.slice(0, 5), settings)
    expect(text).toContain('5 abayas')
    expect(text).toContain('Rs ')
    expect(collectionSeoText('Empty', [], settings)).toBe('')
  })
})

describe('structured data', () => {
  const p = catalog.products[0]!

  it('describes the shop as a Karachi clothing store', () => {
    const ld = storeLd({
      name: settings.name,
      description: 'x',
      address: settings.address || 'Azizabad, Karachi',
      phone: '',
      email: '',
      sameAs: ['https://www.instagram.com/x'],
    }) as {
      '@type': string[]
      address: { addressLocality: string; addressCountry: string }
      sameAs: string[]
    }
    expect(ld['@type']).toContain('ClothingStore')
    expect(ld.address).toMatchObject({ addressLocality: 'Karachi', addressCountry: 'PK' })
    expect(ld.sameAs).toHaveLength(1)
  })

  it('product data has price, stock and shipping, no return policy and no fake ratings', () => {
    const ld = productLd(p, { deliveryFee: 200 }) as {
      offers: {
        priceCurrency: string
        price: number
        availability: string
        hasMerchantReturnPolicy?: unknown
      }
      aggregateRating?: unknown
      review?: unknown
    }
    expect(ld.offers.priceCurrency).toBe('PKR')
    expect(ld.offers.price).toBe(p.price)
    expect(ld.offers.availability).toMatch(/schema\.org\/(InStock|OutOfStock)/)
    expect(ld.offers.hasMerchantReturnPolicy).toBeUndefined()
    expect(ld.aggregateRating).toBeUndefined()
    expect(ld.review).toBeUndefined()
  })

  it('product data only shows a rating when real reviews are passed in', () => {
    const ld = productLd(p, { rating: { average: 4.5, count: 2 } }) as {
      aggregateRating: { reviewCount: number }
    }
    expect(ld.aggregateRating.reviewCount).toBe(2)
  })

  it('builds breadcrumb, list and FAQ data', () => {
    expect(breadcrumbLd([{ name: 'Home', path: '/' }])).toMatchObject({ '@type': 'BreadcrumbList' })
    expect(itemListLd('x', [{ name: 'a', path: '/a' }])).toMatchObject({ numberOfItems: 1 })
    expect(faqLd([{ question: 'q', answer: 'a' }])).toMatchObject({ '@type': 'FAQPage' })
  })
})

describe('page metadata', () => {
  it('sets title, canonical link (without a query string) and share preview', () => {
    const m = pageMetadata({ title: 'Black Abaya', description: 'd', path: '/black-abaya' })
    expect(m.title).toBe('Black Abaya | TipTop Abaya House')
    expect(m.canonical).toMatch(/\/black-abaya$/)
    expect(m.robots).toMatch(/^index/)
    const tags = headTags(m).map(([, attrs]) => attrs)
    expect(tags).toContainEqual({ property: 'og:locale', content: 'en_PK' })
    expect(tags).toContainEqual({ name: 'twitter:card', content: 'summary_large_image' })
  })

  it('keeps private pages out of search results', () => {
    const m = noIndex('Your cart')
    expect(m.robots).toMatch(/^noindex/)
    expect(m.canonical).toBeUndefined()
  })
})
