import type { StoreCatalog } from './types'
import { uniqueSorted } from './product'

export interface NavItem {
  handle: string
  label: string
  href: string
  mega?: boolean
  sale?: boolean
}

/** Order and labels of the main menu. A collection is shown only if it exists in the Collections tab. */
const NAV_PLAN: { handle: string; label: string; mega?: boolean; sale?: boolean }[] = [
  { handle: 'new-in', label: 'New In' },
  { handle: 'all', label: 'Abayas', mega: true },
  { handle: 'occasion', label: 'Occasion Wear' },
  { handle: 'everyday-office', label: 'Everyday & Office' },
  { handle: 'umrah-prayer', label: 'Umrah & Prayer' },
  { handle: 'sale', label: 'Sale', sale: true },
]

export function buildNav(catalog: StoreCatalog): NavItem[] {
  const byHandle = new Map(catalog.collections.map((c) => [c.handle, c]))
  const items: NavItem[] = []
  for (const n of NAV_PLAN) {
    const c = byHandle.get(n.handle)
    if (n.handle !== 'all' && !c) continue
    items.push({
      handle: n.handle,
      label: c?.title ?? n.label,
      href: `/collections/${n.handle}`,
      mega: n.mega,
      sale: n.sale,
    })
  }
  return items
}

export interface MegaMenuData {
  styles: { label: string; href: string }[]
  fabrics: { label: string; href: string }[]
  colors: { label: string; href: string; hex: string }[]
}

const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase())

/** "By style / By fabric / By colour" built from what is actually in the catalogue. */
export function buildMegaMenu(catalog: StoreCatalog): MegaMenuData {
  const q = (key: string, value: string) => `/collections/all?${key}=${encodeURIComponent(value)}`
  const adults = catalog.products
  const hex = new Map<string, string>()
  for (const p of adults) for (const c of p.colors) if (!hex.has(c.name)) hex.set(c.name, c.hex)
  return {
    styles: uniqueSorted(adults.map((p) => p.style)).map((s) => ({
      label: titleCase(s),
      href: q('style', s),
    })),
    fabrics: uniqueSorted(adults.map((p) => p.fabric)).map((s) => ({ label: s, href: q('fabric', s) })),
    colors: uniqueSorted(adults.flatMap((p) => p.colors.map((c) => c.name))).map((name) => ({
      label: name,
      href: q('color', name),
      hex: hex.get(name) ?? '#cccccc',
    })),
  }
}
