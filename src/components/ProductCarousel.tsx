'use client'

import { useCallback, useEffect, useState } from 'react'
import useEmblaCarousel from 'embla-carousel-react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { ProductCard } from '@/features/product/ProductCard'
import type { Product } from '@/lib/types'

interface Props {
  products: Product[]
  /** accessible name for the carousel */
  label: string
}

/** Swipeable product row (Embla) with previous/next buttons on larger screens. */
export function ProductCarousel({ products, label }: Props) {
  const [emblaRef, embla] = useEmblaCarousel({ align: 'start', containScroll: 'trimSnaps', dragFree: true })
  const [canPrev, setCanPrev] = useState(false)
  const [canNext, setCanNext] = useState(false)

  const update = useCallback(() => {
    if (!embla) return
    setCanPrev(embla.canScrollPrev())
    setCanNext(embla.canScrollNext())
  }, [embla])

  useEffect(() => {
    if (!embla) return
    embla.on('select', update).on('reInit', update).on('scroll', update)
    queueMicrotask(update)
    return () => {
      embla.off('select', update).off('reInit', update).off('scroll', update)
    }
  }, [embla, update])

  const arrow =
    'absolute top-[38%] z-10 hidden h-11 w-11 items-center justify-center bg-ivory shadow-md transition-opacity hover:bg-ink hover:text-ivory disabled:pointer-events-none disabled:opacity-0 md:flex'

  return (
    <div className="relative" role="region" aria-roledescription="carousel" aria-label={label}>
      <div ref={emblaRef} className="overflow-hidden">
        <div className="-ml-3 flex md:-ml-5">
          {products.map((p, i) => (
            <div
              key={p.handle}
              role="group"
              aria-roledescription="slide"
              aria-label={`${i + 1} of ${products.length}`}
              className="min-w-0 shrink-0 grow-0 basis-[58%] pl-3 sm:basis-[40%] md:basis-1/3 md:pl-5 lg:basis-1/4"
            >
              <ProductCard product={p} sizes="(min-width:1024px) 25vw, (min-width:768px) 33vw, 58vw" />
            </div>
          ))}
        </div>
      </div>
      <button
        type="button"
        className={`${arrow} left-1 2xl:left-0 2xl:-translate-x-1/2`}
        aria-label="Previous products"
        disabled={!canPrev}
        onClick={() => embla?.scrollPrev()}
      >
        <ChevronLeft className="h-5 w-5" aria-hidden />
      </button>
      <button
        type="button"
        className={`${arrow} right-1 2xl:right-0 2xl:translate-x-1/2`}
        aria-label="Next products"
        disabled={!canNext}
        onClick={() => embla?.scrollNext()}
      >
        <ChevronRight className="h-5 w-5" aria-hidden />
      </button>
    </div>
  )
}
