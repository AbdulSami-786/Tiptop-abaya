import { formatPrice } from './format'
import type { StoreSettings } from './settings'

import contentJson from '@/data/content.generated.json'

/** Static pages are plain Markdown files in /content, collected into one JSON file by `npm run content`. */
const rawFiles = Object.fromEntries(
  Object.entries(contentJson as Record<string, string>).map(([name, text]) => [`/content/${name}.md`, text]),
)

/** Hidden notes for the shop owner are written as <!-- comments -->; they are removed before a page is shown. */
const files: Record<string, string> = Object.fromEntries(
  Object.entries(rawFiles).map(([k, v]) => [k, v.replace(/<!--[\s\S]*?-->/g, '').trimStart()]),
)

export interface ContentPage {
  slug: string
  file: string
  title: string
  /** <title> for Google (the store name is added after it); defaults to `title` */
  seoTitle?: string
  /** <meta description>, written by hand so it never stops mid-sentence; defaults to the start of the page text */
  description?: string
}

/** URL slug → file name (without .md). */
export const CONTENT_PAGES: ContentPage[] = [
  {
    slug: 'about',
    file: 'about',
    title: 'About us',
    seoTitle: 'About Us – Abaya Brand from Karachi',
    description:
      'TipTop Abaya House is a Karachi abaya brand making premium everyday, office, occasion and Umrah abayas, delivered across Pakistan with cash on delivery.',
  },
  {
    slug: 'shipping',
    file: 'shipping',
    title: 'Shipping & delivery',
    seoTitle: 'Shipping & Delivery Across Pakistan',
    description:
      'Delivery to all cities in Pakistan with cash on delivery. Rs 200 per order, free over Rs 5,000. Ready-to-ship abayas dispatch in 2–3 working days.',
  },
  {
    slug: 'returns',
    file: 'returns-exchange',
    title: 'Exchange & returns',
    seoTitle: 'Exchange & Returns – 7-Day Exchange',
    description:
      'Exchange your abaya for another size or colour within 7 days of delivery. Damaged or wrong item? Message us within 48 hours for a free replacement.',
  },
  {
    slug: 'faq',
    file: 'faq',
    title: 'FAQ',
    seoTitle: 'FAQ – Delivery, Sizing & Exchange',
    description:
      'Answers on cash on delivery, delivery time, abaya sizing by length, Nida fabric, exchanges, hijab and how to wash your abaya.',
  },
  {
    slug: 'size-guide',
    file: 'size-guide',
    title: 'Size guide',
    seoTitle: 'Abaya Size Guide – Length in Inches',
    description:
      'Choose your abaya size by length in inches (52–60) using your height. Includes chest measurements, kids sizes and how to measure.',
  },
  { slug: 'privacy', file: 'privacy', title: 'Privacy policy' },
  { slug: 'terms', file: 'terms', title: 'Terms of service' },
]

export function getPage(slug: string): (ContentPage & { markdown: string }) | null {
  const page = CONTENT_PAGES.find((p) => p.slug === slug)
  const markdown = page ? files[`/content/${page.file}.md`] : undefined
  return page && markdown ? { ...page, markdown } : null
}

export function getMarkdown(file: string): string {
  return files[`/content/${file}.md`] ?? ''
}

/** Page description for <meta>: the first non-heading paragraph, stripped of Markdown. */
export function excerpt(markdown: string, max = 155): string {
  const plain = markdown
    .replace(/<!--[\s\S]*?-->/g, '')
    .split('\n')
    .filter((l) => l.trim() && !l.startsWith('#') && !l.startsWith('|') && !l.startsWith('>'))
    .map((l) => l.trim().replace(/^[-*]\s+/, ''))
    .join(' ')
    .replace(/[*_`[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return plain.length > max ? `${plain.slice(0, max - 1).trimEnd()}…` : plain
}

export interface FaqItem {
  question: string
  answer: string
}

/** Reads "**Question?**\nAnswer" pairs out of faq.md. */
export function parseFaq(markdown: string): FaqItem[] {
  const items: FaqItem[] = []
  const lines = markdown.split('\n')
  let current: FaqItem | null = null
  for (const raw of lines) {
    const line = raw.trim()
    const q = /^\*\*(.+?)\*\*$/.exec(line)
    if (q) {
      if (current) items.push(current)
      current = { question: q[1], answer: '' }
    } else if (current && line) {
      current.answer += (current.answer ? ' ' : '') + line
    }
  }
  if (current) items.push(current)
  return items.filter((i) => i.answer)
}

/** size-guide.md holds English first, then a "## اردو" section. */
export function splitSizeGuide(markdown: string): { en: string; ur: string } {
  const idx = markdown.search(/^##\s+اردو/m)
  if (idx === -1) return { en: markdown, ur: '' }
  return {
    en: markdown
      .slice(0, idx)
      .replace(/^> .*$/gm, '')
      .trim(),
    ur: markdown
      .slice(idx)
      .replace(/^##\s+اردو\s*/m, '')
      .trim(),
  }
}

/**
 * The kit's copy has placeholders such as "[+92 3XX XXXXXXX]" and "Rs [200]". Where the Settings tab
 * has the real value it is filled in automatically; anything else stays in brackets for you to edit in /content.
 */
export function fillPlaceholders(markdown: string, s: StoreSettings): string {
  const phone = s.phoneDisplay
  let out = markdown
  if (phone) out = out.replace(/\[\+92 3XX XXXXXXX\]/g, phone)
  out = out.replace(/Rs \[200\]/g, formatPrice(s.pricing.deliveryFee))
  if (s.pricing.freeDeliveryThreshold > 0)
    out = out.replace(/over Rs 5,000/g, `over ${formatPrice(s.pricing.freeDeliveryThreshold)}`)
  return out
}
