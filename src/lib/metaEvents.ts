/**
 * What the Meta Pixel (browser) and the Conversions API (server) have in common. Both must describe an order in exactly
 * the same way, with the same event id, or Meta counts the order twice.
 */
export const CURRENCY = 'PKR'

export interface MetaContent {
  id: string
  quantity: number
  item_price: number
}

export interface MetaCustomData {
  content_type: 'product'
  content_ids: string[]
  contents: MetaContent[]
  value: number
  currency: string
  num_items: number
}

export interface MetaLine {
  /** Content ID in the Meta catalogue: the product SKU (Products tab, for example TT-ABY-001) */
  id: string
  qty: number
  unitPrice: number
}

/** `value` is the amount of the event; without it, the sum of the lines. */
export function toCustomData(lines: MetaLine[], value?: number): MetaCustomData {
  return {
    content_type: 'product',
    content_ids: [...new Set(lines.map((l) => l.id))],
    contents: lines.map((l) => ({ id: l.id, quantity: l.qty, item_price: l.unitPrice })),
    value: value ?? lines.reduce((sum, l) => sum + l.unitPrice * l.qty, 0),
    currency: CURRENCY,
    num_items: lines.reduce((n, l) => n + l.qty, 0),
  }
}

/** One order = one id, so the browser and the server event are recognised as the same purchase. */
export const purchaseEventId = (orderId: string): string => `purchase_${orderId}`

/** False for the pretend order that bots get back (Code.gs, honeypot). */
export const isRealOrder = (o: { orderId: string; total: number; items: readonly unknown[] }): boolean =>
  !!o.orderId && o.total > 0 && o.items.length > 0
