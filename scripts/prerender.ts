/**
 * Last step of `npm run build`: writes a ready-made HTML file for every page into dist/, with the live catalogue of this
 * moment, so visitors, Google and WhatsApp previews get the full page at once. Also writes sitemap.xml and robots.txt.
 *
 * The browser then loads today's prices and stock by itself (src/main.tsx), so a change in the Sheet shows up without a
 * new build. Only the ready-made HTML (Google, link previews) waits for the next deployment.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { appsScriptUrl } from '../server/config'
import { isAppsScriptUrl } from '../server/appsScriptRelay'
import { parseCatalog } from '../src/lib/catalog'
import { snapshotCatalog } from '../src/lib/snapshot'
import type { Catalog } from '../src/lib/types'

// on Vercel the variables are already set; on this computer they are in .env
if (existsSync('.env')) process.loadEnvFile('.env')

process.env.NODE_ENV = 'production' // React's development version is many times slower

const root = process.cwd()
const dist = join(root, 'dist')
const serverDir = join(root, 'dist-server')

/** Where the code of each page lives, so its download can start before the main script has run. */
const PAGE_FILES: Record<string, string> = {
  home: 'src/features/home/HomePage.tsx',
  collection: 'src/features/collection/CollectionPage.tsx',
  product: 'src/features/product/ProductPage.tsx',
  landing: 'src/features/landing/LandingPage.tsx',
  content: 'src/features/pages/ContentPage.tsx',
  search: 'src/features/collection/SearchPage.tsx',
  track: 'src/features/track/TrackPage.tsx',
  cart: 'src/features/cart/CartPage.tsx',
  checkout: 'src/features/checkout/CheckoutPage.tsx',
  order: 'src/features/checkout/OrderPage.tsx',
  account: 'src/features/account/AccountPage.tsx',
  auth: 'src/features/account/AuthPage.tsx',
  wishlist: 'src/features/wishlist/WishlistPage.tsx',
  notFound: 'src/features/pages/NotFoundPage.tsx',
}

/** The live catalogue; the saved copy when the Sheet cannot be reached, so a deployment never fails on that. */
async function getCatalog(): Promise<Catalog> {
  const url = appsScriptUrl().trim()
  if (!isAppsScriptUrl(url)) return snapshotCatalog.catalog
  try {
    const res = await fetch(`${url}?action=catalog`, { signal: AbortSignal.timeout(30_000) })
    if (res.ok) {
      const catalog = parseCatalog(await res.json())
      if (catalog.products.length > 0) return catalog
    }
    console.warn(`prerender: the Sheet answered ${res.status}, using the saved catalogue`)
  } catch (err) {
    console.warn('prerender: the Sheet could not be reached, using the saved catalogue:', err)
  }
  return snapshotCatalog.catalog
}

function write(file: string, text: string) {
  const target = join(dist, file)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, text)
}

type Manifest = Record<string, { file: string; imports?: string[]; css?: string[] }>

/** A script and everything it imports. */
function filesOf(manifest: Manifest, key: string, seen = new Set<string>()): string[] {
  const entry = manifest[key]
  if (!entry || seen.has(key)) return []
  seen.add(key)
  return [entry.file, ...(entry.imports ?? []).flatMap((k) => filesOf(manifest, k, seen))]
}

async function main() {
  const server = (await import(
    pathToFileURL(join(serverDir, 'entry-server.js')).href
  )) as typeof import('../src/entry-server')
  const catalog = await getCatalog()
  await server.loadAllPages()

  const json = JSON.stringify(catalog)
  const catalogUrl = `/data/catalog.${createHash('sha256').update(json).digest('hex').slice(0, 10)}.json`
  write(catalogUrl, json)

  const manifest = JSON.parse(readFileSync(join(dist, '.vite/manifest.json'), 'utf8')) as Manifest
  const template = readFileSync(join(dist, 'index.html'), 'utf8')
  const fonts = readdirSync(join(dist, 'assets')).filter((f) =>
    /^(cormorant-garamond-latin-500|jost-latin-(300|400|500))-normal.*\.woff2$/.test(f),
  )
  if (fonts.length !== 4) throw new Error(`prerender: expected 4 main fonts, found ${fonts.length}`)

  const verification = [
    ['google-site-verification', process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION],
    ['msvalidate.01', process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION],
  ].flatMap(([name, code]) =>
    code ? [`<meta name="${name}" content="${code.replace(/[^\w.=-]/g, '')}" />`] : [],
  )
  const shared = [
    ...fonts.map((f) => `<link rel="preload" href="/assets/${f}" as="font" type="font/woff2" crossorigin />`),
    `<link rel="preload" href="${catalogUrl}" as="fetch" crossorigin data-catalog />`,
    ...verification,
  ]
  const fill = (head: string[], html: string) =>
    // functions, because "$&" in a text would mean something to replace()
    template
      .replace('<!--head-->', () => [...shared, ...head].join('\n    '))
      .replace('<!--app-->', () => html)

  const page = (path: string) => {
    const r = server.renderPage(path, catalog)
    const key = PAGE_FILES[r.page]
    if (!key || !manifest[key]) throw new Error(`prerender: no script found for the page "${r.page}"`)
    const scripts = filesOf(manifest, key)
      .filter((f) => !template.includes(f))
      .map((f) => `<link rel="modulepreload" crossorigin href="/${f}" />`)
    return fill([...scripts, r.head], r.html)
  }

  const paths = server.staticPaths(catalog)
  for (const path of paths) {
    const html = page(path)
    if (html.includes('We could not find that page'))
      throw new Error(`prerender: ${path} is a "not found" page`)
    write(join(path, 'index.html'), html)
  }
  write('404.html', page('/404'))
  // every order confirmation starts from the same page: the details come from the customer's own device
  write('order/_/index.html', page('/order/_'))
  // a product or collection added to the Sheet after this build: an empty page that the browser fills
  write(
    'app/index.html',
    fill(['<title>TipTop Abaya House</title>', '<meta name="robots" content="noindex" data-page="">'], ''),
  )

  const changed = new Date(catalog.generatedAt)
  const lastmod = (Number.isNaN(changed.getTime()) ? new Date() : changed).toISOString()
  const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  write(
    'sitemap.xml',
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
      ...server
        .sitemapEntries(catalog)
        .flatMap((e) => [
          '<url>',
          `<loc>${xml(server.absoluteUrl(e.path))}</loc>`,
          ...(e.images ?? []).map(
            (i) => `<image:image>\n<image:loc>${xml(server.absoluteUrl(i))}</image:loc>\n</image:image>`,
          ),
          `<lastmod>${lastmod}</lastmod>`,
          `<changefreq>${e.changes}</changefreq>`,
          `<priority>${e.priority}</priority>`,
          '</url>',
        ]),
      '</urlset>',
      '',
    ].join('\n'),
  )
  const closed = ['/api/', '/cart', '/checkout', '/order/', '/account', '/login', '/signup', '/wishlist']
  write(
    'robots.txt',
    [
      'User-Agent: *',
      'Allow: /',
      ...[...closed, '/search', '/track'].map((p) => `Disallow: ${p}`),
      '',
      `Host: ${server.absoluteUrl('/').replace(/\/$/, '')}`,
      `Sitemap: ${server.absoluteUrl('/sitemap.xml')}`,
      '',
    ].join('\n'),
  )
  rmSync(join(dist, '.vite'), { recursive: true })
  rmSync(serverDir, { recursive: true })
  console.log(`prerender: ${paths.length} pages, ${catalog.products.length} products, ${catalogUrl}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
