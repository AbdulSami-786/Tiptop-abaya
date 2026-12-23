import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { JsonLd } from '@/components/JsonLd'
import ContentPage from '@/features/pages/ContentPage'
import { CONTENT_PAGES, excerpt, fillPlaceholders, getPage, parseFaq } from '@/lib/content'
import { getSettings } from '@/lib/catalog.server'
import { breadcrumbLd, faqLd } from '@/lib/seo/structuredData'
import { pageMetadata } from '@/lib/seo/metadata'

export const dynamicParams = false
export const generateStaticParams = () => CONTENT_PAGES.map((p) => ({ slug: p.slug }))

type Props = { params: Promise<{ slug: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = getPage((await params).slug)
  if (!page) return {}
  const settings = await getSettings()
  const text = fillPlaceholders(page.markdown, settings)
  return pageMetadata({
    title: page.seoTitle ?? page.title,
    description: page.description ?? excerpt(text),
    path: `/pages/${page.slug}`,
    storeName: settings.name,
  })
}

export default async function Page({ params }: Props) {
  const { slug } = await params
  const page = getPage(slug)
  if (!page) notFound()
  const settings = await getSettings()
  const faq = slug === 'faq' ? parseFaq(fillPlaceholders(page.markdown, settings)) : []
  return (
    <>
      <JsonLd
        data={[
          breadcrumbLd([
            { name: 'Home', path: '/' },
            { name: page.title, path: `/pages/${page.slug}` },
          ]),
          ...(faq.length ? [faqLd(faq)] : []),
        ]}
      />
      <ContentPage slug={slug} />
    </>
  )
}
