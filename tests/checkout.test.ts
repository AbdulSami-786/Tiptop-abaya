import { describe, expect, it } from 'vitest'
import { checkoutSchema, OTHER_CITY, type CheckoutValues } from '../src/features/checkout/schema'

const valid: CheckoutValues = {
  name: 'Ayesha Khan',
  phone: '0312-3456789',
  email: '',
  city: 'Karachi',
  otherCity: '',
  address: 'House 12, Street 4, Gulberg III',
  landmark: '',
  notes: '',
  paymentMethod: 'cod',
  paymentRef: '',
  screenshot: null,
  advanceConfirmed: false,
  website: '',
}
const shot = { name: 'pay.png', type: 'image/jpeg' as const, data: '/9j/abcd' }

const errorsFor = (over: Partial<CheckoutValues>) => {
  const r = checkoutSchema.safeParse({ ...valid, ...over })
  return r.success ? {} : Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), i.message]))
}

describe('checkout form validation', () => {
  it('accepts a complete Cash on Delivery order', () => {
    expect(checkoutSchema.safeParse(valid).success).toBe(true)
  })

  it('asks for every required field', () => {
    const e = errorsFor({ name: '', phone: '', city: '', address: '' })
    expect(Object.keys(e).sort()).toEqual(['address', 'city', 'name', 'phone'])
  })

  it('rejects numbers that are not Pakistani mobiles', () => {
    expect(errorsFor({ phone: '02112345678' }).phone).toMatch(/Pakistani mobile/)
    expect(errorsFor({ phone: '12345' }).phone).toBeTruthy()
    expect(errorsFor({ phone: '+92 300 1234567' }).phone).toBeUndefined()
  })

  it('checks email only when one is given', () => {
    expect(errorsFor({ email: '' }).email).toBeUndefined()
    expect(errorsFor({ email: 'a@b.pk' }).email).toBeUndefined()
    expect(errorsFor({ email: 'not-an-email' }).email).toBeTruthy()
  })

  it('needs the city name when "Other city" is chosen', () => {
    expect(errorsFor({ city: OTHER_CITY, otherCity: '' }).otherCity).toBeTruthy()
    expect(errorsFor({ city: OTHER_CITY, otherCity: 'Chitral' }).otherCity).toBeUndefined()
  })

  it('needs a transaction ID for bank, JazzCash and Easypaisa, but not for COD', () => {
    expect(errorsFor({ paymentMethod: 'cod', paymentRef: '' }).paymentRef).toBeUndefined()
    for (const m of ['bank', 'jazzcash', 'easypaisa'] as const) {
      expect(errorsFor({ paymentMethod: m, paymentRef: '' }).paymentRef, m).toBeTruthy()
      expect(errorsFor({ paymentMethod: m, paymentRef: 'TXN123456' }).paymentRef, m).toBeUndefined()
    }
  })

  it('needs a screenshot and a confirmation for every city except Karachi', () => {
    for (const over of [
      { city: 'Hyderabad' },
      { city: 'Lahore' },
      { city: OTHER_CITY, otherCity: 'Chitral' },
    ]) {
      expect(errorsFor(over)).toMatchObject({
        screenshot: expect.stringMatching(/screenshot/),
        advanceConfirmed: expect.stringMatching(/Rs 500/),
      })
      expect(Object.keys(errorsFor({ ...over, screenshot: shot }))).toEqual(['advanceConfirmed'])
      expect(Object.keys(errorsFor({ ...over, advanceConfirmed: true }))).toEqual(['screenshot'])
      expect(errorsFor({ ...over, screenshot: shot, advanceConfirmed: true })).toEqual({})
    }
    expect(errorsFor({ city: 'Karachi' })).toEqual({})
    expect(errorsFor({ city: OTHER_CITY, otherCity: ' karachi ' })).toEqual({})
  })

  it('needs a real address, not just a few characters', () => {
    expect(errorsFor({ address: 'Lahore' }).address).toBeTruthy()
  })

  it('rejects an unknown payment method', () => {
    expect(errorsFor({ paymentMethod: 'bitcoin' as never }).paymentMethod).toBeTruthy()
  })
})
