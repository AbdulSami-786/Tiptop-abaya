import type { Redirect } from 'next/dist/lib/load-custom-routes'

/**
 * Old (Shopify) addresses that Google still has indexed -> the matching page on this site (301/308 permanent).
 *
 * New product handles always end in a 3-digit number (classic-abaya-001), so any other /products/ address is old.
 * The collections listed in KEEP are the ones this site really has (Collections tab in the Sheet).
 * If you add a collection to the Sheet, add its handle to KEEP too, or the site will redirect it to /collections/all.
 */
const KEEP_COLLECTIONS = [
  'all',
  'new-in',
  'everyday-office',
  'everyday',
  'office',
  'occasion',
  'umrah-prayer',
]

export const seoRedirects: Redirect[] = [
  // Old Shopify "product inside a collection" links
  { source: '/collections/:collection/products/:slug', destination: '/products/:slug', permanent: true },
  { source: '/products/:slug([^/]*(?<!-\\d{3}))', destination: '/collections/all', permanent: true },
  {
    source: `/collections/:slug((?!(?:${KEEP_COLLECTIONS.join('|')})$)[^/]+)`,
    destination: '/collections/all',
    permanent: true,
  },
  { source: '/collections', destination: '/collections/all', permanent: true },
  { source: '/2-abayas-deal', destination: '/collections/all', permanent: true },
  { source: '/pages/contact', destination: '/pages/faq', permanent: true },
]
