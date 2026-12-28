import type { Metadata } from 'next'
import { JsonLd } from '@/components/JsonLd'
import HomePage from '@/features/home/HomePage'
import { getCatalog } from '@/lib/catalog.server'
import { itemListLd } from '@/lib/seo/structuredData'
import { pageMetadata } from '@/lib/seo/metadata'
import { readSettings } from '@/lib/settings'

// upper limit only: the catalogue fetch (CATALOG_REVALIDATE_SECONDS, default 300) sets the real interval, see catalog.server.ts
export const revalidate = 86400

export async function generateMetadata(): Promise<Metadata> {
  const s = readSettings((await getCatalog()).settings)
  return pageMetadata({
    title: `${s.name} | Abaya in Karachi & Pakistan`,
    absoluteTitle: true,
    description:
      'TipTop Abaya House, Karachi: shop black, embroidered, open-front, butterfly and Umrah abayas. Cash on delivery across Pakistan and free delivery in Karachi.',
    path: '/',
    storeName: s.name,
  })
}

export default async function Page() {
  const catalog = await getCatalog()
  return (
    <>
      <JsonLd
        data={itemListLd(
          'Featured abayas',
          catalog.products
            .filter((p) => p.featured)
            .slice(0, 12)
            .map((p) => ({ name: p.title, path: `/products/${p.handle}`, image: p.images[0] })),
        )}
      />
      <HomePage />
    </>
  )
}
