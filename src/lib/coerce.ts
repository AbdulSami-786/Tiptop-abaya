/** Coercion helpers (Sheets give us strings, numbers and booleans). No dependencies, so they are safe to load on every page. */
export const toStr = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim())

export function toNum(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined
  const s = toStr(v).replace(/[,\s]/g, '')
  if (!s) return undefined
  const n = Number(s)
  return Number.isFinite(n) ? n : undefined
}

export function toBool(v: unknown, dflt = false): boolean {
  if (typeof v === 'boolean') return v
  const s = toStr(v).toLowerCase()
  if (!s) return dflt
  return ['true', '1', 'yes', 'y', 'checked'].includes(s)
}

export function toList(v: unknown, sep: string | RegExp = ','): string[] {
  const parts = Array.isArray(v) ? v.map(toStr) : toStr(v).split(sep)
  return parts.map((s) => s.trim()).filter(Boolean)
}
