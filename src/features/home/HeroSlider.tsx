'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import useEmblaCarousel from 'embla-carousel-react'
import { Pause, Play } from 'lucide-react'
import { ButtonLink } from '@/components/ui/Button'
import { cn } from '@/lib/cn'
import { imageSize, webpSrcSet } from '@/lib/images'
import type { Banner } from '@/lib/types'

const INTERVAL_MS = 6000
const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

function HeroPicture({ banner, priority }: { banner: Banner; priority: boolean }) {
  const mobile = banner.mobileImage || banner.desktopImage
  const dSet = webpSrcSet(banner.desktopImage)
  const mSet = webpSrcSet(mobile)
  const size = imageSize(banner.desktopImage)
  const hint = priority ? ({ fetchPriority: 'high' } as const) : {}
  return (
    <picture>
      {mSet && <source media="(max-width: 767px)" type="image/webp" srcSet={mSet} sizes="100vw" />}
      {banner.mobileImage && <source media="(max-width: 767px)" srcSet={banner.mobileImage} />}
      {dSet && <source media="(min-width: 768px)" type="image/webp" srcSet={dSet} sizes="100vw" />}
      <img
        src={banner.desktopImage}
        alt={banner.heading || ''}
        width={size?.width ?? 1600}
        height={size?.height ?? 800}
        loading={priority ? 'eager' : 'lazy'}
        decoding={priority ? 'sync' : 'async'}
        {...hint}
        className="h-full w-full object-cover object-top"
      />
    </picture>
  )
}

/**
 * Full-width hero. Autoplay every 6 s (stops while hovered/focused, and never starts for people who prefer reduced
 * motion), a pause button, dots and swipe. The kit's banners have their text built into the picture, so text is only
 * drawn on top when the banner's `overlay` cell is ticked.
 */
export function HeroSlider({ banners }: { banners: Banner[] }) {
  const [emblaRef, embla] = useEmblaCarousel({ loop: true })
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(() => !prefersReducedMotion())
  const [held, setHeld] = useState(false)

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

  const many = banners.length > 1
  useEffect(() => {
    if (!embla || !many || !playing || held) return
    const t = window.setInterval(() => embla.scrollNext(), INTERVAL_MS)
    return () => window.clearInterval(t)
  }, [embla, many, playing, held])

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Featured collections"
      className="relative bg-surface"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocusCapture={() => setHeld(true)}
      onBlurCapture={() => setHeld(false)}
    >
      <div ref={emblaRef} className="overflow-hidden">
        <div className="flex" aria-live={playing && !held ? 'off' : 'polite'}>
          {banners.map((b, i) => {
            const active = i === index
            return (
              <div
                key={b.id}
                role="group"
                aria-roledescription="slide"
                aria-label={`${i + 1} of ${banners.length}`}
                aria-hidden={!active}
                className="relative min-w-0 shrink-0 grow-0 basis-full"
              >
                <Link
                  href={b.buttonLink || '/collections/all'}
                  tabIndex={active ? 0 : -1}
                  aria-label={[b.heading, b.buttonText].filter(Boolean).join('. ')}
                  className="relative block aspect-[4/5] max-h-[100svh] w-full md:aspect-[2/1] md:max-h-[85vh]"
                >
                  <HeroPicture banner={b} priority={i === 0} />
                  {b.overlay && (
                    <span
                      aria-hidden
                      className="absolute inset-0 bg-gradient-to-r from-ink/55 via-ink/20 to-transparent"
                    />
                  )}
                </Link>
                {b.overlay && (
                  <div className="pointer-events-none absolute inset-0 flex items-end md:items-center">
                    <div className="container pb-16 md:pb-0">
                      <div className="max-w-md text-ivory">
                        {b.eyebrow && <p className="eyebrow mb-3 !text-gold">{b.eyebrow}</p>}
                        <p className="font-serif text-5xl leading-[1.05] md:text-6xl">{b.heading}</p>
                        {b.subheading && <p className="mt-4 text-base text-ivory/90">{b.subheading}</p>}
                        {b.buttonText && (
                          <ButtonLink
                            href={b.buttonLink || '/collections/all'}
                            tabIndex={active ? 0 : -1}
                            className="pointer-events-auto mt-6 !border-ivory !bg-ivory !text-ink hover:!bg-transparent hover:!text-ivory"
                          >
                            {b.buttonText}
                          </ButtonLink>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {many && (
        <div className="absolute inset-x-0 bottom-3 flex items-center justify-center gap-1 md:bottom-5">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? 'Pause slideshow' : 'Play slideshow'}
            className="flex h-8 w-8 items-center justify-center bg-ivory/90 hover:bg-ivory"
          >
            {playing ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
          </button>
          <div className="flex bg-ivory/90 px-1" role="group" aria-label="Choose slide">
            {banners.map((b, i) => (
              <button
                key={b.id}
                type="button"
                aria-label={`Slide ${i + 1}`}
                aria-current={i === index}
                onClick={() => embla?.scrollTo(i)}
                className="flex h-8 w-6 items-center justify-center"
              >
                <span
                  className={cn(
                    'h-2 w-2 rounded-full transition-colors',
                    i === index ? 'bg-ink' : 'bg-ink/30',
                  )}
                />
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
