import type { MetadataRoute } from 'next'
import { getCatalog } from '@/lib/catalog.server'
import { CONTENT_PAGES } from '@/lib/content'
import { absoluteUrl } from '@/lib/env'
import { LANDINGS } from '@/lib/seo/landings'

// upper limit only: the catalogue fetch (CATALOG_REVALIDATE_SECONDS, default 300) sets the real interval, see catalog.server.ts
export const revalidate = 86400

/** /sitemap.xml: every page worth indexing. Rebuilt from the Sheet, so new products appear on their own. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const catalog = await getCatalog()
  const changed = new Date(catalog.generatedAt)
  const lastModified = Number.isNaN(changed.getTime()) ? new Date() : changed
  const entry = (
    path: string,
    priority: number,
    changeFrequency: MetadataRoute.Sitemap[number]['changeFrequency'],
    images?: string[],
  ): MetadataRoute.Sitemap[number] => ({
    url: absoluteUrl(path),
    lastModified,
    changeFrequency,
    priority,
    ...(images?.length ? { images: images.map(absoluteUrl) } : {}),
  })
  return [
    entry('/', 1, 'daily'),
    ...LANDINGS.map((l) => entry(`/${l.slug}`, 0.9, 'weekly')),
    entry('/collections/all', 0.9, 'daily'),
    ...catalog.collections.map((c) => entry(`/collections/${c.handle}`, 0.8, 'daily')),
    ...catalog.products.map((p) => entry(`/products/${p.handle}`, 0.7, 'weekly', p.images.slice(0, 4))),
    ...CONTENT_PAGES.map((p) => entry(`/pages/${p.slug}`, 0.4, 'monthly')),
  ]
}
