import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { JsonLd } from '@/components/JsonLd'
import LandingPage from '@/features/landing/LandingPage'
import { getCatalog } from '@/lib/catalog.server'
import { breadcrumbLd, collectionPageLd, faqLd, itemListLd } from '@/lib/seo/structuredData'
import { LANDINGS, getLanding, landingContext } from '@/lib/seo/landings'
import { pageMetadata } from '@/lib/seo/metadata'
import { readSettings } from '@/lib/settings'

// upper limit only: the catalogue fetch (CATALOG_REVALIDATE_SECONDS, default 300) sets the real interval, see catalog.server.ts
export const revalidate = 86400
export const dynamicParams = false

export const generateStaticParams = () => LANDINGS.map((l) => ({ landing: l.slug }))

type Props = { params: Promise<{ landing: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const l = getLanding((await params).landing)
  if (!l) return {}
  const catalog = await getCatalog()
  const first = catalog.products.find(l.match)
  return pageMetadata({
    title: l.title,
    description: l.description,
    path: `/${l.slug}`,
    image: first?.images[0],
    keywords: l.keywords,
  })
}

export default async function Page({ params }: Props) {
  const l = getLanding((await params).landing)
  if (!l) notFound()
  const catalog = await getCatalog()
  const settings = readSettings(catalog.settings)
  const ctx = landingContext(l, catalog, settings)
  const path = `/${l.slug}`
  return (
    <>
      <JsonLd
        data={[
          collectionPageLd(l.h1, l.description, path),
          breadcrumbLd([
            { name: 'Home', path: '/' },
            { name: l.h1, path },
          ]),
          itemListLd(
            l.h1,
            ctx.matches
              .slice(0, 24)
              .map((p) => ({ name: p.title, path: `/products/${p.handle}`, image: p.images[0] })),
          ),
          faqLd(l.faqs(ctx)),
        ]}
      />
      <LandingPage slug={l.slug} />
    </>
  )
}
