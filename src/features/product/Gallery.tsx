'use client'

import { useCallback, useEffect, useState } from 'react'
import useEmblaCarousel from 'embla-carousel-react'
import { Img } from '@/components/ui/Img'
import { cn } from '@/lib/cn'
import { Lightbox } from './Lightbox'

interface Props {
  images: string[]
  title: string
}

/**
 * Desktop: vertical thumbnails + large image. Mobile: swipeable slider with dots.
 * Either way, tapping an image opens the full-screen viewer. Re-mount (via key) when the colour changes.
 */
export function Gallery({ images, title }: Props) {
  const [index, setIndex] = useState(0)
  const [open, setOpen] = useState(false)
  const [emblaRef, embla] = useEmblaCarousel({ loop: false })

  const onSelect = useCallback(() => {
    if (embla) setIndex(embla.selectedScrollSnap())
  }, [embla])

  useEffect(() => {
    if (!embla) return
    embla.on('select', onSelect)
    return () => {
      embla.off('select', onSelect)
    }
  }, [embla, onSelect])

  const showIndex = (i: number) => {
    setIndex(i)
    embla?.scrollTo(i, true)
  }

  return (
    <div className="md:flex md:gap-4">
      {/* desktop thumbnails */}
      {images.length > 1 && (
        <ul className="hidden w-20 shrink-0 flex-col gap-3 md:flex" aria-label="Product photos">
          {images.map((src, i) => (
            <li key={src}>
              <button
                type="button"
                aria-label={`Show photo ${i + 1}`}
                aria-current={i === index}
                onClick={() => showIndex(i)}
                className={cn(
                  'block w-full border bg-surface transition-opacity',
                  i === index ? 'border-ink' : 'border-transparent opacity-70 hover:opacity-100',
                )}
              >
                <Img
                  src={src}
                  alt=""
                  width={160}
                  height={213}
                  sizes="80px"
                  className="aspect-product w-full object-cover object-product"
                />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="min-w-0 flex-1">
        {/* desktop main image */}
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open photo viewer"
          className="hidden w-full cursor-zoom-in bg-surface md:block"
        >
          <Img
            src={images[index] ?? images[0]}
            alt={`${title}, photo ${index + 1}`}
            width={1200}
            height={1600}
            sizes="(min-width:1024px) 45vw, 70vw"
            priority
            className="aspect-product w-full object-cover object-product"
          />
        </button>

        {/* mobile slider */}
        <div className="md:hidden">
          <div
            ref={emblaRef}
            className="overflow-hidden bg-surface"
            role="region"
            aria-roledescription="carousel"
            aria-label={`${title} photos`}
          >
            <div className="flex">
              {images.map((src, i) => (
                <div
                  key={src}
                  role="group"
                  aria-roledescription="slide"
                  aria-label={`${i + 1} of ${images.length}`}
                  className="min-w-0 shrink-0 grow-0 basis-full"
                >
                  <button
                    type="button"
                    onClick={() => setOpen(true)}
                    aria-label="Open photo viewer"
                    className="block w-full"
                  >
                    <Img
                      src={src}
                      alt={`${title}, photo ${i + 1}`}
                      width={1200}
                      height={1600}
                      sizes="100vw"
                      priority={i === 0}
                      className="aspect-product w-full object-cover object-product"
                    />
                  </button>
                </div>
              ))}
            </div>
          </div>
          {images.length > 1 && (
            <div className="mt-3 flex justify-center gap-2" role="group" aria-label="Choose photo">
              {images.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  aria-label={`Photo ${i + 1}`}
                  aria-current={i === index}
                  onClick={() => showIndex(i)}
                  className="flex h-6 w-6 items-center justify-center"
                >
                  <span
                    className={cn(
                      'h-2 w-2 rounded-full transition-colors',
                      i === index ? 'bg-ink' : 'bg-ink/25',
                    )}
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {open && (
        <Lightbox
          images={images}
          index={index}
          title={title}
          onIndex={showIndex}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  )
}
