import { describe, expect, it } from 'vitest'
import { readSettings } from '../src/lib/settings'
import { storeLd } from '../src/lib/seo/structuredData'

describe('shop links and address', () => {
  const s = readSettings({
    facebook_url: ' https://www.facebook.com/tiptopabaya ',
    instagram_url: 'https://www.instagram.com/tiptopabayahouse.pk',
    youtube_url: 'https://www.youtube.com/@tiptopabayahouse',
    store_address: 'House # 1001, Block-8, Azizabad, F.B Area Near Moor Park, Karachi',
  })

  it('reads the four social links and the address', () => {
    expect(s.social.facebook).toBe('https://www.facebook.com/tiptopabaya')
    expect(s.social.instagram).toContain('tiptopabayahouse.pk')
    expect(s.social.youtube).toContain('@tiptopabayahouse')
    expect(s.social.tiktok).toBe('') // blank stays blank, so its icon is hidden
    expect(s.address).toContain('Azizabad')
  })

  it('puts them in the search-engine data', () => {
    const ld = storeLd({
      name: s.name,
      description: '',
      address: s.address,
      phone: '',
      email: '',
      sameAs: Object.values(s.social).filter(Boolean),
    }) as {
      sameAs: string[]
      address: { streetAddress: string; addressCountry: string }
    }
    expect(ld.sameAs).toHaveLength(3)
    expect(ld.address).toMatchObject({ addressCountry: 'PK' })
    expect(ld.address.streetAddress).toContain('Karachi')
  })
})
