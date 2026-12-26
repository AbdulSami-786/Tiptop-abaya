'use client'

import { ADVANCE_ACCOUNT } from '@/lib/advance'
import { formatPrice } from '@/lib/format'
import type { Totals } from '@/lib/pricing'

/** Subtotal / delivery / COD fee / total (and advance) rows, shared by the cart page, checkout and thank-you page. */
export function OrderTotals({
  totals,
  deliveryNote,
  balanceLabel = 'Remaining on delivery',
}: {
  totals: Pick<Totals, 'subtotal' | 'deliveryFee' | 'codFee' | 'total'> &
    Partial<Pick<Totals, 'advanceAmount' | 'balanceDue'>>
  deliveryNote?: string
  balanceLabel?: string
}) {
  const row = 'flex items-baseline justify-between gap-4 text-sm'
  return (
    <dl className="space-y-2">
      <div className={row}>
        <dt className="text-muted">Subtotal</dt>
        <dd>{formatPrice(totals.subtotal)}</dd>
      </div>
      <div className={row}>
        <dt className="text-muted">Delivery</dt>
        <dd>
          {totals.deliveryFee === 0 ? <span className="text-ok">Free</span> : formatPrice(totals.deliveryFee)}
        </dd>
      </div>
      {totals.codFee > 0 && (
        <div className={row}>
          <dt className="text-muted">Cash on Delivery fee</dt>
          <dd>{formatPrice(totals.codFee)}</dd>
        </div>
      )}
      <div className="flex items-baseline justify-between gap-4 border-t border-line pt-3">
        <dt className="text-sm font-medium uppercase tracking-brand">Total</dt>
        <dd className="text-xl font-medium">{formatPrice(totals.total)}</dd>
      </div>
      {!!totals.advanceAmount && (
        <>
          <div className={row}>
            <dt className="text-muted">Advance ({ADVANCE_ACCOUNT.method})</dt>
            <dd>{formatPrice(totals.advanceAmount)}</dd>
          </div>
          <div className={row}>
            <dt className="font-medium">{balanceLabel}</dt>
            <dd className="font-medium">{formatPrice(totals.balanceDue ?? 0)}</dd>
          </div>
        </>
      )}
      {deliveryNote && <p className="pt-1 text-[13px] text-muted">{deliveryNote}</p>}
    </dl>
  )
}
