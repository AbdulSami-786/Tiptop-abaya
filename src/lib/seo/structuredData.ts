import { absoluteUrl } from '@/lib/env'
import { discountPercent, isSoldOut } from '@/lib/product'
import type { FaqItem } from '@/lib/content'
import type { Product, Review } from '@/lib/types'

export interface Crumb {
  name: string
  path: string
}

type Ld = Record<string, unknown>

export interface StoreIdentity {
  name: string
  description: string
  /** street address as typed in Settings (store_address) */
  address: string
  phone: string
  email: string
  sameAs: string[]
  priceRange?: string
}

/**
 * The shop itself: an Organization that is also a local clothing store in Karachi. Search engines use it for the
 * brand panel and for "abaya in Karachi" style searches. Only facts from the Settings tab are included.
 */
export function storeLd(id: StoreIdentity, logo = '/brand/logo-black.png'): Ld {
  return {
    '@context': 'https://schema.org',
    '@type': ['ClothingStore', 'Organization'],
    '@id': absoluteUrl('/#store'),
    name: id.name,
    alternateName: ['TipTop Abaya', 'TipTop Abaya House Karachi', 'Tiptop Abaya House Pakistan'],
    description: id.description,
    url: absoluteUrl('/'),
    logo: absoluteUrl(logo),
    image: absoluteUrl('/brand/og-share-1200x630.jpg'),
    ...(id.sameAs.length ? { sameAs: id.sameAs } : {}),
    ...(id.phone ? { telephone: id.phone } : {}),
    ...(id.email ? { email: id.email } : {}),
    ...(id.priceRange ? { priceRange: id.priceRange } : {}),
    currenciesAccepted: 'PKR',
    paymentAccepted: 'Cash on Delivery',
    areaServed: { '@type': 'Country', name: 'Pakistan' },
    ...(id.address
      ? {
          address: {
            '@type': 'PostalAddress',
            streetAddress: id.address,
            addressLocality: 'Karachi',
            addressRegion: 'Sindh',
            addressCountry: 'PK',
          },
        }
      : {}),
  }
}

export function websiteLd(name: string): Ld {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': absoluteUrl('/#website'),
    name,
    url: absoluteUrl('/'),
    inLanguage: 'en-PK',
    publisher: { '@id': absoluteUrl('/#store') },
    potentialAction: {
      '@type': 'SearchAction',
      target: `${absoluteUrl('/search')}?q={search_term_string}`,
      'query-input': 'required name=search_term_string',
    },
  }
}

export function breadcrumbLd(crumbs: Crumb[]): Ld {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: c.name,
      item: absoluteUrl(c.path),
    })),
  }
}

export interface ProductLdOptions {
  rating?: { average: number; count: number }
  /** only real, approved reviews from the Reviews tab */
  reviews?: Review[]
  deliveryFee?: number
  brand?: string
}

export function productLd(p: Product, opts: ProductLdOptions = {}): Ld {
  const { rating, reviews = [], deliveryFee = 0, brand = 'TipTop Abaya House' } = opts
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    '@id': absoluteUrl(`/products/${p.handle}#product`),
    name: p.title,
    sku: p.sku,
    description: p.description,
    image: p.images.map(absoluteUrl),
    category: `${p.category} abaya`,
    ...(p.fabric ? { material: p.fabric } : {}),
    ...(p.colors.length ? { color: p.colors.map((c) => c.name).join(', ') } : {}),
    audience: { '@type': 'PeopleAudience', suggestedGender: 'female' },
    brand: { '@type': 'Brand', name: brand },
    offers: {
      '@type': 'Offer',
      url: absoluteUrl(`/products/${p.handle}`),
      priceCurrency: 'PKR',
      price: p.price,
      availability: isSoldOut(p) ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock',
      itemCondition: 'https://schema.org/NewCondition',
      seller: { '@id': absoluteUrl('/#store') },
      ...(discountPercent(p)
        ? { priceValidUntil: new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10) }
        : {}),
      shippingDetails: {
        '@type': 'OfferShippingDetails',
        shippingRate: { '@type': 'MonetaryAmount', value: deliveryFee, currency: 'PKR' },
        shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'PK' },
      },
      hasMerchantReturnPolicy: {
        '@type': 'MerchantReturnPolicy',
        applicableCountry: 'PK',
        returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
        merchantReturnDays: 7,
        refundType: 'https://schema.org/ExchangeRefund',
      },
    },
    ...(rating && rating.count > 0
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: Number(rating.average.toFixed(1)),
            reviewCount: rating.count,
            bestRating: 5,
            worstRating: 1,
          },
        }
      : {}),
    ...(reviews.length
      ? {
          review: reviews.slice(0, 5).map((r) => ({
            '@type': 'Review',
            author: { '@type': 'Person', name: r.name },
            reviewRating: { '@type': 'Rating', ratingValue: r.rating, bestRating: 5, worstRating: 1 },
            reviewBody: r.text,
          })),
        }
      : {}),
  }
}

/** A list of products or pages on a category page (helps search engines understand what the page lists). */
export function itemListLd(name: string, items: { name: string; path: string; image?: string }[]): Ld {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name,
    numberOfItems: items.length,
    itemListElement: items.map((it, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      url: absoluteUrl(it.path),
      name: it.name,
      ...(it.image ? { image: absoluteUrl(it.image) } : {}),
    })),
  }
}

/** A category / landing page. */
export function collectionPageLd(name: string, description: string, path: string): Ld {
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name,
    description,
    url: absoluteUrl(path),
    isPartOf: { '@id': absoluteUrl('/#website') },
    about: { '@id': absoluteUrl('/#store') },
  }
}

export function faqLd(items: FaqItem[]): Ld {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((i) => ({
      '@type': 'Question',
      name: i.question,
      acceptedAnswer: { '@type': 'Answer', text: i.answer },
    })),
  }
}
