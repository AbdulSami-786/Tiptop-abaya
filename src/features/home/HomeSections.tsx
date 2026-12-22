'use client'

import { formatPrice } from '@/lib/format'
import { LANDINGS } from '@/lib/seo/landings'
import { useId, useState } from 'react'
import Link from 'next/link'
import { Banknote, MapPin, RefreshCw, Sparkles } from 'lucide-react'
import { useStore } from '@/providers/storeContext'
import { SectionHeader } from '@/components/SectionHeader'
import { ButtonLink } from '@/components/ui/Button'
import { Img } from '@/components/ui/Img'
import { Stars } from '@/components/ui/Rating'
import { ProductCard } from '@/features/product/ProductCard'
import { cn } from '@/lib/cn'
import { formatDate } from '@/lib/format'
import { productsForCollection } from '@/lib/filters'
import { isSoldOut } from '@/lib/product'
import type { Banner, Product, Review } from '@/lib/types'
import { InstagramIcon } from '@/components/ui/icons'

const TRUST = [
  { icon: MapPin, text: 'Nationwide delivery' },
  { icon: Banknote, text: 'Cash on Delivery' },
  { icon: RefreshCw, text: 'Easy 7-day exchange' },
  { icon: Sparkles, text: 'Premium quality fabrics' },
]

export function TrustStrip() {
  return (
    <section aria-label="Why shop with us" className="border-y border-line bg-surface">
      <ul className="container grid grid-cols-2 lg:grid-cols-4">
        {TRUST.map(({ icon: Icon, text }) => (
          <li
            key={text}
            className="flex items-center justify-center gap-2.5 px-2 py-4 text-center text-[12px] font-medium uppercase tracking-brand md:text-[13px]"
          >
            <Icon className="hidden h-[18px] w-[18px] shrink-0 sm:block" aria-hidden />
            {text}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Category tiles: the `show_on_home` collections from the Collections tab. The tile pictures carry their own label. */
export function CategoryTiles() {
  const { catalog } = useStore()
  const tiles = catalog.collections.filter((c) => c.showOnHome && c.tileImage)
  if (tiles.length === 0) return null
  return (
    <section className="section container" aria-labelledby="tiles-title">
      <SectionHeader id="tiles-title" title="Shop by category" align="center" />
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-6">
        {tiles.map((c, i) => (
          <li key={c.handle}>
            <Link
              href={`/collections/${c.handle}`}
              aria-label={c.title}
              className="group block overflow-hidden bg-surface"
            >
              <Img
                src={c.tileImage}
                alt=""
                sizes="(min-width:768px) 33vw, 50vw"
                className="aspect-[3/4] w-full object-cover transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none"
                loading={i < 2 ? 'eager' : 'lazy'}
              />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Sale / promotion band, written in the Banners tab (placement = promo). Plain text on a dark band, so the offer is exactly what you typed. */
export function PromoBanner({ banner }: { banner: Banner }) {
  const hasImage = banner.desktopImage !== ''
  if (hasImage) {
    return (
      <section aria-label={banner.heading || 'Promotion'} className="section container">
        <Link href={banner.buttonLink || '/collections/all'} className="block">
          <picture>
            {banner.mobileImage && <source media="(max-width: 767px)" srcSet={banner.mobileImage} />}
            <img
              src={banner.desktopImage}
              alt={[banner.heading, banner.subheading].filter(Boolean).join('. ')}
              loading="lazy"
              className="w-full"
            />
          </picture>
        </Link>
      </section>
    )
  }
  return (
    <section aria-label={banner.heading || 'Promotion'} className="bg-ink text-ivory">
      <div className="container flex flex-col items-start gap-6 py-12 md:flex-row md:items-center md:justify-between md:py-16">
        <div className="max-w-xl">
          {banner.eyebrow && <p className="eyebrow mb-3 !text-gold">{banner.eyebrow}</p>}
          <h2 className="font-serif text-4xl leading-tight md:text-5xl">{banner.heading}</h2>
          {banner.subheading && <p className="mt-3 text-ivory/80">{banner.subheading}</p>}
        </div>
        {banner.buttonText && (
          <ButtonLink
            href={banner.buttonLink || '/collections/all'}
            className="!border-ivory !bg-ivory !text-ink hover:!bg-transparent hover:!text-ivory"
          >
            {banner.buttonText}
          </ButtonLink>
        )}
      </div>
    </section>
  )
}

/** Best sellers with tabs by category. Until some products carry the Best Seller badge it is shown as a plain "Featured" list. */
export function BestSellers({ products, isBestSellers }: { products: Product[]; isBestSellers: boolean }) {
  const baseId = useId()
  const [tab, setTab] = useState('All')
  if (products.length === 0) return null
  const categories = ['All', ...Array.from(new Set(products.map((p) => p.category)))]
  const active = categories.includes(tab) ? tab : 'All'
  const shown = (active === 'All' ? products : products.filter((p) => p.category === active)).slice(0, 8)
  return (
    <section className="section container" aria-labelledby="best-title">
      <SectionHeader
        id="best-title"
        title={isBestSellers ? 'Best sellers' : 'Featured abayas'}
        eyebrow={isBestSellers ? 'Customer favourites' : 'Our picks'}
        align="center"
      />
      {categories.length > 2 && (
        <div
          role="tablist"
          aria-label="Products by category"
          className="no-scrollbar -mx-4 mb-8 flex justify-start gap-2 overflow-x-auto px-4 md:justify-center"
        >
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              role="tab"
              id={`${baseId}-${c}`}
              aria-selected={active === c}
              aria-controls={`${baseId}-panel`}
              onClick={() => setTab(c)}
              className={cn(
                'h-10 shrink-0 border px-4 text-[13px] font-medium uppercase tracking-brand',
                active === c ? 'border-ink bg-ink text-ivory' : 'border-line bg-white hover:border-ink',
              )}
            >
              {c}
            </button>
          ))}
        </div>
      )}
      <div id={`${baseId}-panel`} role="tabpanel" aria-labelledby={`${baseId}-${active}`}>
        <ul className="grid grid-cols-2 gap-x-3 gap-y-8 md:gap-x-6 lg:grid-cols-4">
          {shown.map((p) => (
            <li key={p.handle}>
              <ProductCard product={p} />
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-10 text-center">
        <ButtonLink href="/collections/all" variant="outline">
          View all abayas
        </ButtonLink>
      </div>
    </section>
  )
}

const OCCASIONS = [
  {
    handle: 'everyday-office',
    title: 'Everyday & Office',
    text: 'Easy, polished abayas for the daily routine.',
  },
  { handle: 'occasion', title: 'Weddings & Eid', text: 'Embroidered statement pieces for celebrations.' },
  { handle: 'umrah-prayer', title: 'Umrah & Prayer', text: 'Light, easy-care abayas for the journey.' },
]

/** "Shop by occasion": each card uses the lead photo of the first available product in that collection. */
export function OccasionCards() {
  const { catalog, collectionByHandle } = useStore()
  const cards = OCCASIONS.flatMap((o) => {
    const c = collectionByHandle.get(o.handle)
    if (!c) return []
    const items = productsForCollection(catalog.products, c)
    const lead = items.find((p) => !isSoldOut(p)) ?? items[0]
    return lead ? [{ ...o, image: lead.images[0] ?? '' }] : []
  })
  if (cards.length === 0) return null
  return (
    <section className="section container" aria-labelledby="occasion-title">
      <SectionHeader id="occasion-title" title="Shop by occasion" align="center" />
      <ul className="grid gap-4 md:grid-cols-3 md:gap-6">
        {cards.map((c) => (
          <li key={c.handle}>
            <Link
              href={`/collections/${c.handle}`}
              className="group flex h-full items-stretch bg-surface md:flex-col"
            >
              <div className="w-2/5 shrink-0 overflow-hidden md:w-full">
                <Img
                  src={c.image}
                  alt=""
                  sizes="(min-width:768px) 33vw, 40vw"
                  className="aspect-product h-full w-full object-cover object-product transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none"
                />
              </div>
              <div className="flex flex-col justify-center p-5 md:p-6">
                <h3 className="font-serif text-2xl md:text-3xl">{c.title}</h3>
                <p className="mt-2 text-sm text-muted">{c.text}</p>
                <span className="mt-4 text-[13px] font-medium uppercase tracking-brand underline underline-offset-4">
                  Shop now
                </span>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Approved reviews from the Reviews tab. Hidden until there is at least one: no placeholder reviews. */
export function ReviewsStrip({ reviews }: { reviews: Review[] }) {
  const { productByHandle, overallRating } = useStore()
  if (reviews.length === 0) return null
  return (
    <section className="section bg-surface" aria-labelledby="reviews-home-title">
      <div className="container">
        <SectionHeader id="reviews-home-title" title="Loved by our customers" align="center" />
        {overallRating.count > 0 && (
          <p className="-mt-4 mb-8 flex items-center justify-center gap-2 text-sm text-muted">
            <Stars value={overallRating.average} size={16} /> {overallRating.average.toFixed(1)} from{' '}
            {overallRating.count} {overallRating.count === 1 ? 'review' : 'reviews'}
          </p>
        )}
        <ul className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 md:mx-0 md:px-0">
          {reviews.slice(0, 10).map((r) => {
            const p = productByHandle.get(r.productHandle)
            return (
              <li key={r.id} className="w-[80%] shrink-0 snap-start bg-white p-6 sm:w-[46%] lg:w-[31%]">
                <Stars value={r.rating} size={15} />
                <p className="mt-3 leading-relaxed">â€œ{r.text}â€</p>
                <p className="mt-4 text-sm">
                  <strong className="font-medium">{r.name}</strong>
                  {r.city && <span className="text-muted"> Â· {r.city}</span>}
                </p>
                {p && (
                  <Link
                    href={`/products/${p.handle}`}
                    className="mt-1 block text-[13px] text-muted underline underline-offset-4"
                  >
                    {p.title}
                  </Link>
                )}
                {r.createdAt && <p className="mt-1 text-[12px] text-muted">{formatDate(r.createdAt)}</p>}
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}

/** Instagram grid: shown only when `instagram_url` and the `instagram_N_image` settings are filled in. */
export function InstagramGrid() {
  const { settings } = useStore()
  if (!settings.social.instagram || settings.instagramPosts.length === 0) return null
  return (
    <section className="section container" aria-labelledby="ig-title">
      <SectionHeader id="ig-title" title="Follow us on Instagram" align="center" />
      <ul className="grid grid-cols-3 gap-1.5 md:grid-cols-6 md:gap-3">
        {settings.instagramPosts.map((post, i) => (
          <li key={i}>
            <a
              href={post.link}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Instagram post ${i + 1} (opens in a new tab)`}
              className="block bg-surface"
            >
              <Img
                src={post.image}
                alt=""
                sizes="(min-width:768px) 16vw, 33vw"
                className="aspect-square w-full object-cover"
              />
            </a>
          </li>
        ))}
      </ul>
      <p className="mt-6 text-center">
        <a
          href={settings.social.instagram}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 text-sm underline underline-offset-4"
        >
          <InstagramIcon className="h-4 w-4" /> Follow us
        </a>
      </p>
    </section>
  )
}

export function BrandStory() {
  const { settings } = useStore()
  return (
    <section className="section container" aria-labelledby="story-title">
      <div className="mx-auto max-w-2xl text-center">
        <p className="eyebrow mb-3">Our story</p>
        <h2 id="story-title" className="h2">
          Modest wear that feels as good as it looks
        </h2>
        <p className="mt-5 leading-relaxed text-muted">
          {settings.name} makes premium abayas for women who want comfort, quality and clean, flattering
          shapes. Every piece starts with fabric we would wear ourselves, is checked before it leaves us, and
          is delivered across Pakistan with Cash on Delivery.
        </p>
        <ButtonLink href="/pages/about" variant="outline" className="mt-8">
          Read our story
        </ButtonLink>
      </div>
    </section>
  )
}

/** Collapsible SEO paragraph from the `home_seo_text` setting. The text stays in the page for search engines. */
export function SeoText() {
  const { settings, catalog } = useStore()
  // The text comes from the Settings tab. Orders are no longer taken on WhatsApp, so a sentence that promises it is left out.
  const ownerText = settings.homeSeoText
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => !/whatsapp/i.test(sentence))
    .join(' ')
  const prices = catalog.products.map((p) => p.price)
  const from = prices.length ? formatPrice(Math.min(...prices)) : ''
  const links = [
    'abaya-in-karachi',
    'best-abaya-in-pakistan',
    'black-abaya',
    'embroidered-abaya',
    'open-front-abaya',
    'butterfly-abaya',
    'umrah-abaya',
    'party-wear-abaya',
  ]
  return (
    <section className="container pb-12 md:pb-16" aria-labelledby="about-home">
      <div className="mx-auto max-w-3xl border-t border-line pt-8">
        <h2 id="about-home" className="h2 text-center">
          {settings.name}: abaya in Karachi and across Pakistan
        </h2>
        <p className="mt-4 leading-relaxed text-muted">
          {ownerText ||
            `${settings.name} is an abaya house in Karachi. Browse ${catalog.products.length} designs${from ? ` from ${from}` : ''}, including black, embroidered, open-front, butterfly and Umrah abayas.`}
        </p>
        <p className="mt-3 leading-relaxed text-muted">
          Looking for the best abaya in Pakistan? Order online, pay cash on delivery and exchange within 7
          days if the size is not right.
          {settings.address ? ` Visit us at ${settings.address}.` : ''}
        </p>
        <ul className="mt-5 flex flex-wrap justify-center gap-2" aria-label="Popular searches">
          {links.map((slug) => (
            <li key={slug}>
              <Link
                href={`/${slug}`}
                className="inline-block rounded-full border border-line px-4 py-2 text-sm hover:border-ink"
              >
                {LANDINGS.find((l) => l.slug === slug)?.h1}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
