import type { StoreSettings } from './settings'
import type { City, Product } from './types'

/** "2-3" → [2, 3]; "5" → [5, 5]; anything else → null */
export function parseDayRange(input: string): [number, number] | null {
  const m = /^\s*(\d+)(?:\s*(?:-|\u2013|\u2014|to)\s*(\d+))?\s*$/.exec(input)
  if (!m) return null
  const a = Number(m[1])
  const b = m[2] ? Number(m[2]) : a
  return a <= b ? [a, b] : [b, a]
}

export function formatDayRange([a, b]: [number, number]): string {
  return a === b ? `${a} working days` : `${a}–${b} working days`
}

export interface DeliveryEstimate {
  /** short line, e.g. "4–6 working days" */
  label: string
  /** longer explanation for the product page */
  detail: string
}

/**
 * Ready-to-ship items: dispatch time + the city's transit time.
 * Made-to-order items: a fixed production + delivery window.
 */
export function estimateDelivery(
  product: Pick<Product, 'stockStatus' | 'deliveryNote'>,
  city: City | undefined,
  settings: Pick<StoreSettings, 'dispatchDays' | 'defaultDeliveryDays' | 'madeToOrderDays'>,
): DeliveryEstimate {
  if (product.stockStatus === 'made_to_order') {
    const range = parseDayRange(settings.madeToOrderDays)
    const label = range ? formatDayRange(range) : settings.madeToOrderDays
    return { label, detail: product.deliveryNote || `Made to order. Delivered in about ${label}.` }
  }
  const dispatch = parseDayRange(settings.dispatchDays) ?? [2, 3]
  const transit = parseDayRange(city?.deliveryDays ?? settings.defaultDeliveryDays) ?? [4, 6]
  const total: [number, number] = [dispatch[0] + transit[0], dispatch[1] + transit[1]]
  return {
    label: formatDayRange(total),
    detail: `Ships in ${formatDayRange(dispatch)}, then ${formatDayRange(transit)} to ${city?.city ?? 'your city'}.`,
  }
}
