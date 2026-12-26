import { useMemo } from 'react'
import { useStore } from '@/providers/storeContext'
import { calculateTotals, type Totals } from '@/lib/pricing'
import { imagesForColor, isVariantAvailable, variantFor } from '@/lib/product'
import type { PaymentMethod, Product, Variant } from '@/lib/types'
import { MAX_QTY, useCart, type CartLine } from '@/store/cart'
import { usePrefs } from '@/store/prefs'

export interface PricedLine extends CartLine {
  product: Product | undefined
  variant: Variant | undefined
  /** live price from the catalogue (never the price stored when the item was added) */
  unitPrice: number
  /** price of one unit including the optional hijab */
  lineUnit: number
  lineTotal: number
  image: string
  maxQty: number
  /** non-null = this line cannot be ordered as it is */
  problem: string | null
}

export interface CartSummary {
  lines: PricedLine[]
  totals: Totals
  count: number
  hasProblems: boolean
}

/**
 * Cart lines joined with the live catalogue: prices, photos, stock and per-line problems.
 * Delivery and the advance depend on the city: the one given, or else the visitor's saved city.
 */
export function useCartLines(method: PaymentMethod = 'cod', forCity?: string): CartSummary {
  const savedCity = usePrefs((s) => s.city)
  const city = forCity ?? savedCity
  const stored = useCart((s) => s.lines)
  const { productByHandle, settings } = useStore()

  return useMemo(() => {
    const addon = settings.pricing.hijabAddonPrice
    const lines: PricedLine[] = stored.map((l) => {
      const product = productByHandle.get(l.handle)
      const variant = product ? variantFor(product, l.color, l.size) : undefined
      const unitPrice = product?.price ?? l.price
      const lineUnit = unitPrice + (l.hijab ? addon : 0)
      const maxQty = !variant ? 0 : variant.allowBackorder ? MAX_QTY : Math.min(MAX_QTY, variant.stock)
      let problem: string | null = null
      if (!product || !variant) problem = 'This item is no longer available.'
      else if (!isVariantAvailable(variant)) problem = `Size ${l.size} in ${l.color} is sold out.`
      else if (l.qty > maxQty) problem = `Only ${maxQty} left in size ${l.size}.`
      return {
        ...l,
        product,
        variant,
        unitPrice,
        lineUnit,
        lineTotal: lineUnit * l.qty,
        image: product ? (imagesForColor(product, l.color)[0] ?? l.image) : l.image,
        maxQty,
        problem,
      }
    })
    const orderable = lines.filter((l) => !l.problem)
    return {
      lines,
      totals: calculateTotals(
        orderable.map((l) => ({ unitPrice: l.unitPrice, qty: l.qty, hijab: l.hijab })),
        settings.pricing,
        method,
        city,
      ),
      count: stored.reduce((n, l) => n + l.qty, 0),
      hasProblems: lines.some((l) => l.problem),
    }
  }, [stored, productByHandle, settings, method, city])
}
