'use client'

import Link from 'next/link'
import { Banknote, ShoppingBag } from 'lucide-react'
import { useStore } from '@/providers/storeContext'
import { Drawer } from '@/components/ui/Drawer'
import { ButtonLink } from '@/components/ui/Button'
import { Img } from '@/components/ui/Img'
import { Price } from '@/components/ui/Price'
import { formatPrice } from '@/lib/format'
import { completeTheLook } from '@/lib/recommend'
import { useUi } from '@/store/ui'
import { CartLineItem } from './CartLineItem'
import { FreeDeliveryBar } from './FreeDeliveryBar'
import { useCartLines } from './useCartLines'

export function CartDrawer() {
  const { cartOpen, closeCart } = useUi()
  const { lines, totals, count, hasProblems } = useCartLines()
  const { catalog, productByHandle } = useStore()

  const anchor = lines[0] ? (productByHandle.get(lines[0].handle) ?? null) : null
  const suggestions = lines.length
    ? completeTheLook(
        catalog.products,
        anchor,
        lines.map((l) => l.handle),
        2,
      )
    : []

  return (
    <Drawer
      open={cartOpen}
      onClose={closeCart}
      title={`Your cart${count ? ` (${count})` : ''}`}
      footer={
        lines.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-baseline justify-between">
              <span className="text-sm font-medium uppercase tracking-brand">Subtotal</span>
              <span className="text-lg font-medium">{formatPrice(totals.subtotal)}</span>
            </div>
            <p className="text-[13px] text-muted">Delivery is calculated at checkout.</p>
            {hasProblems && (
              <p role="alert" className="text-[13px] font-medium text-sale">
                Some items need attention before you can order.
              </p>
            )}
            <ButtonLink href="/checkout" onClick={closeCart} full>
              Checkout
            </ButtonLink>
            <p className="flex items-center justify-center gap-2 text-[13px] text-muted">
              <Banknote className="h-4 w-4" aria-hidden /> Cash on Delivery available
            </p>
            <Link
              href="/cart"
              onClick={closeCart}
              className="block text-center text-[13px] underline underline-offset-4"
            >
              View full cart
            </Link>
          </div>
        )
      }
    >
      {lines.length === 0 ? (
        <div className="flex h-full flex-col items-center justify-center px-8 py-16 text-center">
          <ShoppingBag className="h-10 w-10 text-muted" strokeWidth={1.25} aria-hidden />
          <p className="mt-4 font-serif text-2xl">Your cart is empty</p>
          <p className="mt-2 text-sm text-muted">Find something you love and it will wait for you here.</p>
          <ButtonLink href="/collections/all" onClick={closeCart} className="mt-6">
            Continue shopping
          </ButtonLink>
        </div>
      ) : (
        <div className="px-5 py-4">
          <FreeDeliveryBar totals={totals} />
          <ul className="divide-y divide-line">
            {lines.map((l) => (
              <CartLineItem key={l.id} line={l} onNavigate={closeCart} />
            ))}
          </ul>

          {suggestions.length > 0 && (
            <section aria-labelledby="cart-look" className="mt-4 border-t border-line pt-5">
              <h3 id="cart-look" className="eyebrow mb-3">
                Complete the look
              </h3>
              <ul className="space-y-3">
                {suggestions.map((p) => (
                  <li key={p.handle}>
                    <Link
                      href={`/products/${p.handle}`}
                      onClick={closeCart}
                      className="flex items-center gap-4 hover:bg-surface"
                    >
                      <div className="w-16 shrink-0 bg-surface">
                        <Img
                          src={p.images[0]}
                          alt=""
                          sizes="64px"
                          className="aspect-product w-full object-cover object-product"
                        />
                      </div>
                      <div>
                        <p className="text-[13px] font-medium uppercase tracking-brand">{p.title}</p>
                        <Price price={p.price} compareAt={p.compareAtPrice} size="sm" />
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </Drawer>
  )
}
