'use client'

import { CheckCircle2 } from 'lucide-react'
import { useStore } from '@/providers/storeContext'
import { ButtonLink } from '@/components/ui/Button'
import { OrderTotals } from '@/features/cart/OrderTotals'
import { ADVANCE_ACCOUNT, ADVANCE_PENDING } from '@/lib/advance'
import { formatPrice } from '@/lib/format'
import { formatPkPhone } from '@/lib/phone'
import { useLastOrder } from '@/store/lastOrder'

/** Thank-you page. The order details come from this device (the API only reveals an order to its owner). */
export default function OrderPage({ orderId }: { orderId: string }) {
  const { settings } = useStore()
  const last = useLastOrder((s) => s.order)
  const order = last && last.orderId === orderId ? last : null

  if (!order) {
    return (
      <section className="container py-20 text-center md:py-28">
        <h1 className="h1">Order {orderId}</h1>
        <p className="mx-auto mt-3 max-w-md text-muted">
          For your privacy, order details are only shown on the device that placed the order. Enter your phone
          number to check its status.
        </p>
        <ButtonLink href={`/track?order=${encodeURIComponent(orderId)}`} className="mt-8">
          Track this order
        </ButtonLink>
      </section>
    )
  }

  const payment = settings.payments.find((p) => p.method === order.paymentMethod)
  const needsPayment = order.paymentMethod !== 'cod'

  return (
    <section className="container max-w-3xl py-10 md:py-16">
      <div className="text-center">
        <CheckCircle2 className="mx-auto h-14 w-14 text-ok" strokeWidth={1.25} aria-hidden />
        <h1 className="h1 mt-4">Thank you, {order.customerName.split(' ')[0]}</h1>
        <p className="mt-2 text-muted">Your order has been received.</p>
        <p className="mt-5 inline-block border border-line bg-surface px-5 py-3">
          <span className="text-[13px] uppercase tracking-brand text-muted">Order number</span>
          <br />
          <strong className="select-all text-2xl font-medium tracking-wide">{order.orderId}</strong>
        </p>
        <p className="mx-auto mt-4 max-w-md text-sm text-muted">
          Please save this number. You will need it, with your phone number, to track your order.
        </p>
      </div>

      {order.advanceAmount > 0 && (
        <div className="mt-8 border border-gold bg-surface p-5 text-sm">
          <p className="font-medium">{order.paymentStatus || ADVANCE_PENDING}</p>
          <p className="mt-1 text-muted">
            We received your payment screenshot. We will confirm your order once we have checked your{' '}
            {formatPrice(order.advanceAmount)} {ADVANCE_ACCOUNT.method} payment.
            {!needsPayment &&
              ` The remaining ${formatPrice(order.balanceDue)} is paid in cash when your order arrives.`}
          </p>
        </div>
      )}

      {needsPayment && payment && (
        <div className="mt-8 border border-gold bg-surface p-5 text-sm">
          <p className="font-medium">Payment pending verification</p>
          <p className="mt-1 text-muted">
            We will confirm your order once we have checked your {payment.label} payment of{' '}
            {formatPrice(order.balanceDue ?? order.total)}. If you have not paid yet, please send it to:
          </p>
          <dl className="mt-3 space-y-1">
            {payment.details.map((d) => (
              <div key={d.label} className="flex flex-wrap gap-x-2">
                <dt className="text-muted">{d.label}:</dt>
                <dd className="select-all font-medium">{d.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      <div className="mt-8 grid gap-8 md:grid-cols-2">
        <div>
          <h2 className="eyebrow mb-3">Delivery</h2>
          <p className="text-sm leading-relaxed">
            {order.customerName}
            <br />
            {formatPkPhone(order.phone)}
            <br />
            {order.city}
          </p>
          {order.eta && <p className="mt-3 text-sm text-muted">Estimated delivery: {order.eta}</p>}
          <p className="mt-1 text-sm text-muted">Payment: {payment?.label ?? 'Cash on Delivery'}</p>
        </div>
        <div>
          <h2 className="eyebrow mb-3">Summary</h2>
          <ul className="mb-4 divide-y divide-line text-sm">
            {order.items.map((i) => (
              <li key={`${i.sku}-${i.hijab}`} className="flex justify-between gap-4 py-2">
                <span>
                  {i.title}
                  <span className="block text-[13px] text-muted">
                    {i.color} · Size {i.size} · Qty {i.qty}
                    {i.hijab && ' · + hijab'}
                  </span>
                </span>
                <span>{formatPrice(i.lineTotal)}</span>
              </li>
            ))}
          </ul>
          <OrderTotals
            totals={order}
            balanceLabel={needsPayment ? 'Remaining to pay' : 'Remaining on delivery'}
          />
        </div>
      </div>

      <div className="mt-10 flex flex-col gap-3 sm:flex-row sm:justify-center">
        <ButtonLink href={`/track?order=${encodeURIComponent(order.orderId)}`} variant="outline">
          Track order
        </ButtonLink>
        <ButtonLink href="/collections/all" variant="outline">
          Continue shopping
        </ButtonLink>
      </div>
      <p className="mt-8 text-center text-[13px] text-muted">
        Need to change something? Use the chat button with your order number.
      </p>
    </section>
  )
}
