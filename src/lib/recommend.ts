import { hasBadge, isSoldOut } from './product'
import type { Product } from './types'

const bySortOrder = (a: Product, b: Product) => a.sortOrder - b.sortOrder || a.id - b.id

/** "You may also like": same category first (closest style/fabric first), then topped up so it is never empty. */
export function relatedProducts(products: Product[], current: Product, n = 4): Product[] {
  const others = products.filter((p) => p.handle !== current.handle && !isSoldOut(p))
  const score = (p: Product) =>
    (p.category === current.category ? 4 : 0) +
    (p.fabric === current.fabric ? 2 : 0) +
    (p.style === current.style ? 1 : 0)
  return others.sort((a, b) => score(b) - score(a) || bySortOrder(a, b)).slice(0, n)
}

/**
 * "Complete the look": pieces from a different category than the anchor, co-ord sets first.
 * `exclude` is a list of handles to leave out (e.g. what is already in the cart).
 */
export function completeTheLook(
  products: Product[],
  anchor: Product | null,
  exclude: string[] = [],
  n = 2,
): Product[] {
  const skip = new Set(exclude)
  if (anchor) skip.add(anchor.handle)
  const pool = products.filter((p) => !skip.has(p.handle) && !isSoldOut(p))
  const score = (p: Product) =>
    (p.category === 'Co-ord Sets' && anchor?.category !== 'Co-ord Sets' ? 3 : 0) +
    (p.featured ? 2 : 0) +
    (hasBadge(p, 'Best Seller') ? 1 : 0) +
    (anchor && p.category !== anchor.category ? 1 : 0)
  return pool.sort((a, b) => score(b) - score(a) || bySortOrder(a, b)).slice(0, n)
}
