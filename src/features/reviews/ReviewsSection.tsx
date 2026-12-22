'use client'

import { useState } from 'react'
import { useStore } from '@/providers/storeContext'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Stars } from '@/components/ui/Rating'
import { formatDate } from '@/lib/format'
import type { Product } from '@/lib/types'
import { ReviewForm } from './ReviewForm'

/** Average rating, 5-to-1 breakdown, review list (with photos) and the "Write a review" form. */
export function ReviewsSection({ product }: { product: Product }) {
  const { reviewsFor, ratingFor } = useStore()
  const [writing, setWriting] = useState(false)
  const reviews = [...reviewsFor(product.handle)].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const { average, count } = ratingFor(product.handle)
  const breakdown = [5, 4, 3, 2, 1].map((n) => ({ n, count: reviews.filter((r) => r.rating === n).length }))

  return (
    <section
      id="reviews"
      aria-labelledby="reviews-title"
      className="scroll-mt-32 border-t border-line py-10 md:py-14"
    >
      <div className="container">
        <h2 id="reviews-title" className="h2">
          Customer reviews
        </h2>

        <div className="mt-8 grid gap-10 lg:grid-cols-12">
          <div className="lg:col-span-4">
            {count > 0 ? (
              <>
                <div className="flex items-end gap-4">
                  <p className="font-serif text-6xl leading-none">{average.toFixed(1)}</p>
                  <div className="pb-1">
                    <Stars value={average} size={18} />
                    <p className="mt-1 text-sm text-muted">
                      Based on {count} {count === 1 ? 'review' : 'reviews'}
                    </p>
                  </div>
                </div>
                <ul className="mt-6 space-y-2" aria-label="Rating breakdown">
                  {breakdown.map((b) => (
                    <li key={b.n} className="flex items-center gap-3 text-sm">
                      <span className="w-10 shrink-0">{b.n} star</span>
                      <span className="h-1.5 flex-1 bg-line" aria-hidden>
                        <span
                          className="block h-full bg-gold"
                          style={{ width: `${count ? (b.count / count) * 100 : 0}%` }}
                        />
                      </span>
                      <span className="w-6 text-right text-muted">{b.count}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-muted">
                No reviews yet. Be the first to share what you think of the {product.title}.
              </p>
            )}
            {!writing && (
              <Button variant="outline" className="mt-6" onClick={() => setWriting(true)}>
                Write a review
              </Button>
            )}
          </div>

          <div className="lg:col-span-8">
            {writing && (
              <div className="mb-8">
                <ReviewForm
                  productHandle={product.handle}
                  productTitle={product.title}
                  onDone={() => setWriting(false)}
                />
              </div>
            )}
            {reviews.length > 0 && (
              <ul className="divide-y divide-line">
                {reviews.map((r) => (
                  <li key={r.id} className="py-6 first:pt-0">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <Stars value={r.rating} size={15} />
                      {r.verified && <Badge tone="ok">Verified buyer</Badge>}
                    </div>
                    <p className="mt-2 text-sm">
                      <strong className="font-medium">{r.name}</strong>
                      {r.city && <span className="text-muted"> · {r.city}</span>}
                      {r.createdAt && <span className="text-muted"> · {formatDate(r.createdAt)}</span>}
                    </p>
                    <p className="mt-2 leading-relaxed">{r.text}</p>
                    {r.photoUrl && (
                      <img
                        src={r.photoUrl}
                        alt={`Photo from ${r.name}`}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="mt-3 h-32 w-24 object-cover"
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
