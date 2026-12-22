import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { persistOptions } from './storage'

export const MAX_QTY = 5

export interface CartLine {
  /** variant SKU, plus ":h" when the matching-hijab add-on is selected */
  id: string
  handle: string
  /** variant SKU (colour × size), as in the Inventory tab */
  sku: string
  title: string
  color: string
  size: string
  image: string
  /** price when added: only a fallback while the live catalogue loads; checkout always uses live prices */
  price: number
  qty: number
  hijab: boolean
}

export type NewCartLine = Omit<CartLine, 'id' | 'qty'> & { qty?: number }

interface CartState {
  lines: CartLine[]
  add: (line: NewCartLine) => void
  setQty: (id: string, qty: number) => void
  remove: (id: string) => void
  removeBySku: (sku: string) => void
  toggleHijab: (id: string) => void
  clear: () => void
}

const lineId = (sku: string, hijab: boolean) => (hijab ? `${sku}:h` : sku)
const clampQty = (n: number) => Math.min(MAX_QTY, Math.max(1, Math.floor(n) || 1))

export const useCart = create<CartState>()(
  persist(
    (set) => ({
      lines: [],
      add: (line) =>
        set((s) => {
          const id = lineId(line.sku, line.hijab)
          const qty = clampQty(line.qty ?? 1)
          const existing = s.lines.find((l) => l.id === id)
          if (existing) {
            return { lines: s.lines.map((l) => (l.id === id ? { ...l, qty: clampQty(l.qty + qty) } : l)) }
          }
          return { lines: [...s.lines, { ...line, id, qty }] }
        }),
      setQty: (id, qty) =>
        set((s) => ({ lines: s.lines.map((l) => (l.id === id ? { ...l, qty: clampQty(qty) } : l)) })),
      remove: (id) => set((s) => ({ lines: s.lines.filter((l) => l.id !== id) })),
      removeBySku: (sku) => set((s) => ({ lines: s.lines.filter((l) => l.sku !== sku) })),
      toggleHijab: (id) =>
        set((s) => {
          const line = s.lines.find((l) => l.id === id)
          if (!line) return s
          const hijab = !line.hijab
          const newId = lineId(line.sku, hijab)
          const clash = s.lines.find((l) => l.id === newId)
          if (clash) {
            return {
              lines: s.lines
                .filter((l) => l.id !== id)
                .map((l) => (l.id === newId ? { ...l, qty: clampQty(l.qty + line.qty) } : l)),
            }
          }
          return { lines: s.lines.map((l) => (l.id === id ? { ...l, id: newId, hijab } : l)) }
        }),
      clear: () => set({ lines: [] }),
    }),
    persistOptions('tt.cart.v1'),
  ),
)

export const selectCartCount = (s: CartState) => s.lines.reduce((n, l) => n + l.qty, 0)
