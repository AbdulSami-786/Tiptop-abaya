'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Plus, X } from 'lucide-react'
import { useStore } from '@/providers/storeContext'
import { Badge } from '@/components/ui/Badge'
import { badgeTone } from '@/components/ui/badgeTone'
import { Img } from '@/components/ui/Img'
import { Price } from '@/components/ui/Price'
import { RatingLine } from '@/components/ui/Rating'
import { SizePills } from '@/components/ui/SizePills'
import { Swatch } from '@/components/ui/Swatch'
import { useAddToCart } from '@/features/cart/useAddToCart'
import { WishlistButton } from '@/features/wishlist/WishlistButton'
import { cn } from '@/lib/cn'
import {
  defaultColor,
  discountPercent,
  imagesForColor,
  isColorAvailable,
  isLowStock,
  isMadeToOrder,
  isSoldOut,
  sizesAvailableFor,
} from '@/lib/product'
import type { Product } from '@/lib/types'

interface Props {
  product: Product
  /** true for images above the fold (eager + high priority) */
  priority?: boolean
  sizes?: string
  /** heading level of the title: 2 on pages where the cards follow the h1 directly, otherwise 3 */
  headingLevel?: 2 | 3
}

const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase())
const MAX_SWATCHES = 4

/** Quick-add: pick a size and the item goes straight to the cart. */
function QuickAdd({ product, color, onClose }: { product: Product; color: string; onClose: () => void }) {
  const addToCart = useAddToCart()
  const ref = useRef<HTMLDivElement>(null)
  const available = sizesAvailableFor(product, color)

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  return (
    <div
      ref={ref}
      role="group"
      aria-label={`Quick add ${product.title}`}
      className="absolute inset-x-2 bottom-2 z-20 animate-fade-in bg-ivory p-3 shadow-lg"
    >
      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs font-medium uppercase tracking-brand">Select size</p>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close quick add"
          className="-mr-1 flex h-6 w-6 items-center justify-center hover:bg-surface"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <SizePills
        size="sm"
        sizes={product.sizes}
        selected=""
        available={available}
        onSelect={(size) => {
          addToCart(product, color, size)
          onClose()
        }}
      />
    </div>
  )
}

export function ProductCard({
  product,
  priority = false,
  sizes = '(min-width:1280px) 24vw, (min-width:640px) 33vw, 50vw',
  headingLevel = 3,
}: Props) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3'
  const { ratingFor } = useStore()
  const rating = ratingFor(product.handle)
  const [color, setColor] = useState(() => defaultColor(product))
  const [quickOpen, setQuickOpen] = useState(false)

  const soldOut = isSoldOut(product)
  const madeToOrder = isMadeToOrder(product)
  const lowStock = isLowStock(product)
  const pct = discountPercent(product)
  const [front, back] = imagesForColor(product, color)
  const url = `/products/${product.handle}`
  // the -% badge already says "sale"
  const labels = product.badges.filter((b) => b.toLowerCase() !== 'sale').slice(0, 2)
  const swatches = product.colors.slice(0, MAX_SWATCHES)
  const extraColors = product.colors.length - swatches.length
  const quickAddable = !soldOut

  return (
    <article className="group relative">
      <div className="relative aspect-product overflow-hidden bg-surface">
        <div className={cn('absolute inset-0', soldOut && 'opacity-60')}>
          {front && (
            <Img
              src={front}
              alt={`${product.title} in ${color}`}
              width={1200}
              height={1600}
              sizes={sizes}
              priority={priority}
              className={cn(
                'absolute inset-0 h-full w-full object-cover object-product transition-opacity duration-300 motion-reduce:transition-none',
                back && 'md:group-hover:opacity-0',
              )}
            />
          )}
          {back && (
            <Img
              src={back}
              alt=""
              width={1200}
              height={1600}
              sizes={sizes}
              className="absolute inset-0 hidden h-full w-full object-cover object-product opacity-0 transition-opacity duration-300 motion-reduce:transition-none md:block md:group-hover:opacity-100"
            />
          )}
        </div>

        <div className="pointer-events-none absolute left-2 top-2 flex flex-col items-start gap-1">
          {soldOut && <Badge tone="dark">Sold out</Badge>}
          {pct > 0 && !soldOut && <Badge tone="sale">-{pct}%</Badge>}
          {!soldOut &&
            labels.map((b) => (
              <Badge key={b} tone={badgeTone(b)}>
                {b}
              </Badge>
            ))}
          {lowStock && <Badge tone="gold">Low stock</Badge>}
        </div>

        <WishlistButton
          handle={product.handle}
          title={product.title}
          className="absolute right-2 top-2 z-10"
        />

        {!soldOut && (
          <p
            className={cn(
              'pointer-events-none absolute bottom-2 left-2 flex items-center gap-1.5 bg-ivory/90 px-2 py-1 text-[10px] font-medium uppercase tracking-brand transition-opacity md:group-hover:opacity-0',
              madeToOrder ? 'text-gold' : 'text-ok',
              quickOpen && 'opacity-0',
            )}
          >
            <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
            <span className="sm:hidden">{madeToOrder ? 'Custom' : 'Ready'}</span>
            <span className="hidden sm:inline">{madeToOrder ? 'Made to order' : 'Ready to ship'}</span>
          </p>
        )}

        {quickAddable && !quickOpen && (
          <>
            <button
              type="button"
              onClick={() => setQuickOpen(true)}
              className="absolute inset-x-2 bottom-2 z-10 hidden h-10 items-center justify-center gap-2 bg-ivory text-xs font-medium uppercase tracking-brand opacity-0 transition-opacity hover:bg-ink hover:text-ivory focus-visible:opacity-100 group-hover:opacity-100 md:flex"
            >
              <Plus className="h-4 w-4" aria-hidden /> Quick add
            </button>
            <button
              type="button"
              onClick={() => setQuickOpen(true)}
              aria-label={`Quick add ${product.title}`}
              className="absolute bottom-2 right-2 z-10 flex h-9 w-9 items-center justify-center bg-ivory shadow md:hidden"
            >
              <Plus className="h-5 w-5" aria-hidden />
            </button>
          </>
        )}
        {quickOpen && <QuickAdd product={product} color={color} onClose={() => setQuickOpen(false)} />}
      </div>

      <div className="pt-3">
        <Heading className="font-sans text-[13px] font-medium uppercase leading-snug tracking-brand">
          {/* stretched link: the ::after layer makes the whole card clickable; buttons sit above it (z-10).
              prefetch={false}: otherwise every card that scrolls into view prefetches its product page.
              The product page is fetched on click instead. */}
          <Link
            href={url}
            prefetch={false}
            className="line-clamp-2 after:absolute after:inset-0 after:z-[1]"
          >
            {product.title}
          </Link>
        </Heading>
        <p className="mt-1 text-[13px] text-muted">
          {[
            product.fabric,
            titleCase(product.style),
            product.colors.length === 1 ? product.colors[0]?.name : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <RatingLine average={rating.average} count={rating.count} className="mt-1" />
        <Price price={product.price} compareAt={product.compareAtPrice} className="mt-1.5" />

        {product.colors.length > 1 && (
          <div role="radiogroup" aria-label="Colour" className="relative z-10 mt-2.5 flex items-center gap-1">
            {swatches.map((c) => (
              <span key={c.name} onMouseEnter={() => setColor(c.name)}>
                <Swatch
                  name={c.name}
                  hex={c.hex}
                  size="sm"
                  selected={c.name === color}
                  unavailable={!isColorAvailable(product, c.name)}
                  onClick={() => setColor(c.name)}
                />
              </span>
            ))}
            {extraColors > 0 && <span className="ml-1 text-xs text-muted">+{extraColors}</span>}
          </div>
        )}
      </div>
    </article>
  )
}
