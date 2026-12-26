'use client'

import Link from 'next/link'
import { Banknote, ShoppingBag } from 'lucide-react'
import { ButtonLink } from '@/components/ui/Button'
import { useCart } from '@/store/cart'
import { CartLineItem } from './CartLineItem'
import { FreeDeliveryBar } from './FreeDeliveryBar'
import { OrderTotals } from './OrderTotals'
import { useCartLines } from './useCartLines'

export default function CartPage() {
  const { lines, totals, count, hasProblems } = useCartLines()
  const clear = useCart((s) => s.clear)

  if (lines.length === 0) {
    return (
      <section className="container py-20 text-center md:py-28">
        <ShoppingBag className="mx-auto h-12 w-12 text-muted" strokeWidth={1.25} aria-hidden />
        <h1 className="h1 mt-5">Your cart is empty</h1>
        <p className="mx-auto mt-3 max-w-md text-muted">
          Find something you love and it will wait for you here.
        </p>
        <ButtonLink href="/collections/all" className="mt-8">
          Continue shopping
        </ButtonLink>
      </section>
    )
  }

  return (
    <section className="container py-8 md:py-14">
      <h1 className="h1">Your cart</h1>
      <p className="mt-1 text-muted">
        {count} {count === 1 ? 'item' : 'items'}
      </p>

      <div className="mt-8 grid gap-10 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <FreeDeliveryBar totals={totals} />
          <ul className="divide-y divide-line border-y border-line">
            {lines.map((l) => (
              <CartLineItem key={l.id} line={l} />
            ))}
          </ul>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-sm">
            <Link href="/collections/all" className="underline underline-offset-4">
              Continue shopping
            </Link>
            <button
              type="button"
              onClick={clear}
              className="text-muted underline underline-offset-4 hover:text-ink"
            >
              Clear cart
            </button>
          </div>
        </div>

        <aside aria-label="Order summary" className="lg:col-span-4">
          <div className="space-y-5 bg-surface p-5 md:p-6 lg:sticky lg:top-32">
            <h2 className="font-serif text-2xl">Order summary</h2>
            <OrderTotals
              totals={totals}
              deliveryNote="Free Delivery in Karachi. Orders outside Karachi need a Rs 500 advance at checkout, and the rest is paid on delivery."
            />
            {hasProblems && (
              <p role="alert" className="text-[13px] font-medium text-sale">
                Some items need attention before you can order.
              </p>
            )}
            <ButtonLink href="/checkout" full>
              Checkout
            </ButtonLink>
            <p className="flex items-center justify-center gap-2 text-[13px] text-muted">
              <Banknote className="h-4 w-4" aria-hidden /> Cash on Delivery available
            </p>
          </div>
        </aside>
      </div>
    </section>
  )
}
