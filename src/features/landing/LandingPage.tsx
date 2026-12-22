'use client'

import Link from 'next/link'
import { useMemo } from 'react'
import { useStore } from '@/providers/storeContext'
import { Accordion } from '@/components/ui/Accordion'
import { Breadcrumbs } from '@/components/ui/Breadcrumbs'
import { ButtonLink } from '@/components/ui/Button'
import NotFoundPage from '@/features/pages/NotFoundPage'
import { ProductGrid } from '@/features/collection/ProductGrid'
import { pluralize } from '@/lib/format'
import { getLanding, landingContext } from '@/lib/seo/landings'
import { LANDINGS } from '@/lib/seo/landings'

/** A keyword page such as /abaya-in-karachi: a heading, honest intro text, the matching products and FAQs. */
export default function LandingPage({ slug }: { slug: string }) {
  const { catalog, settings } = useStore()
  const landing = getLanding(slug)
  const ctx = useMemo(
    () => (landing ? landingContext(landing, catalog, settings) : null),
    [landing, catalog, settings],
  )
  if (!landing || !ctx) return <NotFoundPage />

  const products = ctx.matches
  const faqs = landing.faqs(ctx)
  const related = landing.related
    .map((s) => LANDINGS.find((l) => l.slug === s))
    .filter((l): l is NonNullable<typeof l> => !!l)
  const crumbs = [
    { name: 'Home', path: '/' },
    { name: landing.h1, path: `/${landing.slug}` },
  ]

  return (
    <>
      <div className="container pt-6 md:pt-8">
        <Breadcrumbs items={crumbs} />
        <header className="mt-4 md:mt-6">
          <h1 className="h1">{landing.h1}</h1>
          <p className="mt-3 max-w-2xl text-muted">{landing.lead}</p>
          <p className="mt-3 text-sm text-muted">{pluralize(products.length, 'product')}</p>
        </header>
      </div>

      <section className="container py-6 md:py-8" aria-label={`${landing.h1} products`}>
        {products.length > 0 ? (
          <ProductGrid products={products} resetKey={landing.slug} />
        ) : (
          <div className="py-10 text-center">
            <p className="text-muted">New designs are coming soon.</p>
            <ButtonLink href="/collections/all" className="mt-4">
              Shop all abayas
            </ButtonLink>
          </div>
        )}
      </section>

      <section className="container max-w-3xl pb-10 md:pb-14" aria-labelledby="landing-about">
        <h2 id="landing-about" className="h2">
          About {landing.h1.toLowerCase()} at {settings.name}
        </h2>
        {landing.intro(ctx).map((t, i) => (
          <p key={i} className="mt-4 leading-relaxed text-muted">
            {t}
          </p>
        ))}
      </section>

      <section className="container max-w-3xl pb-10 md:pb-14" aria-labelledby="landing-faq">
        <h2 id="landing-faq" className="h2 mb-6">
          Questions about {landing.h1.toLowerCase()}
        </h2>
        <Accordion
          headingLevel={3}
          items={faqs.map((f, i) => ({ id: `lf-${i}`, title: f.question, content: <p>{f.answer}</p> }))}
        />
      </section>

      <nav className="container pb-14 md:pb-20" aria-label="Related searches">
        <h2 className="h3 mb-4">You may also like</h2>
        <ul className="flex flex-wrap gap-2">
          {related.map((l) => (
            <li key={l.slug}>
              <Link
                href={`/${l.slug}`}
                className="inline-block rounded-full border border-line px-4 py-2 text-sm hover:border-ink"
              >
                {l.h1}
              </Link>
            </li>
          ))}
          <li>
            <Link
              href="/collections/all"
              className="inline-block rounded-full border border-line px-4 py-2 text-sm hover:border-ink"
            >
              All abayas
            </Link>
          </li>
        </ul>
      </nav>
    </>
  )
}
