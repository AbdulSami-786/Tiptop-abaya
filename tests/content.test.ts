import { describe, expect, it } from 'vitest'
import {
  CONTENT_PAGES,
  excerpt,
  fillPlaceholders,
  getMarkdown,
  getPage,
  parseFaq,
  splitSizeGuide,
} from '../src/lib/content'
import { readSettings } from '../src/lib/settings'

const settings = readSettings({
  whatsapp_number: '923001234567',
  phone_display: '+92 300 1234567',
  delivery_fee: '250',
  free_delivery_threshold: '6000',
})

describe('content pages', () => {
  it('has a Markdown file for every page in the list', () => {
    for (const p of CONTENT_PAGES) expect(getPage(p.slug)?.markdown.length, p.slug).toBeGreaterThan(50)
    expect(getPage('nope')).toBeNull()
  })

  it('reads the FAQ into question and answer pairs', () => {
    const faq = parseFaq(getMarkdown('faq'))
    expect(faq.length).toBeGreaterThanOrEqual(6)
    expect(faq[0].question).toMatch(/\?$/)
    expect(faq.every((i) => i.answer.length > 0)).toBe(true)
    expect(parseFaq('**Q?**\nA line one\nline two')).toEqual([
      { question: 'Q?', answer: 'A line one line two' },
    ])
  })

  it('splits the size guide into English and Urdu', () => {
    const { en, ur } = splitSizeGuide(getMarkdown('size-guide'))
    expect(en).toContain('|')
    expect(ur.length).toBeGreaterThan(20)
    expect(en).not.toContain('اردو')
    expect(splitSizeGuide('# Only English')).toEqual({ en: '# Only English', ur: '' })
  })

  it('fills the kit placeholders from Settings and leaves the rest alone', () => {
    const out = fillPlaceholders(
      'Call [+92 3XX XXXXXXX]. Delivery Rs [200], free over Rs 5,000. [Your address]',
      settings,
    )
    expect(out).toContain('+92 300 1234567')
    expect(out).toContain('Rs 250')
    expect(out).toContain('over Rs 6,000')
    expect(out).toContain('[Your address]')
  })

  it('builds a meta description without Markdown symbols', () => {
    const d = excerpt('# Title\n\nSome **bold** text with a [link](x).\n\n| a | b |')
    expect(d).not.toMatch(/[#*|]/)
    expect(d.startsWith('Some bold text')).toBe(true)
    expect(excerpt('- first point\n- second point')).toBe('first point second point')
    expect(excerpt('x'.repeat(400)).length).toBeLessThanOrEqual(155)
  })

  it('never shows hidden owner notes (HTML comments) or Shopify leftovers on a page', () => {
    for (const p of CONTENT_PAGES) expect(getMarkdown(p.file), p.slug).not.toMatch(/<!--|OWNER NOTE|Shopify/)
  })

  it('ignores hidden owner notes (HTML comments) in descriptions', () => {
    expect(excerpt('<!--\nOWNER NOTE: edit me\n-->\n\n# Privacy\n\nWe respect your privacy.')).toBe(
      'We respect your privacy.',
    )
    for (const p of CONTENT_PAGES) expect(excerpt(getMarkdown(p.file)), p.slug).not.toMatch(/OWNER NOTE|<!--/)
  })
})
