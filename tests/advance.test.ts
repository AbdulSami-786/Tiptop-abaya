import { describe, expect, it } from 'vitest'
import { isKarachi } from '../src/lib/karachi'
import { readSettings } from '../src/lib/settings'
import { CONTENT_PAGES, getMarkdown } from '../src/lib/content'
import { createEnv } from './helpers/appsScriptEnv'

const PENDING = 'Advance Payment Pending Verification'
const customer = (city: string, phone = '0300 1234567') => ({
  name: 'Ayesha Khan',
  phone,
  email: '',
  city,
  address: 'House 12, Street 4, Main Road',
  landmark: '',
  notes: '',
})
const none = { advance_confirmed: undefined, advance_screenshot: undefined }
const REQ = 'a1b2c3d4e5f6a7b8c9d0'

// No order needs an advance now. A customer with the old checkout page still open may send one that is already paid.
describe('advance payment (server)', () => {
  it('Karachi: free delivery, no advance, no screenshot needed', () => {
    const env = createEnv()
    env.sheet('Products').set('handle', 'classic-abaya-001', 'price', 3000)
    const res = env.order({ customer: customer('Karachi'), ...none })
    expect(res).toMatchObject({
      ok: true,
      delivery_fee: 0,
      total: 3000,
      advance_amount: 0,
      balance_due: 3000,
    })
    expect(env.sheet('Orders').records()[0]).toMatchObject({
      city: 'Karachi',
      delivery_fee: 0,
      advance_amount: 0,
      payment_status: 'No Advance Required',
      payment_screenshot: '',
    })
    expect(env.driveFiles).toHaveLength(0)
  })

  it.each(['Hyderabad', 'Lahore', 'Chitral'])(
    '%s: an advance sent by the old checkout page is saved with the order',
    (city) => {
      const env = createEnv()
      env.sheet('Products').set('handle', 'classic-abaya-001', 'price', 3000)
      const res = env.order({ customer: customer(city), advance_amount: 200 })
      expect(res).toMatchObject({
        ok: true,
        delivery_fee: 300,
        total: 3300,
        advance_amount: 500,
        balance_due: 2800,
        payment_status: PENDING,
      })
      const id = String(res.order_id)
      expect(env.driveFiles).toEqual([
        { name: `${id}.jpg`, mime: 'image/jpeg', bytes: 48, folder: 'TipTop Payment Screenshots' },
      ])
      const row = env.sheet('Orders').find('order_id', id)!
      expect(row).toMatchObject({
        city,
        delivery_fee: 300,
        payment_method: 'cod',
        advance_amount: 500,
        advance_method: 'Meezan Bank',
        balance_due: 2800,
        payment_status: PENDING,
      })
      expect(String(row.payment_screenshot)).toContain(id)
      expect(env.mails[0].htmlBody).toContain(PENDING)
      expect(env.mails[0].htmlBody).toContain(String(row.payment_screenshot))
    },
  )

  it.each([
    ['no screenshot', { advance_screenshot: undefined }],
    ['an empty screenshot', { advance_screenshot: { data: '' } }],
    ['a file that is not a picture', { advance_screenshot: { data: 'PGh0bWw+'.repeat(10) } }],
    ['no confirmation', { advance_confirmed: false }],
  ])('takes an order outside Karachi with %s as plain Cash on Delivery', (_n, over) => {
    const env = createEnv()
    const res = env.order(over)
    expect(res).toMatchObject({ ok: true, delivery_fee: 300, advance_amount: 0, balance_due: res.total })
    expect(env.sheet('Orders').records()[0]).toMatchObject({
      advance_amount: 0,
      advance_method: '',
      payment_status: 'No Advance Required',
      payment_screenshot: '',
    })
    expect(env.mails[0].htmlBody).not.toContain('Meezan')
    expect(env.driveFiles).toHaveLength(0)
  })

  it('places no order when the screenshot cannot be saved', () => {
    const env = createEnv()
    env.driveBroken = true
    expect(env.order()).toMatchObject({ ok: false, code: 'upload_failed' })
    expect(env.sheet('Orders').records()).toHaveLength(0)
    expect(env.sheet('Inventory').find('variant_sku', 'TT-ABY-001-WHI-58')!.stock).toBe(10)
  })

  it('the same checkout sent twice gives one order and one advance', () => {
    const env = createEnv()
    const first = env.order({ request_id: REQ })
    expect(env.order({ request_id: REQ })).toEqual({ ...first, replayed: true })
    expect(env.sheet('Orders').records()).toHaveLength(1)
    expect(env.driveFiles).toHaveLength(1)
    expect(env.order({ request_id: `${REQ}-2` }).order_id).not.toBe(first.order_id)
  })

  it('accepts a full-size screenshot but still limits everything else', () => {
    const env = createEnv()
    expect(env.order({ advance_screenshot: { data: `/9j/${'A'.repeat(1_400_000)}` } }).ok).toBe(true)
    expect(env.order({ pad: 'x'.repeat(21_000) })).toMatchObject({ ok: false, code: 'too_large' })
    expect(env.post({ action: 'login', advance_screenshot: { data: 'A'.repeat(30_000) } })).toMatchObject({
      code: 'too_large',
    })
  })

  it('adds the new columns to an older Orders tab without moving the old ones', () => {
    const env = createEnv()
    const orders = env.sheet('Orders')
    orders.values = [orders.values[0].slice(0, 21)]
    const old = [...orders.values[0]]
    expect(env.order().ok).toBe(true)
    expect(orders.values[0].slice(0, 21)).toEqual(old)
    expect(orders.records()[0]).toMatchObject({ advance_amount: 500, payment_status: PENDING })
  })

  it('the TipTop menu lists pending payments and changes their status', () => {
    const env = createEnv()
    const res = env.order()
    env.call('menuPendingPayments')
    expect(env.alerts.at(-1)).toContain(String(res.order_id))
    env.call('menuAdvanceVerified')
    expect(env.sheet('Orders').records()[0].payment_status).toBe('Advance Payment Verified')
    env.call('menuPendingPayments')
    expect(env.alerts.at(-1)).toMatch(/No orders are waiting/)
    env.call('menuAdvanceRejected')
    expect(env.sheet('Orders').records()[0].payment_status).toBe('Advance Payment Not Received')
  })
})

describe('Karachi and store texts (website)', () => {
  it('knows Karachi however it is typed, on the website and the server', () => {
    const env = createEnv()
    const server = env.api as unknown as { isKarachi_(c: string): boolean }
    for (const c of ['Karachi', ' karachi ', 'KARACHI', 'Karachi, Sindh']) {
      expect(isKarachi(c), c).toBe(true)
      expect(server.isKarachi_(c), c).toBe(true)
    }
    for (const c of ['Lahore', 'Hyderabad', 'Not Karachi', 'New Karachi Lahore', '']) {
      expect(isKarachi(c), c).toBe(false)
      expect(server.isKarachi_(c), c).toBe(false)
    }
  })

  it('never shows a 7-day exchange or return, even when the Settings tab still has it', () => {
    const s = readSettings({
      announcement_1: 'Free delivery on orders over Rs 5,000',
      announcement_3: '7-day exchange on every order',
      home_seo_text: 'We sell abayas. Enjoy easy 7-day exchanges. Chat with us.',
    })
    expect(s.announcements).toEqual(['Free delivery on orders over Rs 5,000', 'Free Delivery in Karachi'])
    expect(s.homeSeoText).toBe('We sell abayas. Chat with us.')
    for (const p of CONTENT_PAGES)
      expect(getMarkdown(p.file), p.slug).not.toMatch(/7[\s-]*days?|exchange within|returns policy/i)
  })
})
