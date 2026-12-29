import type { ProductDetails, Variant } from '@/lib/types'

let n = 0

export function variant(over: Partial<Variant> = {}): Variant {
  n += 1
  return { sku: `SKU-${n}`, color: 'Black', size: '54', stock: 5, allowBackorder: false, ...over }
}

/** A product with sensible defaults; pass only what a test cares about. */
export function product(over: Partial<ProductDetails> = {}): ProductDetails {
  n += 1
  return {
    id: n,
    handle: `product-${n}`,
    title: `Product ${n}`,
    sku: `TT-${n}`,
    category: 'Everyday',
    style: 'classic',
    fabric: 'Nida',
    colors: [{ name: 'Black', hex: '#111111' }],
    sizes: ['52', '54'],
    price: 5000,
    compareAtPrice: null,
    stockStatus: 'ready_to_ship',
    deliveryNote: '',
    badges: [],
    description: '',
    details: [],
    care: [],
    images: ['/products/images/x-1.jpg'],
    featured: false,
    sortOrder: n,
    modelNote: '',
    variants: [variant({ size: '52' }), variant({ size: '54' })],
    ...over,
  }
}
