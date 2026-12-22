import type { Metadata } from 'next'
import { absoluteUrl } from '@/lib/env'

export const DEFAULT_OG_IMAGE = '/brand/og-share-1200x630.jpg'
export const SITE_LOCALE = 'en_PK'

export interface PageMeta {
  /** page title WITHOUT the store name (the layout adds "| TipTop Abaya House") */
  title: string
  description: string
  /** path for the canonical link, e.g. /products/noor-abaya (never include filters or ?query) */
  path: string
  image?: string
  imageAlt?: string
  type?: 'website' | 'article'
  keywords?: string[]
  noindex?: boolean
  /** use the title exactly as written (no "| store name") */
  absoluteTitle?: boolean
  storeName?: string
}

/** Titles, descriptions, canonical link and the Facebook / WhatsApp / X share preview for one page. */
export function pageMetadata(m: PageMeta): Metadata {
  const store = m.storeName ?? 'TipTop Abaya House'
  const url = absoluteUrl(m.path)
  const image = absoluteUrl(m.image ?? DEFAULT_OG_IMAGE)
  const fullTitle = m.absoluteTitle ? m.title : `${m.title} | ${store}`
  return {
    title: m.absoluteTitle ? { absolute: m.title } : m.title,
    description: m.description,
    ...(m.keywords?.length ? { keywords: m.keywords } : {}),
    alternates: { canonical: url },
    robots: m.noindex
      ? { index: false, follow: true }
      : { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1 },
    openGraph: {
      type: m.type ?? 'website',
      siteName: store,
      locale: SITE_LOCALE,
      title: fullTitle,
      description: m.description,
      url,
      images: [{ url: image, alt: m.imageAlt ?? m.title }],
    },
    twitter: { card: 'summary_large_image', title: fullTitle, description: m.description, images: [image] },
  }
}

/** Pages that must stay out of Google (cart, checkout, account …). */
export const noIndex = (title: string): Metadata => ({
  title,
  robots: { index: false, follow: false },
})
