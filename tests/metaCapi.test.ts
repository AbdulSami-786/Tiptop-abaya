import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildPurchase, sendToMeta } from '../server/metaCapi'
import { createEnv } from './helpers/appsScriptEnv'

const sha = (v: string) => createHash('sha256').update(v).digest('hex')
const contentId = (handle: string, sku: string) => (handle === 'classic-abaya-001' ? 'TT-ABY-001' : sku)
const req = (headers: Record<string, string> = {}) =>
  new Request('https://shop.test/api/store', { method: 'POST', headers })

/** The order goes through the real Code.gs with a fake Sheet. */
function place(over: Record<string, unknown> = {}) {
  const env = createEnv()
  const body = {
    action: 'order',
    customer: {
      name: 'TEST Khan',
      phone: '0300 1234567',
      email: ' Test@Example.com ',
      city: 'Karachi',
      address: 'House 12, Street 4, Main Road',
    },
    items: [{ variant_sku: 'TT-ABY-001-WHI-58', qty: 2, hijab: false }],
    payment_method: 'cod',
    request_id: 'a1b2c3d4e5f6a7b8c9d0',
    ...over,
  }
  const send = () => env.postRaw(JSON.stringify(body)) as Record<string, unknown>
  return { env, body, send }
}

describe('Conversions API: Purchase', () => {
  it('describes a saved order, with the contact details hashed', () => {
    const { body, send } = place()
    const res = send()
    const event = buildPurchase(
      req({
        cookie: 'a=1; _fbp=fb.1.1.222; _fbc=fb.1.1.CLICK',
        'x-forwarded-for': '39.1.2.3, 10.0.0.1',
        'user-agent': 'Phone',
        referer: 'https://shop.test/checkout',
      }),
      body,
      res,
      contentId,
      1_800_000_000_000,
    )!
    expect(event).toMatchObject({
      event_name: 'Purchase',
      event_id: `purchase_${String(res.order_id)}`,
      event_time: 1_800_000_000,
      action_source: 'website',
      event_source_url: 'https://shop.test/checkout',
      user_data: {
        em: [sha('test@example.com')],
        ph: [sha('923001234567')],
        client_ip_address: '39.1.2.3',
        client_user_agent: 'Phone',
        fbp: 'fb.1.1.222',
        fbc: 'fb.1.1.CLICK',
      },
      custom_data: {
        content_type: 'product',
        content_ids: ['TT-ABY-001'],
        value: res.total,
        currency: 'PKR',
        num_items: 2,
      },
    })
    const sent = JSON.stringify(event).toLowerCase()
    for (const secret of ['test@example.com', '3001234567', 'khan', 'street 4'])
      expect(sent).not.toContain(secret)
  })

  it('rebuilds the click id from the saved ad click when there is no cookie', () => {
    const { body, send } = place({ attribution: { fbclid: 'ABC', clicked_at: 1700 } })
    expect(buildPurchase(req(), body, send(), contentId)).toMatchObject({
      user_data: { fbc: 'fb.1.1700.ABC' },
    })
  })

  it('is not sent for a failed order, a bot, or anything that is not an order', () => {
    const failed = place({ items: [{ variant_sku: 'NOPE', qty: 1 }] })
    expect(buildPurchase(req(), failed.body, failed.send(), contentId)).toBeNull()
    const bot = place({ website: 'http://spam' })
    const answer = bot.send()
    expect(answer.ok).toBe(true)
    expect(buildPurchase(req(), bot.body, answer, contentId)).toBeNull()
    expect(buildPurchase(req(), { action: 'login' }, { ok: true }, contentId)).toBeNull()
  })

  it('the same checkout sent twice is one order and one event', () => {
    const { env, body, send } = place()
    const first = send()
    const second = send()
    expect(second.order_id).toBe(first.order_id)
    expect(env.sheet('Orders').records()).toHaveLength(1)
    expect(buildPurchase(req(), body, first, contentId)).not.toBeNull()
    expect(buildPurchase(req(), body, second, contentId)).toBeNull()
  })
})

describe('Conversions API: sending', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('does nothing without the token', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubEnv('NEXT_PUBLIC_META_PIXEL_ID', '123')
    vi.stubEnv('META_CAPI_ACCESS_TOKEN', '')
    await sendToMeta({})
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('keeps the token out of the address and the log, and never throws', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ error: { code: 190, message: 'bad SECRET' } }, { status: 400 }))
      .mockRejectedValueOnce(new Error('offline SECRET'))
    vi.stubGlobal('fetch', fetchMock)
    vi.stubEnv('NEXT_PUBLIC_META_PIXEL_ID', '123')
    vi.stubEnv('META_CAPI_ACCESS_TOKEN', 'SECRET')
    vi.stubEnv('META_TEST_EVENT_CODE', 'TEST1')
    await sendToMeta({ event_name: 'Purchase' })
    await sendToMeta({ event_name: 'Purchase' })
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toMatch(/^https:\/\/graph\.facebook\.com\/v\d+\.0\/123\/events$/)
    expect(JSON.parse(String(init.body))).toMatchObject({ access_token: 'SECRET', test_event_code: 'TEST1' })
    expect(log).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(log.mock.calls)).not.toContain('SECRET')
  })
})
