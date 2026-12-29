import { describe, expect, it } from 'vitest'
import { createEnv } from './helpers/appsScriptEnv'

type Res = Record<string, unknown> & { token?: string }
type Row = Record<string, unknown>

function dashboard() {
  const env = createEnv()
  env.setProperty('ADMIN_PASSWORD', 'a-long-test-password')
  const call = (body: Row) => env.postRaw(JSON.stringify(body)) as Res
  const token = call({ action: 'admin_login', password: 'a-long-test-password' }).token
  return { env, call, admin: (action: string, body: Row = {}) => call({ action, token, ...body }) }
}

describe('dashboard backend inside Code.gs', () => {
  it('needs the password, and a valid login for everything else', () => {
    const { call } = dashboard()
    expect(call({ action: 'admin_login', password: 'wrong' })).toMatchObject({ ok: false, code: 'auth' })
    for (const token of [undefined, '', 'admin.9999999999.x.y'])
      expect(call({ action: 'admin_data', token })).toMatchObject({ ok: false, code: 'auth' })
  })

  it('lets nobody in while no password is set', () => {
    const env = createEnv()
    for (const password of ['1234', '', undefined])
      expect(env.postRaw(JSON.stringify({ action: 'admin_login', password }))).toMatchObject({
        ok: false,
        code: 'auth',
      })
  })

  it('shows orders with their campaign, but no password data', () => {
    const { env, admin } = dashboard()
    env.order({ attribution: { utm_campaign: 'TEST' } })
    const data = admin('admin_data')
    expect(data.ok).toBe(true)
    expect((data.orders as Row[])[0]).toMatchObject({ status: 'New', utm_campaign: 'TEST' })
    expect(JSON.stringify(data)).not.toMatch(/password_hash|"salt"/)
  })

  it('cancelling an order returns its stock once', () => {
    const { env, admin } = dashboard()
    const stock = () => env.sheet('Inventory').find('variant_sku', 'TT-ABY-001-WHI-58')!.stock
    const before = stock()
    const res = env.order({ items: [{ variant_sku: 'TT-ABY-001-WHI-58', qty: 1 }] })
    expect(stock()).toBe(Number(before) - 1)
    const cancel = { order_id: res.order_id, status: 'Cancelled' }
    expect(admin('admin_order_update', cancel).ok).toBe(true)
    expect(admin('admin_order_update', cancel).ok).toBe(true)
    expect(stock()).toBe(before)
    expect(env.sheet('Orders').records()[0]!.status).toBe('Cancelled')
  })

  it('changes a price', () => {
    const { env, admin } = dashboard()
    expect(admin('admin_product_update', { handle: 'classic-abaya-001', fields: { price: 7000 } }).ok).toBe(
      true,
    )
    expect(env.sheet('Products').find('handle', 'classic-abaya-001')!.price).toBe(7000)
  })
})
