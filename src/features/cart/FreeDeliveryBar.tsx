'use client'

import { Truck } from 'lucide-react'
import { useStore } from '@/providers/storeContext'
import { FREE_KARACHI } from '@/lib/advance'
import { formatPrice } from '@/lib/format'
import type { Totals } from '@/lib/pricing'

/** "You are Rs 1,210 away from free delivery" with a progress bar (threshold comes from Settings). */
export function FreeDeliveryBar({ totals }: { totals: Totals }) {
  const { settings } = useStore()
  const threshold = settings.pricing.freeDeliveryThreshold
  if (threshold <= 0 && !totals.freeInKarachi) return null
  const pct = totals.freeInKarachi ? 100 : Math.min(100, Math.round((totals.subtotal / threshold) * 100))
  return (
    <div className="mb-2 bg-surface p-4">
      <p className="flex items-center gap-2 text-sm">
        <Truck className="h-4 w-4 shrink-0" aria-hidden />
        {totals.qualifiesForFreeDelivery ? (
          <span className="font-medium text-ok">
            {totals.freeInKarachi ? FREE_KARACHI : 'You have unlocked free delivery'}
          </span>
        ) : (
          <span>
            You are <strong className="font-medium">{formatPrice(totals.freeDeliveryRemaining)}</strong> away
            from free delivery
          </span>
        )}
      </p>
      <div
        role="progressbar"
        aria-label="Progress to free delivery"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="mt-3 h-1 bg-line"
      >
        <div className="h-full bg-gold transition-[width] duration-300" style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}
