import { absoluteUrl } from '@/lib/env'

export const DEFAULT_OG_IMAGE = '/brand/og-share-1200x630.jpg'
export const SITE_LOCALE = 'en_PK'
const STORE = 'TipTop Abaya House'
const SITE_TITLE = `${STORE} | Abaya in Karachi & Pakistan`
const SITE_DESCRIPTION =
  'TipTop Abaya House, Karachi: shop black, embroidered, open-front, butterfly and Umrah abayas. Cash on delivery across Pakistan and free delivery in Karachi.'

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

export interface PageMeta {
  /** page title WITHOUT the store name ("| TipTop Abaya House" is added) */
  title: string
  description: string
  /** path for the canonical link, e.g. /products/noor-abaya (never include filters or ?query) */
  path: string
  image?: string
  imageAlt?: string
  keywords?: string[]
  /** use the title exactly as written (no "| store name") */
  absoluteTitle?: boolean
  storeName?: string
}

export interface ShareImage {
  url: string
  alt: string
  width?: number
  height?: number
}

/** Everything about a page that belongs in <head>. */
export interface Head {
  title: string
  description: string
  keywords: string[]
  storeName: string
  robots: string
  canonical?: string
  share: { title: string; description: string; url?: string; image: ShareImage }
}

/** Titles, descriptions, canonical link and the Facebook / WhatsApp / X share preview for one page. */
export function pageMetadata(m: PageMeta): Head {
  const storeName = m.storeName ?? STORE
  const title = m.absoluteTitle ? m.title : `${m.title} | ${storeName}`
  const url = absoluteUrl(m.path).replace(/\/$/, '')
  return {
    title,
    description: m.description,
    keywords: m.keywords?.length ? m.keywords : KEYWORDS,
    storeName,
    robots: 'index, follow, max-image-preview:large, max-snippet:-1',
    canonical: url,
    share: {
      title,
      description: m.description,
      url,
      image: { url: absoluteUrl(m.image ?? DEFAULT_OG_IMAGE), alt: m.imageAlt ?? m.title },
    },
  }
}

/** Pages that must stay out of Google (cart, checkout, account …). */
export function noIndex(title: string, storeName = STORE): Head {
  return {
    title: `${title} | ${storeName}`,
    description: SITE_DESCRIPTION,
    keywords: KEYWORDS,
    storeName,
    robots: 'noindex, nofollow',
    share: {
      title: SITE_TITLE.replace(STORE, storeName),
      description: SITE_DESCRIPTION,
      image: {
        url: absoluteUrl(DEFAULT_OG_IMAGE),
        width: 1200,
        height: 630,
        alt: `${storeName}, abayas in Karachi`,
      },
    },
  }
}

export type HeadTag = ['meta' | 'link', Record<string, string>]

/** The tags for one page, in the order they are written. The <title> is separate. */
export function headTags(h: Head): HeadTag[] {
  const name = (key: string, content: string | undefined): HeadTag[] =>
    content ? [['meta', { name: key, content }]] : []
  const property = (key: string, content: string | number | undefined): HeadTag[] =>
    content ? [['meta', { property: key, content: String(content) }]] : []
  const { share } = h
  return [
    ...name('description', h.description),
    ...name('application-name', h.storeName),
    ...name('author', h.storeName),
    ...name('keywords', h.keywords.join(',')),
    ...name('creator', h.storeName),
    ...name('publisher', h.storeName),
    ...name('robots', h.robots),
    ...(h.canonical ? [['link', { rel: 'canonical', href: h.canonical }] as HeadTag] : []),
    ...property('og:title', share.title),
    ...property('og:description', share.description),
    ...property('og:url', share.url),
    ...property('og:site_name', h.storeName),
    ...property('og:locale', SITE_LOCALE),
    ...property('og:image', share.image.url),
    ...property('og:image:width', share.image.width),
    ...property('og:image:height', share.image.height),
    ...property('og:image:alt', share.image.alt),
    ...property('og:type', 'website'),
    ...name('twitter:card', 'summary_large_image'),
    ...name('twitter:title', share.title),
    ...name('twitter:description', share.description),
    ...name('twitter:image', share.image.url),
  ]
}
