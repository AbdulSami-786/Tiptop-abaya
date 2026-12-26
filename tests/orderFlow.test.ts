import { afterEach, describe, expect, it, vi } from 'vitest'
import { forwardToAppsScript } from '../server/appsScriptRelay'
import { createEnv } from './helpers/appsScriptEnv'

const TARGET = 'https://script.google.com/macros/s/EXAMPLE_ID/exec'

/** The website's own API client → the relay → the real Code.gs with a fake Sheet and Drive. */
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
  items: [{ sku: 'TT-ABY-001-WHI-52', qty: 1, hijab: false }],
  paymentMethod: 'cod' as const,
  paymentRef: '',
  honeypot: '',
  requestId: 'a1b2c3d4e5f6a7b8c9d0',
})
const advance = {
  confirmed: true,
  // as large as a real phone screenshot
  screenshot: { name: 'p.png', type: 'image/jpeg' as const, data: `/9j/${'A'.repeat(600_000)}` },
}

describe('order flow: website → relay → Code.gs → Sheet and Drive', () => {
  it.each(['Hyderabad', 'Lahore'])('%s: the uploaded screenshot is linked to its own order', async (city) => {
    const { env, placeOrder } = await connect()
    const order = await placeOrder({ ...request(city), advance })
    expect(order).toMatchObject({
      advanceAmount: 500,
      balanceDue: order.total - 500,
      paymentStatus: 'Advance Payment Pending Verification',
    })
    expect(env.driveFiles).toMatchObject([{ name: `${order.orderId}.jpg`, bytes: 450_003 }])
    const row = env.sheet('Orders').find('order_id', order.orderId)!
    expect(row).toMatchObject({ city, advance_amount: 500, balance_due: order.total - 500 })
    expect(String(row.payment_screenshot)).toContain(order.orderId)
  })

  it('Karachi: order goes through with free delivery and no advance', async () => {
    const { env, placeOrder } = await connect()
    const order = await placeOrder(request('Karachi'))
    expect(order).toMatchObject({ deliveryFee: 0, advanceAmount: 0, balanceDue: order.total })
    expect(env.sheet('Orders').records()).toHaveLength(1)
  })

  it('outside Karachi without the advance: refused by the server', async () => {
    const { env, placeOrder } = await connect()
    await expect(placeOrder(request('Hyderabad'))).rejects.toMatchObject({ code: 'advance_required' })
    expect(env.sheet('Orders').records()).toHaveLength(0)
  })
})
