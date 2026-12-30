import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import { Link, useRouter } from '@/router'
import { Banknote, Ruler, ShieldCheck, Truck } from 'lucide-react'
import { useStore } from '@/providers/storeContext'
import { Markdown } from '@/components/Markdown'
import { ProductCarousel } from '@/components/ProductCarousel'
import { SectionHeader } from '@/components/SectionHeader'
import { Accordion } from '@/components/ui/Accordion'
import { Badge } from '@/components/ui/Badge'
import { badgeTone } from '@/components/ui/badgeTone'
import { Breadcrumbs } from '@/components/ui/Breadcrumbs'
import { Button } from '@/components/ui/Button'
import { Price } from '@/components/ui/Price'
import { QuantityStepper } from '@/components/ui/QuantityStepper'
import { RatingLine } from '@/components/ui/Rating'
import { SizePills } from '@/components/ui/SizePills'
import { Swatch } from '@/components/ui/Swatch'
import { FREE_KARACHI } from '@/lib/karachi'
import { useAddToCart } from '@/features/cart/useAddToCart'
import NotFoundPage from '@/features/pages/NotFoundPage'
import { ReviewsSection } from '@/features/reviews/ReviewsSection'
import { WishlistButton } from '@/features/wishlist/WishlistButton'
import { fillPlaceholders, getMarkdown } from '@/lib/content'
import { estimateDelivery } from '@/lib/delivery'
import { formatPrice } from '@/lib/format'
import { trackViewContent } from '@/lib/pixel'
import {
  defaultColor,
  discountPercent,
  includesFreeScarf,
  imagesForColor,
  isColorAvailable,
  isMadeToOrder,
  isSoldOut,
  lowStockMessage,
  savings,
  sizesAvailableFor,
  variantFor,
} from '@/lib/product'
import { completeTheLook, relatedProducts } from '@/lib/recommend'
import type { Product } from '@/lib/types'
import { MAX_QTY } from '@/store/cart'
import { usePrefs } from '@/store/prefs'
import { useRecentlyViewed } from '@/store/recentlyViewed'
import { useUi } from '@/store/ui'
import { Gallery } from './Gallery'
import { RecentlyViewed } from './RecentlyViewed'
import { StickyBar } from './StickyBar'

const SizeGuideDrawer = lazy(() => import('./SizeGuideDrawer'))

const stripHeading = (md: string) => md.replace(/^# .*\n+/, '')

function ProductView({ product }: { product: Product }) {
  const router = useRouter()
  const { settings, catalog, ratingFor } = useStore()
  const addToCart = useAddToCart()
  const pushRecent = useRecentlyViewed((s) => s.push)
  const { openChat, setStickyBarVisible, sizeGuideOpen, openSizeGuide, closeSizeGuide } = useUi()
  const city = usePrefs((s) => s.city)
  const setCity = usePrefs((s) => s.setCity)

  const [color, setColor] = useState(() => defaultColor(product))
  const [size, setSize] = useState('')
  const [qty, setQty] = useState(1)
  const [hijab, setHijab] = useState(false)
  const [sizeError, setSizeError] = useState(false)
  const [barVisible, setBarVisible] = useState(false)
  const addRef = useRef<HTMLDivElement>(null)
  const sizeRef = useRef<HTMLDivElement>(null)

  const path = `/products/${product.handle}`
  const images = imagesForColor(product, color)
  const available = sizesAvailableFor(product, color)
  const variant = size ? variantFor(product, color, size) : undefined
  const soldOut = isSoldOut(product)
  const colorSoldOut = !isColorAvailable(product, color)
  const madeToOrder = isMadeToOrder(product)
  const rating = ratingFor(product.handle)
  const pct = discountPercent(product)
  const maxQty = variant
    ? variant.allowBackorder
      ? MAX_QTY
      : Math.max(1, Math.min(MAX_QTY, variant.stock))
    : MAX_QTY
  const quantity = Math.min(qty, maxQty)
  const lowStock = size ? lowStockMessage(product, color, size) : null
  const cityRow = catalog.cities.find((c) => c.city === city)
  const estimate = estimateDelivery(product, cityRow, settings)
  const codBlocked = cityRow ? !cityRow.codAvailable : false

  // breadcrumb: Home / collection for this category / product (prefer the most specific collection)
  const collection = useMemo(
    () =>
      catalog.collections
        .filter(
          (c) =>
            c.filterField === 'category' &&
            c.filterValue
              .split(',')
              .map((v) => v.trim())
              .includes(product.category),
        )
        .sort((a, b) => a.filterValue.split(',').length - b.filterValue.split(',').length)[0],
    [catalog.collections, product.category],
  )
  const crumbs = [
    { name: 'Home', path: '/' },
    ...(collection
      ? [{ name: collection.title, path: `/collections/${collection.handle}` }]
      : [{ name: 'All abayas', path: '/collections/all' }]),
    { name: product.title, path },
  ]

  const look = useMemo(() => completeTheLook(catalog.products, product, [], 4), [catalog.products, product])
  const related = useMemo(() => relatedProducts(catalog.products, product, 8), [catalog.products, product])

  useEffect(() => {
    pushRecent(product.handle)
  }, [pushRecent, product.handle])

  const viewSent = useRef(false)
  useEffect(() => {
    if (viewSent.current) return
    viewSent.current = true
    trackViewContent(product)
  }, [product])

  // mobile sticky bar: show once the main button has scrolled past the top
  useEffect(() => {
    const el = addRef.current
    if (!el) return
    const io = new IntersectionObserver(([e]) =>
      setBarVisible(!!e && !e.isIntersecting && e.boundingClientRect.top < 0),
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])
  useEffect(() => {
    setStickyBarVisible(barVisible)
    return () => setStickyBarVisible(false)
  }, [barVisible, setStickyBarVisible])

  const pickColor = (name: string) => {
    setColor(name)
    if (size && !sizesAvailableFor(product, name).has(size)) setSize('')
  }

  const pickSize = (s: string) => {
    setSize(s)
    setSizeError(false)
  }

  /** returns true when the item was added */
  const add = (openDrawer: boolean): boolean => {
    if (!size) {
      setSizeError(true)
      sizeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return false
    }
    return addToCart(product, color, size, { qty: quantity, hijab, openDrawer })
  }

  const statusTone = soldOut ? 'text-muted' : madeToOrder ? 'text-gold' : 'text-ok'
  const statusText = soldOut
    ? 'Currently sold out'
    : product.deliveryNote || (madeToOrder ? 'Made to order' : 'Ready to ship')
  const faqIds = ['description', 'fabric', 'care', 'shipping', 'returns']

  return (
    <>
      <article className="container py-5 md:py-10">
        <Breadcrumbs items={crumbs} />

        <div className="mt-4 grid gap-8 lg:mt-6 lg:grid-cols-12 lg:gap-12">
          <div className="lg:col-span-7">
            <Gallery key={color} images={images} title={`${product.title} in ${color}`} />
          </div>

          <div className="lg:sticky lg:top-32 lg:col-span-5 lg:self-start">
            <div className="flex flex-wrap gap-1.5">
              {pct > 0 && <Badge tone="sale">-{pct}%</Badge>}
              {product.badges
                .filter((b) => b.toLowerCase() !== 'sale')
                .map((b) => (
                  <Badge key={b} tone={badgeTone(b)}>
                    {b}
                  </Badge>
                ))}
            </div>

            <div className="mt-3 flex items-start justify-between gap-4">
              <h1 className="font-serif text-4xl leading-tight md:text-5xl">{product.title}</h1>
              <WishlistButton
                handle={product.handle}
                title={product.title}
                className="mt-1 border border-line"
              />
            </div>
            <p className="mt-1 text-[13px] text-muted">SKU: {variant?.sku ?? product.sku}</p>

            {rating.count > 0 && (
              <a href="#reviews" className="mt-2 inline-block hover:underline">
                <RatingLine average={rating.average} count={rating.count} />
              </a>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Price price={product.price} compareAt={product.compareAtPrice} size="lg" />
              {pct > 0 && (
                <span className="bg-sale/10 px-2.5 py-1 text-[13px] font-medium text-sale">
                  Save {formatPrice(savings(product))} ({pct}%)
                </span>
              )}
            </div>

            <p className={`mt-4 flex items-center gap-2 text-sm ${statusTone}`}>
              <span aria-hidden className="h-2 w-2 rounded-full bg-current" />
              {statusText}
            </p>
            {lowStock && <p className="mt-1 text-sm font-medium text-sale">{lowStock}</p>}

            {/* colour */}
            <div className="mt-6">
              <p className="field-label">
                Colour: <span className="font-normal normal-case tracking-normal">{color}</span>
              </p>
              <div role="radiogroup" aria-label="Colour" className="flex flex-wrap gap-2">
                {product.colors.map((c) => (
                  <Swatch
                    key={c.name}
                    name={c.name}
                    hex={c.hex}
                    selected={c.name === color}
                    unavailable={!isColorAvailable(product, c.name)}
                    onClick={() => pickColor(c.name)}
                  />
                ))}
              </div>
              {colorSoldOut && !soldOut && (
                <p className="mt-2 text-sm text-sale">{color} is sold out. Please choose another colour.</p>
              )}
            </div>

            {/* size */}
            <div ref={sizeRef} className="mt-6">
              <div className="mb-2 flex items-center justify-between">
                <p className="field-label !mb-0">Size</p>
                <button
                  type="button"
                  onClick={openSizeGuide}
                  className="flex items-center gap-1.5 text-[13px] underline underline-offset-4"
                >
                  <Ruler className="h-4 w-4" aria-hidden /> Size guide
                </button>
              </div>
              <div aria-describedby={sizeError ? 'size-error' : undefined}>
                <SizePills sizes={product.sizes} selected={size} available={available} onSelect={pickSize} />
              </div>
              {sizeError && !size && (
                <p id="size-error" role="alert" className="field-error">
                  Please select a size
                </p>
              )}
            </div>

            {product.modelNote && <p className="mt-4 text-sm italic text-muted">{product.modelNote}</p>}

            {includesFreeScarf(product) && (
              <p className="mt-5 border border-line bg-white p-3 text-sm font-medium text-ok">
                Scarf free with this abaya
              </p>
            )}
            {settings.pricing.hijabAddonPrice > 0 && !includesFreeScarf(product) && (
              <label className="mt-5 flex cursor-pointer items-center gap-3 border border-line bg-white p-3 text-sm">
                <input
                  type="checkbox"
                  checked={hijab}
                  onChange={(e) => setHijab(e.target.checked)}
                  className="h-4 w-4 accent-ink"
                />
                <span className="flex-1">Add matching hijab</span>
                <span className="text-muted">+{formatPrice(settings.pricing.hijabAddonPrice)}</span>
              </label>
            )}

            <div className="mt-5 flex items-center gap-4">
              <QuantityStepper value={quantity} max={maxQty} onChange={setQty} />
              {variant && !variant.allowBackorder && variant.stock > 3 && (
                <span className="text-[13px] text-muted">In stock</span>
              )}
            </div>

            {/* actions */}
            <div ref={addRef} className="mt-5 space-y-3">
              {soldOut || colorSoldOut ? (
                <Button full disabled>
                  Sold out
                </Button>
              ) : (
                <>
                  <Button full onClick={() => add(true)} className={!size ? 'opacity-70' : undefined}>
                    Add to cart
                  </Button>
                  <Button
                    full
                    variant="outline"
                    onClick={() => add(false) && router.push('/checkout')}
                    className={!size ? 'opacity-70' : undefined}
                  >
                    Buy now
                  </Button>
                </>
              )}
            </div>

            {/* delivery */}
            <div className="mt-6 space-y-4 border border-line p-4 text-sm">
              <div>
                <label htmlFor="deliver-to" className="field-label">
                  Deliver to
                </label>
                <select
                  id="deliver-to"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="h-11 w-full border border-line bg-white px-3"
                >
                  <option value="">Select your city</option>
                  {[...catalog.cities]
                    .sort((a, b) => a.city.localeCompare(b.city))
                    .map((c) => (
                      <option key={c.city} value={c.city}>
                        {c.city}
                      </option>
                    ))}
                </select>
                <p className="mt-2" aria-live="polite">
                  <strong className="font-medium">Estimated delivery: {estimate.label}</strong>
                  <br />
                  <span className="text-muted">{estimate.detail}</span>
                </p>
              </div>
              <ul className="space-y-2.5 border-t border-line pt-4">
                <li className="flex items-center gap-3">
                  <Banknote className="h-5 w-5 shrink-0" aria-hidden />
                  {codBlocked
                    ? `Cash on Delivery is not available in ${cityRow?.city}`
                    : 'Cash on Delivery available'}
                </li>
                <li className="flex items-center gap-3">
                  <Truck className="h-5 w-5 shrink-0" aria-hidden /> {FREE_KARACHI}
                </li>
                <li className="flex items-center gap-3">
                  <ShieldCheck className="h-5 w-5 shrink-0" aria-hidden /> Secure ordering
                </li>
              </ul>
            </div>

            <div className="mt-6">
              <Accordion
                headingLevel={2}
                defaultOpen={['description']}
                items={[
                  { id: faqIds[0], title: 'Description', content: <p>{product.description}</p> },
                  product.details.length > 0 && {
                    id: faqIds[1],
                    title: 'Fabric & fit',
                    content: (
                      <ul className="list-disc space-y-1.5 pl-5">
                        {product.details.map((d) => (
                          <li key={d}>{d}</li>
                        ))}
                      </ul>
                    ),
                  },
                  product.care.length > 0 && {
                    id: faqIds[2],
                    title: 'Care',
                    content: (
                      <ul className="list-disc space-y-1.5 pl-5">
                        {product.care.map((d) => (
                          <li key={d}>{d}</li>
                        ))}
                      </ul>
                    ),
                  },
                  {
                    id: faqIds[3],
                    title: 'Shipping',
                    content: (
                      <Markdown className="!text-[15px]">
                        {fillPlaceholders(stripHeading(getMarkdown('shipping')), settings)}
                      </Markdown>
                    ),
                  },
                  {
                    id: faqIds[4],
                    title: 'Damaged or wrong items',
                    content: (
                      <Markdown className="!text-[15px]">
                        {fillPlaceholders(stripHeading(getMarkdown('returns-exchange')), settings)}
                      </Markdown>
                    ),
                  },
                ].filter((i): i is { id: string; title: string; content: ReactElement } => !!i)}
              />
              <p className="mt-4 text-[13px] text-muted">
                Need help choosing?{' '}
                <Link href="/pages/faq" className="underline underline-offset-4">
                  Read our FAQ
                </Link>{' '}
                or{' '}
                <button type="button" onClick={openChat} className="underline underline-offset-4">
                  chat with us
                </button>
                .
              </p>
            </div>
          </div>
        </div>
      </article>

      {look.length > 0 && (
        <section className="container py-10 md:py-14" aria-labelledby="look-title">
          <SectionHeader id="look-title" title="Complete the look" />
          <ProductCarousel products={look} label="Complete the look" />
        </section>
      )}

      <ReviewsSection product={product} />

      {related.length > 0 && (
        <section className="container py-10 md:py-14" aria-labelledby="related-title">
          <SectionHeader id="related-title" title="You may also like" />
          <ProductCarousel products={related} label="You may also like" />
        </section>
      )}

      <RecentlyViewed exclude={product.handle} />

      <StickyBar
        visible={barVisible}
        image={images[0]}
        title={product.title}
        price={product.price}
        size={size}
        onAdd={() => add(true)}
      />

      {sizeGuideOpen && (
        <Suspense fallback={null}>
          <SizeGuideDrawer open onClose={closeSizeGuide} />
        </Suspense>
      )}
    </>
  )
}

export default function ProductPage({ handle }: { handle: string }) {
  const { productByHandle } = useStore()
  const product = productByHandle.get(handle)
  if (!product) return <NotFoundPage />
  return <ProductView key={product.handle} product={product} />
}
