'use client'

import { useMemo } from 'react'
import { MessageCircle } from 'lucide-react'
import { useStore } from '@/providers/storeContext'
import { Markdown } from '@/components/Markdown'
import { Accordion } from '@/components/ui/Accordion'
import { Breadcrumbs } from '@/components/ui/Breadcrumbs'
import { Button } from '@/components/ui/Button'
import NotFoundPage from '@/features/pages/NotFoundPage'
import { fillPlaceholders, getPage, parseFaq } from '@/lib/content'
import { useUi } from '@/store/ui'

/** /pages/:slug: Markdown files from /content. The FAQ page gets an accordion and FAQPage structured data. */
export default function ContentPage({ slug }: { slug: string }) {
  const { settings } = useStore()
  const openChat = useUi((s) => s.openChat)
  const page = getPage(slug)
  const markdown = useMemo(() => (page ? fillPlaceholders(page.markdown, settings) : ''), [page, settings])
  const faq = useMemo(() => (slug === 'faq' ? parseFaq(markdown) : []), [slug, markdown])

  if (!page) return <NotFoundPage />
  const path = `/pages/${page.slug}`
  const crumbs = [
    { name: 'Home', path: '/' },
    { name: page.title, path },
  ]

  return (
    <article className="container max-w-3xl py-8 md:py-14">
      <Breadcrumbs items={crumbs} />
      {faq.length > 0 ? (
        <>
          <h1 className="h1 mt-6">Frequently asked questions</h1>
          <div className="mt-8">
            <Accordion
              headingLevel={2}
              items={faq.map((f, i) => ({ id: `faq-${i}`, title: f.question, content: <p>{f.answer}</p> }))}
            />
          </div>
          <div className="mt-10 bg-surface p-6 text-center">
            <p className="font-serif text-2xl">Still have a question?</p>
            <Button variant="outline" className="mt-4" onClick={openChat}>
              <MessageCircle className="h-4 w-4" aria-hidden /> Chat with us
            </Button>
          </div>
        </>
      ) : (
        <Markdown className="mt-6">{markdown}</Markdown>
      )}
    </article>
  )
}
