'use client'

import { Heart } from 'lucide-react'
import { useStore } from '@/providers/storeContext'
import { ButtonLink } from '@/components/ui/Button'
import { ProductCard } from '@/features/product/ProductCard'
import { useWishlist } from '@/store/wishlist'

export default function WishlistPage() {
  const handles = useWishlist((s) => s.handles)
  const { productByHandle } = useStore()
  // saved items that are no longer in the catalogue are simply not shown
  const products = handles.flatMap((h) => {
    const p = productByHandle.get(h)
    return p ? [p] : []
  })

  return (
    <section className="container py-8 md:py-14">
      <h1 className="h1">Your wishlist</h1>
      {products.length === 0 ? (
        <div className="py-16 text-center">
          <Heart className="mx-auto h-12 w-12 text-muted" strokeWidth={1.25} aria-hidden />
          <p className="mt-4 font-serif text-2xl">Nothing saved yet</p>
          <p className="mx-auto mt-2 max-w-md text-muted">
            Tap the heart on any abaya to keep it here for later.
          </p>
          <ButtonLink href="/collections/all" className="mt-8">
            Browse abayas
          </ButtonLink>
        </div>
      ) : (
        <>
          <p className="mt-1 text-muted">
            {products.length} saved {products.length === 1 ? 'style' : 'styles'}
          </p>
          <ul className="mt-8 grid grid-cols-2 gap-x-3 gap-y-8 md:grid-cols-3 md:gap-x-6 lg:grid-cols-4">
            {products.map((p) => (
              <li key={p.handle}>
                <ProductCard product={p} headingLevel={2} />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
