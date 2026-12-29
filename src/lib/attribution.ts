/**
 * Which ad brought the visitor: the utm_* values and Meta's click id from the landing address. Kept on the device and
 * sent with the order, so the Orders tab shows where each order came from. The latest ad click wins.
 */
const KEY = 'tt.attribution.v1'
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000
const UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const

export type Attribution = Partial<Record<(typeof UTM)[number] | 'fbclid' | 'landing_page', string>> & {
  /** when the visitor arrived (ms) */
  clicked_at: number
}

/** null when the address has no campaign values. */
export function parseAttribution(url: string, now: number): Attribution | null {
  const { searchParams, pathname } = new URL(url)
  const found: Attribution = { clicked_at: now }
  for (const key of UTM) {
    const value = searchParams.get(key)?.trim().slice(0, 150)
    if (value) found[key] = value
  }
  const fbclid = searchParams.get('fbclid')?.trim()
  // a shortened click id is useless to Meta, so an oversized one is left out
  if (fbclid && fbclid.length <= 500) found.fbclid = fbclid
  if (Object.keys(found).length === 1) return null
  found.landing_page = pathname.slice(0, 200)
  return found
}

export function captureAttribution() {
  try {
    const found = parseAttribution(window.location.href, Date.now())
    if (found) localStorage.setItem(KEY, JSON.stringify(found))
  } catch {
    // storage blocked: the order simply has no campaign values
  }
}

export function readAttribution(): Attribution | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Attribution | null
    return saved && Date.now() - saved.clicked_at < MAX_AGE_MS ? saved : undefined
  } catch {
    return undefined
  }
}
