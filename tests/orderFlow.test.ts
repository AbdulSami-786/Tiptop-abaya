import { afterEach, describe, expect, it, vi } from 'vitest'
import { forwardToAppsScript } from '../server/appsScriptRelay'
import { createEnv } from './helpers/appsScriptEnv'

const TARGET = 'https://script.google.com/macros/s/EXAMPLE_ID/exec'

/** The website's own API client → the relay → the real Code.gs with a fake Sheet. */
async function connect() {
  const env = createEnv()
  vi.stubEnv('NEXT_PUBLIC_API_URL', '/api/store')
  vi.resetModules()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) =>
      url === TARGET
        ? new Response(JSON.stringify(env.postRaw(String(init.body))))
        : forwardToAppsScript(new Request(`https://shop.test${url}`, init), TARGET),
    ),
  )
  return { env, placeOrder: (await import('../src/lib/api')).placeOrder }
}
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const request = (city: string) => ({
  customer: {
    name: 'Ayesha Khan',
    phone: '923001234567',
    email: '',
    city,
    address: 'House 12, Street 4, Main Road',
    landmark: '',
    notes: '',
  },
  items: [{ sku: 'TT-ABY-001-WHI-58', qty: 1, hijab: false }],
  paymentMethod: 'cod' as const,
  paymentRef: '',
  honeypot: '',
  requestId: 'a1b2c3d4e5f6a7b8c9d0',
})
describe('order flow: website → relay → Code.gs → Sheet', () => {
  it.each([
    ['Karachi', 0],
    ['Hyderabad', 299],
    ['Lahore', 299],
  ])('%s: Cash on Delivery with no advance, delivery Rs %i', async (city, fee) => {
    const { env, placeOrder } = await connect()
    const order = await placeOrder(request(city))
    expect(order).toMatchObject({ deliveryFee: fee, total: order.subtotal + fee })
    expect(env.sheet('Orders').records()).toMatchObject([
      { city, advance_amount: 0, balance_due: order.total, payment_status: 'No Advance Required' },
    ])
    expect(env.driveFiles).toHaveLength(0)
  })
})
