import { describe, expect, it } from 'vitest'
import { estimateDelivery, formatDayRange, parseDayRange } from '../src/lib/delivery'
import { formatPrice } from '../src/lib/format'

const settings = { dispatchDays: '2-3', defaultDeliveryDays: '4-6', madeToOrderDays: '10-12' }

describe('delivery estimates', () => {
  it.each([
    ['2-3', [2, 3]],
    ['2–3', [2, 3]], // en dash: what the Sheet stores so "2-3" does not turn into a date
    ['2 to 3', [2, 3]],
    ['5', [5, 5]],
    ['6-4', [4, 6]],
  ])('reads %s', (input, expected) => {
    expect(parseDayRange(input)).toEqual(expected)
  })

  it('rejects text that is not a range', () => {
    expect(parseDayRange('soon')).toBeNull()
    expect(parseDayRange('')).toBeNull()
  })

  it('formats ranges', () => {
    expect(formatDayRange([2, 3])).toBe('2–3 working days')
    expect(formatDayRange([5, 5])).toBe('5 working days')
  })

  it('adds dispatch time and the city transit time for ready-to-ship items', () => {
    const e = estimateDelivery(
      { stockStatus: 'ready_to_ship', deliveryNote: '' },
      { city: 'Karachi', province: 'Sindh', deliveryDays: '2–3', codAvailable: true },
      settings,
    )
    expect(e.label).toBe('4–6 working days')
    expect(e.detail).toContain('Karachi')
  })

  it('uses the default transit time when no city is chosen', () => {
    expect(
      estimateDelivery({ stockStatus: 'ready_to_ship', deliveryNote: '' }, undefined, settings).label,
    ).toBe('6–9 working days')
  })

  it('uses the made-to-order window for made-to-order items', () => {
    const e = estimateDelivery({ stockStatus: 'made_to_order', deliveryNote: '' }, undefined, settings)
    expect(e.label).toBe('10–12 working days')
  })
})

describe('formatPrice', () => {
  it('formats rupees with thousands separators and no decimals', () => {
    expect(formatPrice(5490)).toBe('Rs 5,490')
    expect(formatPrice(0)).toBe('Rs 0')
    expect(formatPrice(1234567)).toBe('Rs 1,234,567')
    expect(formatPrice(99.6)).toBe('Rs 100')
  })
})
