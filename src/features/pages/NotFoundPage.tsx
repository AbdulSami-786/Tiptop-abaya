'use client'

import { ButtonLink } from '@/components/ui/Button'

export default function NotFoundPage() {
  return (
    <section className="container py-24 text-center md:py-32">
      <p className="eyebrow">Error 404</p>
      <h1 className="h1 mt-3">We could not find that page</h1>
      <p className="mx-auto mt-4 max-w-md text-muted">
        The link may be old, or the page may have moved. Let us take you back to something beautiful.
      </p>
      <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
        <ButtonLink href="/">Back to home</ButtonLink>
        <ButtonLink href="/collections/all" variant="outline">
          Shop all abayas
        </ButtonLink>
      </div>
    </section>
  )
}
