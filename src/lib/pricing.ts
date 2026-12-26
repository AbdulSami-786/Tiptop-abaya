import { ADVANCE_AMOUNT, isKarachi, needsAdvance } from './advance'
import type { PaymentMethod } from './types'

export interface PricingConfig {
  deliveryFee: number
  freeDeliveryThreshold: number // 0 disables free delivery
  codFee: number
  hijabAddonPrice: number
}

export interface PricingLine {
  unitPrice: number
  qty: number
  hijab?: boolean
}

export interface Totals {
  itemsSubtotal: number
  addonsTotal: number
  /** items + add-ons: the amount compared with the free-delivery threshold */
  subtotal: number
  deliveryFee: number
  codFee: number
  discount: number
  total: number
  qualifiesForFreeDelivery: boolean
  /** amount still needed for free delivery (0 when already free or disabled) */
  freeDeliveryRemaining: number
  /** free because the order goes to Karachi */
  freeInKarachi: boolean
  /** paid before the order is placed; part of the total, not an extra charge */
  advanceAmount: number
  /** total minus the advance */
  balanceDue: number
}

/**
 * Mirrors the server (apps-script/Code.gs). The server is authoritative: it recomputes every
 * order from the Sheet, so this is for display only.
 */
export function calculateTotals(
  lines: PricingLine[],
  cfg: PricingConfig,
  method: PaymentMethod = 'cod',
  city = '',
): Totals {
  const itemsSubtotal = lines.reduce((sum, l) => sum + l.unitPrice * l.qty, 0)
  const addonsTotal = lines.reduce((sum, l) => sum + (l.hijab ? cfg.hijabAddonPrice * l.qty : 0), 0)
  const subtotal = itemsSubtotal + addonsTotal
  const hasItems = lines.length > 0
  const freeEnabled = cfg.freeDeliveryThreshold > 0
  const freeInKarachi = hasItems && isKarachi(city)
  const qualifiesForFreeDelivery =
    freeInKarachi || (hasItems && freeEnabled && subtotal >= cfg.freeDeliveryThreshold)
  const deliveryFee = !hasItems || qualifiesForFreeDelivery ? 0 : cfg.deliveryFee
  const codFee = hasItems && method === 'cod' ? cfg.codFee : 0
  const discount = 0
  const total = subtotal + deliveryFee + codFee - discount
  const advanceAmount = hasItems && needsAdvance(city) ? ADVANCE_AMOUNT : 0
  return {
    itemsSubtotal,
    addonsTotal,
    subtotal,
    deliveryFee,
    codFee,
    discount,
    total,
    qualifiesForFreeDelivery,
    freeDeliveryRemaining:
      hasItems && freeEnabled && !qualifiesForFreeDelivery ? cfg.freeDeliveryThreshold - subtotal : 0,
    freeInKarachi,
    advanceAmount,
    balanceDue: Math.max(0, total - advanceAmount),
  }
}
