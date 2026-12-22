import { useCallback } from 'react'
import { imagesForColor, variantFor } from '@/lib/product'
import type { Product } from '@/lib/types'
import { useCart } from '@/store/cart'
import { useUi } from '@/store/ui'

interface Options {
  qty?: number
  hijab?: boolean
  /** open the cart drawer afterwards (default true) */
  openDrawer?: boolean
}

/** Adds one colour × size of a product to the cart. Returns false if that variant does not exist. */
export function useAddToCart() {
  const add = useCart((s) => s.add)
  const openCart = useUi((s) => s.openCart)
  return useCallback(
    (product: Product, color: string, size: string, opts: Options = {}): boolean => {
      const variant = variantFor(product, color, size)
      if (!variant) return false
      add({
        handle: product.handle,
        sku: variant.sku,
        title: product.title,
        color,
        size,
        image: imagesForColor(product, color)[0] ?? product.images[0] ?? '',
        price: product.price,
        hijab: !!opts.hijab,
        qty: opts.qty,
      })
      if (opts.openDrawer !== false) openCart()
      return true
    },
    [add, openCart],
  )
}
