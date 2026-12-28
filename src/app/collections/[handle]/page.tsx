import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { JsonLd } from '@/components/JsonLd'
import CollectionPage from '@/features/collection/CollectionPage'
import { getCatalog } from '@/lib/catalog.server'
import { ALL_COLLECTION, productsForCollection } from '@/lib/filters'
import { breadcrumbLd, collectionPageLd, itemListLd } from '@/lib/seo/structuredData'
import { pageMetadata } from '@/lib/seo/metadata'
import { readSettings } from '@/lib/settings'
import { formatPrice } from '@/lib/format'

// upper limit only: the catalogue fetch (CATALOG_REVALIDATE_SECONDS, default 300) sets the real interval, see catalog.server.ts
export const revalidate = 86400

type Props = { params: Promise<{ handle: string }> }

async function load(handle: string) {
  const catalog = await getCatalog()
  const collection =
    handle === ALL_COLLECTION.handle ? ALL_COLLECTION : catalog.collections.find((c) => c.handle === handle)
  if (!collection) return null
  return { catalog, collection, products: productsForCollection(catalog.products, collection) }
}

export async function generateStaticParams() {
  const catalog = await getCatalog()
  return [{ handle: 'all' }, ...catalog.collections.map((c) => ({ handle: c.handle }))]
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await load((await params).handle)
  if (!data) return { title: 'Page not found', robots: { index: false } }
  const { catalog, collection, products } = data
  const prices = products.map((p) => p.price)
  const from = prices.length ? ` From ${formatPrice(Math.min(...prices))}.` : ''
  const settings = readSettings(catalog.settings)
  const description =
    `${collection.title} at ${settings.name}, Karachi: ${products.length} abayas.${from} Cash on delivery across Pakistan.`.slice(
      0,
      160,
    )
  return pageMetadata({
    title: `${/abaya/i.test(collection.title) ? collection.title : `${collection.title} Abayas`} – Buy Online`,
    description,
    path: `/collections/${collection.handle}`,
    image: products[0]?.images[0] ?? collection.tileImage,
    imageAlt: collection.title,
    keywords: [`${collection.title.toLowerCase()}`, 'abaya in karachi', 'buy abaya online pakistan'],
  })
}

export default async function Page({ params }: Props) {
  const { handle } = await params
  const data = await load(handle)
  if (!data) notFound()
  const { collection, products } = data
  const path = `/collections/${collection.handle}`
  return (
    <>
      <JsonLd
        data={[
          collectionPageLd(collection.title, collection.description || collection.title, path),
          breadcrumbLd([
            { name: 'Home', path: '/' },
            { name: collection.title, path },
          ]),
          itemListLd(
            collection.title,
            products
              .slice(0, 24)
              .map((p) => ({ name: p.title, path: `/products/${p.handle}`, image: p.images[0] })),
          ),
        ]}
      />
      <CollectionPage handle={collection.handle} />
    </>
  )
}
