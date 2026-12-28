import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { JsonLd } from '@/components/JsonLd'
import ProductPage from '@/features/product/ProductPage'
import { getCatalog } from '@/lib/catalog.server'
import { formatPrice } from '@/lib/format'
import { breadcrumbLd, productLd } from '@/lib/seo/structuredData'
import { pageMetadata } from '@/lib/seo/metadata'
import { readSettings } from '@/lib/settings'

// upper limit only: the catalogue fetch (CATALOG_REVALIDATE_SECONDS, default 300) sets the real interval, see catalog.server.ts
export const revalidate = 86400

type Props = { params: Promise<{ handle: string }> }

export async function generateStaticParams() {
  const catalog = await getCatalog()
  return catalog.products.map((p) => ({ handle: p.handle }))
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)
/** "a classic" / "an embroidered" / "an open-front" */
const withArticle = (word: string) => `${/^[aeiou]/i.test(word) ? 'an' : 'a'} ${word}`

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { handle } = await params
  const catalog = await getCatalog()
  const p = catalog.products.find((x) => x.handle === handle)
  if (!p) return { title: 'Product not found', robots: { index: false } }
  const settings = readSettings(catalog.settings)
  const colourText = p.colors.length === 1 ? `in ${p.colors[0]!.name}` : `in ${p.colors.length} colours`
  const description = clip(
    `Buy ${p.title}, ${withArticle(p.style.toLowerCase())} ${p.category.toLowerCase()} abaya ${colourText}${p.fabric ? `, ${p.fabric} fabric` : ''}, for ${formatPrice(p.price)}. Cash on delivery across Pakistan.`,
    158,
  )
  return pageMetadata({
    // "{name} – Rs {price}" + " | TipTop Abaya House" from the layout stays near 60 characters
    title: `${p.title} – ${formatPrice(p.price)}`,
    description,
    path: `/products/${p.handle}`,
    image: p.images[0],
    imageAlt: p.title,
    storeName: settings.name,
    keywords: [
      p.title.toLowerCase(),
      `${p.style.toLowerCase()} abaya`,
      `${p.category.toLowerCase()} abaya`,
      'abaya in karachi',
    ],
  })
}

export default async function Page({ params }: Props) {
  const { handle } = await params
  const catalog = await getCatalog()
  const p = catalog.products.find((x) => x.handle === handle)
  if (!p) notFound()
  const settings = readSettings(catalog.settings)
  const reviews = catalog.reviews.filter((r) => r.productHandle === p.handle)
  const rating = reviews.length
    ? { average: reviews.reduce((s, r) => s + r.rating, 0) / reviews.length, count: reviews.length }
    : undefined
  return (
    <>
      <JsonLd
        data={[
          productLd(p, { rating, reviews, deliveryFee: settings.pricing.deliveryFee, brand: settings.name }),
          breadcrumbLd([
            { name: 'Home', path: '/' },
            { name: 'All abayas', path: '/collections/all' },
            { name: p.title, path: `/products/${p.handle}` },
          ]),
        ]}
      />
      <ProductPage handle={p.handle} />
    </>
  )
}
