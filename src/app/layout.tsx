import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import '@fontsource/noto-nastaliq-urdu/400.css'
import './globals.css'
import { JsonLd } from '@/components/JsonLd'
import { SiteLayout } from '@/components/layout/SiteLayout'
import { toStoreCatalog } from '@/lib/catalog'
import { getCatalog } from '@/lib/catalog.server'
import { SITE_URL } from '@/lib/env'
import { formatPrice } from '@/lib/format'
import { readSettings } from '@/lib/settings'
import { storeLd, websiteLd } from '@/lib/seo/structuredData'
import { DEFAULT_OG_IMAGE, SITE_LOCALE } from '@/lib/seo/metadata'
import { AppProviders } from '@/providers/AppProviders'

const sans = localFont({
  src: [
    { path: '../../node_modules/@fontsource/jost/files/jost-latin-300-normal.woff2', weight: '300' },
    { path: '../../node_modules/@fontsource/jost/files/jost-latin-400-normal.woff2', weight: '400' },
    { path: '../../node_modules/@fontsource/jost/files/jost-latin-500-normal.woff2', weight: '500' },
  ],
  variable: '--font-sans',
  display: 'swap',
})

const serif = localFont({
  src: [
    {
      path: '../../node_modules/@fontsource/cormorant-garamond/files/cormorant-garamond-latin-500-normal.woff2',
      weight: '500',
    },
  ],
  variable: '--font-serif',
  display: 'swap',
})

/** Words people type into Google. Search engines mostly ignore this tag, but Bing and some tools still read it. */
const KEYWORDS = [
  'abaya',
  'abaya in karachi',
  'best abaya',
  'best abaya in pakistan',
  'tiptop abaya house',
  'tiptop abaya',
  'abaya house',
  'abaya online pakistan',
  'black abaya',
  'embroidered abaya',
  'open front abaya',
  'butterfly abaya',
  'umrah abaya',
  'party wear abaya',
  'abaya cash on delivery',
]

export async function generateMetadata(): Promise<Metadata> {
  const s = readSettings((await getCatalog()).settings)
  const title = `${s.name} | Abaya in Karachi & Pakistan`
  const description =
    'TipTop Abaya House, Karachi: shop black, embroidered, open-front, butterfly and Umrah abayas. Cash on delivery across Pakistan and free delivery in Karachi.'
  return {
    metadataBase: new URL(SITE_URL),
    title: { default: title, template: `%s | ${s.name}` },
    description,
    applicationName: s.name,
    keywords: KEYWORDS,
    authors: [{ name: s.name }],
    creator: s.name,
    publisher: s.name,
    formatDetection: { telephone: false },
    openGraph: {
      type: 'website',
      siteName: s.name,
      locale: SITE_LOCALE,
      title,
      description,
      images: [{ url: DEFAULT_OG_IMAGE, width: 1200, height: 630, alt: `${s.name}, abayas in Karachi` }],
    },
    twitter: { card: 'summary_large_image', title, description, images: [DEFAULT_OG_IMAGE] },
    robots: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1 },
    icons: {
      icon: [
        { url: '/brand/favicon-32.png', sizes: '32x32', type: 'image/png' },
        { url: '/brand/favicon-512.png', sizes: '512x512', type: 'image/png' },
      ],
      apple: '/brand/favicon-512.png',
    },
    verification: {
      google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION || undefined,
      other: process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION
        ? { 'msvalidate.01': process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION }
        : undefined,
    },
    category: 'fashion',
  }
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#faf7f2',
}

/** "Rs 2,000 - Rs 25,000" from the live catalogue, or undefined when there are no products. */
function priceRange(prices: number[]): string | undefined {
  if (!prices.length) return undefined
  return `${formatPrice(Math.min(...prices))} - ${formatPrice(Math.max(...prices))}`
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const catalog = await getCatalog()
  const s = readSettings(catalog.settings)
  const store = storeLd({
    name: s.name,
    description:
      'Abaya house in Karachi selling black, embroidered, open-front, butterfly and Umrah abayas online across Pakistan with cash on delivery.',
    address: s.address,
    phone: s.phoneDisplay,
    email: s.email,
    sameAs: Object.values(s.social).filter(Boolean),
    priceRange: priceRange(catalog.products.map((p) => p.price)),
  })
  return (
    <html lang="en-PK" data-scroll-behavior="smooth" className={`${sans.variable} ${serif.variable}`}>
      <body>
        <JsonLd data={[store, websiteLd(s.name)]} />
        <AppProviders catalog={toStoreCatalog(catalog)}>
          <SiteLayout>{children}</SiteLayout>
        </AppProviders>
      </body>
    </html>
  )
}
