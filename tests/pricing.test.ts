import { describe, expect, it } from 'vitest'
import { calculateTotals, type PricingConfig } from '../src/lib/pricing'

const cfg: PricingConfig = { deliveryFee: 200, freeDeliveryThreshold: 5000, codFee: 0, hijabAddonPrice: 1200 }

describe('calculateTotals', () => {
  it('adds delivery below the free-delivery threshold', () => {
    const t = calculateTotals([{ unitPrice: 3990, qty: 1 }], cfg)
    expect(t).toMatchObject({
      subtotal: 3990,
      deliveryFee: 200,
      total: 4190,
      qualifiesForFreeDelivery: false,
      freeDeliveryRemaining: 1010,
    })
  })

  it('gives free delivery exactly at the threshold', () => {
    const t = calculateTotals([{ unitPrice: 5000, qty: 1 }], cfg)
    expect(t.deliveryFee).toBe(0)
    expect(t.qualifiesForFreeDelivery).toBe(true)
    expect(t.freeDeliveryRemaining).toBe(0)
    expect(t.total).toBe(5000)
  })

  it('multiplies by quantity', () => {
    expect(calculateTotals([{ unitPrice: 2500, qty: 2 }], cfg).subtotal).toBe(5000)
  })

  it('adds the hijab add-on per unit and counts it towards free delivery', () => {
    const t = calculateTotals([{ unitPrice: 3800, qty: 1, hijab: true }], cfg)
    expect(t.addonsTotal).toBe(1200)
    expect(t.subtotal).toBe(5000)
    expect(t.deliveryFee).toBe(0)
    const two = calculateTotals([{ unitPrice: 1000, qty: 2, hijab: true }], cfg)
    expect(two.addonsTotal).toBe(2400)
  })

  it('charges the COD fee only for cash on delivery', () => {
    const withFee = { ...cfg, codFee: 150 }
    expect(calculateTotals([{ unitPrice: 6000, qty: 1 }], withFee, 'cod').total).toBe(6150)
    expect(calculateTotals([{ unitPrice: 6000, qty: 1 }], withFee, 'bank').total).toBe(6000)
    expect(calculateTotals([{ unitPrice: 6000, qty: 1 }], withFee, 'jazzcash').codFee).toBe(0)
  })

  it('disables free delivery when the threshold is 0', () => {
    const t = calculateTotals([{ unitPrice: 99999, qty: 1 }], { ...cfg, freeDeliveryThreshold: 0 })
    expect(t.deliveryFee).toBe(200)
    expect(t.qualifiesForFreeDelivery).toBe(false)
    expect(t.freeDeliveryRemaining).toBe(0)
  })

  it('Karachi: free delivery below the threshold and no advance', () => {
    expect(calculateTotals([{ unitPrice: 3990, qty: 1 }], cfg, 'cod', 'Karachi')).toMatchObject({
      deliveryFee: 0,
      total: 3990,
      advanceAmount: 0,
      balanceDue: 3990,
      freeInKarachi: true,
    })
  })

  it('outside Karachi: Rs 500 advance that is part of the total, with the usual delivery charge', () => {
    expect(calculateTotals([{ unitPrice: 3990, qty: 1 }], cfg, 'cod', 'Hyderabad')).toMatchObject({
      deliveryFee: 200,
      total: 4190,
      advanceAmount: 500,
      balanceDue: 3690,
    })
    expect(calculateTotals([{ unitPrice: 6000, qty: 1 }], cfg, 'cod', 'Lahore')).toMatchObject({
      deliveryFee: 0,
      total: 6000,
      advanceAmount: 500,
      balanceDue: 5500,
    })
  })

  it('asks for no advance before a city is chosen', () => {
    expect(calculateTotals([{ unitPrice: 3990, qty: 1 }], cfg).advanceAmount).toBe(0)
  })

  it('charges nothing for an empty cart', () => {
    expect(calculateTotals([], { ...cfg, codFee: 100 })).toMatchObject({
      subtotal: 0,
      deliveryFee: 0,
      codFee: 0,
      total: 0,
    })
  })
})
