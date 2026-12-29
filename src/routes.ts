import type { ComponentType } from 'react'
import { ALL_COLLECTION, productsForCollection } from '@/lib/filters'
import { CONTENT_PAGES, excerpt, fillPlaceholders, getPage, parseFaq } from '@/lib/content'
import { formatPrice } from '@/lib/format'
import { LANDINGS, getLanding, landingContext } from '@/lib/seo/landings'
import { noIndex, pageMetadata, type Head } from '@/lib/seo/metadata'
import { breadcrumbLd, collectionPageLd, faqLd, itemListLd, productLd } from '@/lib/seo/structuredData'
import { readSettings } from '@/lib/settings'
import type { Catalog, Product } from '@/lib/types'

/** Every page is its own download, so a visitor only gets the code of the pages they open. */
export const PAGES = {
  home: () => import('@/features/home/HomePage'),
  collection: () => import('@/features/collection/CollectionPage'),
  product: () => import('@/features/product/ProductPage'),
  landing: () => import('@/features/landing/LandingPage'),
  content: () => import('@/features/pages/ContentPage'),
  search: () => import('@/features/collection/SearchPage'),
  track: () => import('@/features/track/TrackPage'),
  cart: () => import('@/features/cart/CartPage'),
  checkout: () => import('@/features/checkout/CheckoutPage'),
  order: () => import('@/features/checkout/OrderPage'),
  account: () => import('@/features/account/AccountPage'),
  auth: () => import('@/features/account/AuthPage'),
  wishlist: () => import('@/features/wishlist/WishlistPage'),
  notFound: () => import('@/features/pages/NotFoundPage'),
} satisfies Record<string, () => Promise<{ default: ComponentType<never> }>>

export type PageName = keyof typeof PAGES

export interface Route {
  page: PageName
  props: Record<string, unknown>
  head: Head
  jsonLd?: Record<string, unknown>[]
  /** saved: waits for the cart, login … on this device. query: depends on the ?query. */
  waitFor?: 'saved' | 'query'
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)
/** "a classic" / "an embroidered" / "an open-front" */
const withArticle = (word: string) => `${/^[aeiou]/i.test(word) ? 'an' : 'a'} ${word}`
const listItem = (p: Product) => ({ name: p.title, path: `/products/${p.handle}`, image: p.images[0] })

/** Pages with the same address for everyone and nothing for search engines. */
const PRIVATE: Record<string, Pick<Route, 'page' | 'waitFor'> & { title: string; props?: Route['props'] }> = {
  '/cart': { page: 'cart', title: 'Your cart', waitFor: 'saved' },
  '/checkout': { page: 'checkout', title: 'Checkout', waitFor: 'saved' },
  '/account': { page: 'account', title: 'My account', waitFor: 'saved' },
  '/login': { page: 'auth', title: 'Log in', waitFor: 'saved', props: { mode: 'login' } },
  '/signup': { page: 'auth', title: 'Create account', waitFor: 'saved', props: { mode: 'signup' } },
  '/wishlist': { page: 'wishlist', title: 'Wishlist', waitFor: 'saved' },
  '/search': { page: 'search', title: 'Search', waitFor: 'query' },
  '/track': { page: 'track', title: 'Track your order', waitFor: 'query' },
}

/** Which page an address shows, with its title, share preview and structured data. */
export function resolveRoute(path: string, catalog: Catalog): Route {
  const storeName = readSettings(catalog.settings).name
  const fixed = PRIVATE[path]
  if (fixed) {
    const { title, page, waitFor, props = {} } = fixed
    return { page, waitFor, props, head: noIndex(title, storeName) }
  }
  if (path === '/') return home(catalog)

  let parts: string[]
  try {
    parts = path.slice(1).split('/').map(decodeURIComponent)
  } catch {
    parts = [] // a broken % code in the address
  }
  const [section = '', name = ''] = parts
  const found =
    parts.length === 1
      ? landing(section, catalog)
      : parts.length !== 2
        ? null
        : section === 'products'
          ? product(name, catalog)
          : section === 'collections'
            ? collection(name, catalog)
            : section === 'pages'
              ? content(name, catalog)
              : section === 'order' && name
                ? order(name, storeName)
                : null
  return found ?? { page: 'notFound', props: {}, head: noIndex('Page not found', storeName) }
}

/** Every address that gets its own ready-made HTML file. */
export function staticPaths(catalog: Catalog): string[] {
  return [...publicPaths(catalog), ...Object.keys(PRIVATE)]
}

/** Every address search engines should know. */
function publicPaths(catalog: Catalog): string[] {
  return sitemapEntries(catalog).map((e) => e.path)
}

export interface SitemapEntry {
  path: string
  priority: number
  changes: 'daily' | 'weekly' | 'monthly'
  images?: string[]
}

export function sitemapEntries(catalog: Catalog): SitemapEntry[] {
  return [
    { path: '/', priority: 1, changes: 'daily' },
    ...LANDINGS.map((l): SitemapEntry => ({ path: `/${l.slug}`, priority: 0.9, changes: 'weekly' })),
    { path: '/collections/all', priority: 0.9, changes: 'daily' },
    ...catalog.collections.map((c): SitemapEntry => ({
      path: `/collections/${c.handle}`,
      priority: 0.8,
      changes: 'daily',
    })),
    ...catalog.products.map((p): SitemapEntry => ({
      path: `/products/${p.handle}`,
      priority: 0.7,
      changes: 'weekly',
      images: p.images.slice(0, 4),
    })),
    ...CONTENT_PAGES.map((p): SitemapEntry => ({
      path: `/pages/${p.slug}`,
      priority: 0.4,
      changes: 'monthly',
    })),
  ]
}

// ---------- one function per kind of page ----------

function home(catalog: Catalog): Route {
  const { name } = readSettings(catalog.settings)
  return {
    page: 'home',
    props: {},
    head: pageMetadata({
      title: `${name} | Abaya in Karachi & Pakistan`,
      absoluteTitle: true,
      description:
        'TipTop Abaya House, Karachi: shop black, embroidered, open-front, butterfly and Umrah abayas. Cash on delivery across Pakistan and free delivery in Karachi.',
      path: '/',
      storeName: name,
    }),
    jsonLd: [
      itemListLd(
        'Featured abayas',
        catalog.products
          .filter((p) => p.featured)
          .slice(0, 12)
          .map(listItem),
      ),
    ],
  }
}

function product(handle: string, catalog: Catalog): Route | null {
  const p = catalog.products.find((x) => x.handle === handle)
  if (!p) return null
  const settings = readSettings(catalog.settings)
  const colourText = p.colors.length === 1 ? `in ${p.colors[0]!.name}` : `in ${p.colors.length} colours`
  const reviews = catalog.reviews.filter((r) => r.productHandle === p.handle)
  const rating = reviews.length
    ? { average: reviews.reduce((s, r) => s + r.rating, 0) / reviews.length, count: reviews.length }
    : undefined
  const path = `/products/${p.handle}`
  return {
    page: 'product',
    props: { handle: p.handle },
    head: pageMetadata({
      // "{name} – Rs {price}" + " | TipTop Abaya House" stays near 60 characters
      title: `${p.title} – ${formatPrice(p.price)}`,
      description: clip(
        `Buy ${p.title}, ${withArticle(p.style.toLowerCase())} ${p.category.toLowerCase()} abaya ${colourText}${p.fabric ? `, ${p.fabric} fabric` : ''}, for ${formatPrice(p.price)}. Cash on delivery across Pakistan.`,
        158,
      ),
      path,
      image: p.images[0],
      imageAlt: p.title,
      storeName: settings.name,
      keywords: [
        p.title.toLowerCase(),
        `${p.style.toLowerCase()} abaya`,
        `${p.category.toLowerCase()} abaya`,
        'abaya in karachi',
      ],
    }),
    jsonLd: [
      productLd(p, { rating, reviews, deliveryFee: settings.pricing.deliveryFee, brand: settings.name }),
      breadcrumbLd([
        { name: 'Home', path: '/' },
        { name: 'All abayas', path: '/collections/all' },
        { name: p.title, path },
      ]),
    ],
  }
}

function collection(handle: string, catalog: Catalog): Route | null {
  const c =
    handle === ALL_COLLECTION.handle ? ALL_COLLECTION : catalog.collections.find((x) => x.handle === handle)
  if (!c) return null
  const products = productsForCollection(catalog.products, c)
  const prices = products.map((p) => p.price)
  const from = prices.length ? ` From ${formatPrice(Math.min(...prices))}.` : ''
  const { name } = readSettings(catalog.settings)
  const path = `/collections/${c.handle}`
  return {
    page: 'collection',
    props: { handle: c.handle },
    head: pageMetadata({
      title: `${/abaya/i.test(c.title) ? c.title : `${c.title} Abayas`} – Buy Online`,
      description:
        `${c.title} at ${name}, Karachi: ${products.length} abayas.${from} Cash on delivery across Pakistan.`.slice(
          0,
          160,
        ),
      path,
      image: products[0]?.images[0] ?? c.tileImage,
      imageAlt: c.title,
      keywords: [c.title.toLowerCase(), 'abaya in karachi', 'buy abaya online pakistan'],
    }),
    jsonLd: [
      collectionPageLd(c.title, c.description || c.title, path),
      breadcrumbLd([
        { name: 'Home', path: '/' },
        { name: c.title, path },
      ]),
      itemListLd(c.title, products.slice(0, 24).map(listItem)),
    ],
  }
}

function landing(slug: string, catalog: Catalog): Route | null {
  const l = getLanding(slug)
  if (!l) return null
  const ctx = landingContext(l, catalog, readSettings(catalog.settings))
  const path = `/${l.slug}`
  return {
    page: 'landing',
    props: { slug: l.slug },
    head: pageMetadata({
      title: l.title,
      description: l.description,
      path,
      image: catalog.products.find(l.match)?.images[0],
      keywords: l.keywords,
    }),
    jsonLd: [
      collectionPageLd(l.h1, l.description, path),
      breadcrumbLd([
        { name: 'Home', path: '/' },
        { name: l.h1, path },
      ]),
      itemListLd(l.h1, ctx.matches.slice(0, 24).map(listItem)),
      faqLd(l.faqs(ctx)),
    ],
  }
}

function content(slug: string, catalog: Catalog): Route | null {
  const page = getPage(slug)
  if (!page) return null
  const settings = readSettings(catalog.settings)
  const text = fillPlaceholders(page.markdown, settings)
  const path = `/pages/${page.slug}`
  const faq = slug === 'faq' ? parseFaq(text) : []
  return {
    page: 'content',
    props: { slug },
    head: pageMetadata({
      title: page.seoTitle ?? page.title,
      description: page.description ?? excerpt(text),
      path,
      storeName: settings.name,
    }),
    jsonLd: [
      breadcrumbLd([
        { name: 'Home', path: '/' },
        { name: page.title, path },
      ]),
      ...(faq.length ? [faqLd(faq)] : []),
    ],
  }
}

const order = (orderId: string, storeName: string): Route => ({
  page: 'order',
  props: { orderId },
  waitFor: 'saved',
  head: noIndex('Order confirmation', storeName),
})
