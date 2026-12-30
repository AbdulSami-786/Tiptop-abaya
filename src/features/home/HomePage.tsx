import { useMemo } from 'react'
import { useStore } from '@/providers/storeContext'
import { ProductCarousel } from '@/components/ProductCarousel'
import { SectionHeader } from '@/components/SectionHeader'
import { NewsletterForm } from '@/components/NewsletterForm'
import { RecentlyViewed } from '@/features/product/RecentlyViewed'
import { NEW_YEAR_SALE, hasBadge, isSoldOut } from '@/lib/product'
import { HeroSlider } from './HeroSlider'
import {
  BestSellers,
  BrandStory,
  CategoryTiles,
  InstagramGrid,
  OccasionCards,
  PromoBanner,
  ReviewsStrip,
  SeoText,
  TrustStrip,
} from './HomeSections'

const byOrder = <T extends { sortOrder: number; id: number }>(a: T, b: T) =>
  a.sortOrder - b.sortOrder || a.id - b.id

export default function HomePage() {
  const { catalog, settings } = useStore()

  const heroes = useMemo(
    () => catalog.banners.filter((b) => b.placement === 'hero' && b.desktopImage),
    [catalog.banners],
  )
  const promo = useMemo(() => catalog.banners.find((b) => b.placement === 'promo'), [catalog.banners])

  const newArrivals = useMemo(() => {
    const tagged = catalog.products.filter((p) => hasBadge(p, 'New'))
    const pool = tagged.length ? tagged : [...catalog.products].sort((a, b) => b.id - a.id)
    return pool
      .filter((p) => !isSoldOut(p))
      .sort(byOrder)
      .slice(0, 10)
  }, [catalog.products])

  // Shown while products carry the "New Year Sale" badge; remove the badge in the Sheet and the row disappears.
  const newYearSale = useMemo(
    () => catalog.products.filter((p) => hasBadge(p, NEW_YEAR_SALE) && !isSoldOut(p)).sort(byOrder),
    [catalog.products],
  )

  // "Best sellers" only when products really carry the Best Seller badge; otherwise it is an honest "Featured" list.
  const hasBestSellers = useMemo(
    () => catalog.products.some((p) => hasBadge(p, 'Best Seller')),
    [catalog.products],
  )
  const bestSellers = useMemo(() => {
    const tagged = catalog.products.filter((p) => hasBadge(p, 'Best Seller'))
    const pool = tagged.length ? tagged : catalog.products.filter((p) => p.featured)
    return pool.filter((p) => !isSoldOut(p)).sort(byOrder)
  }, [catalog.products])

  return (
    <>
      <h1 className="sr-only">{settings.name}: abayas in Karachi, delivered across Pakistan</h1>
      {heroes.length > 0 && <HeroSlider banners={heroes} />}
      <TrustStrip />

      {newYearSale.length > 0 && (
        <section className="section container pb-0 md:pb-4" aria-labelledby="new-year-title">
          <SectionHeader id="new-year-title" title="New Year Sale" eyebrow="Special prices" />
          <ProductCarousel products={newYearSale} label="New Year Sale" />
        </section>
      )}

      <CategoryTiles />

      {newArrivals.length > 0 && (
        <section className="section container pt-0 md:pt-4" aria-labelledby="new-title">
          <SectionHeader id="new-title" title="New arrivals" eyebrow="Just in" href="/collections/new-in" />
          <ProductCarousel products={newArrivals} label="New arrivals" />
        </section>
      )}

      {promo && <PromoBanner banner={promo} />}
      <BestSellers products={bestSellers} isBestSellers={hasBestSellers} />
      <OccasionCards />
      <ReviewsStrip reviews={catalog.reviews} />
      <InstagramGrid />
      <BrandStory />

      <section className="section bg-surface" aria-labelledby="news-title">
        <div className="container max-w-xl text-center">
          <p className="eyebrow mb-3">Stay in touch</p>
          <h2 id="news-title" className="h2">
            New arrivals, first
          </h2>
          <p className="mb-6 mt-3 text-muted">
            Join our list for new collections and offers. No spam, unsubscribe any time.
          </p>
          <NewsletterForm source="home" />
        </div>
      </section>

      <SeoText />
      <RecentlyViewed />
    </>
  )
}
