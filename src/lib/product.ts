import type { Product, Variant } from './types'

export const colorSlug = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

/** A variant can be bought when it has stock, or when back-orders are allowed (made-to-order). */
export const isVariantAvailable = (v: Variant): boolean => v.allowBackorder || v.stock > 0

export function variantFor(p: Product, color: string, size: string): Variant | undefined {
  return p.variants.find((v) => v.color === color && v.size === size)
}

export const isMadeToOrder = (p: Product): boolean => p.stockStatus === 'made_to_order'

/** Without any inventory rows the server cannot take an order, so treat the product as sold out. */
export const isSoldOut = (p: Product): boolean => !p.variants.some(isVariantAvailable)

/** Units on the shelf (ignores back-order variants). */
const totalStock = (p: Product): number =>
  p.variants.reduce((sum, v) => sum + (v.allowBackorder ? 0 : v.stock), 0)

export const isLowStock = (p: Product): boolean => !isMadeToOrder(p) && !isSoldOut(p) && totalStock(p) <= 3

export function discountPercent(p: Product): number {
  if (!p.compareAtPrice || p.compareAtPrice <= p.price) return 0
  return Math.round(((p.compareAtPrice - p.price) / p.compareAtPrice) * 100)
}

export const savings = (p: Product): number =>
  p.compareAtPrice && p.compareAtPrice > p.price ? p.compareAtPrice - p.price : 0

/** Photos for a colour (file names contain `-{colour-slug}-`); falls back to every photo. */
export function imagesForColor(p: Product, color?: string): string[] {
  if (!color) return p.images
  const key = `-${colorSlug(color)}-`
  const matches = p.images.filter((src) => src.toLowerCase().includes(key))
  return matches.length ? matches : p.images
}

export function sizesAvailableFor(p: Product, color: string): Set<string> {
  return new Set(p.variants.filter((v) => v.color === color && isVariantAvailable(v)).map((v) => v.size))
}

export function isColorAvailable(p: Product, color: string): boolean {
  return p.variants.some((v) => v.color === color && isVariantAvailable(v))
}

/** First colour that can actually be bought (so the page never opens on a sold-out swatch if avoidable). */
export function defaultColor(p: Product): string {
  return p.colors.find((c) => isColorAvailable(p, c.name))?.name ?? p.colors[0]?.name ?? ''
}

/** "Only 2 left in size 56" when a size is running low, else null. */
export function lowStockMessage(p: Product, color: string, size: string): string | null {
  const v = variantFor(p, color, size)
  if (!v || v.allowBackorder || v.stock <= 0 || v.stock > 3) return null
  return `Only ${v.stock} left in size ${size}`
}

export function hasBadge(p: Product, badge: string): boolean {
  return p.badges.some((b) => b.toLowerCase() === badge.toLowerCase())
}

/** Badge that puts a product in the "New Year Sale" row on the home page. */
export const NEW_YEAR_SALE = 'New Year Sale'

/** The details list says "Scarf: free", so the paid matching hijab is not offered for this abaya. */
export const includesFreeScarf = (p: Product): boolean => p.details.some((d) => /^scarf:\s*free\b/i.test(d))

export function uniqueSorted(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b))
}

/** Sizes sort numerically when possible (52, 54 …), otherwise keep first-seen order. */
export function sortSizes(sizes: string[]): string[] {
  const unique = [...new Set(sizes)]
  const allNumeric = unique.every((s) => /^\d+$/.test(s))
  return allNumeric ? unique.sort((a, b) => Number(a) - Number(b)) : unique
}
