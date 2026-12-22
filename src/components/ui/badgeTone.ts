export type Tone = 'sale' | 'new' | 'neutral' | 'gold' | 'ok' | 'dark'

/** Picks a colour for a free-text badge from the Sheet ("New", "Best Seller", "Winter" …). */
export function badgeTone(label: string): Tone {
  const l = label.toLowerCase()
  if (l.includes('sale') || l.includes('%')) return 'sale'
  if (l === 'new') return 'new'
  if (l.includes('best')) return 'gold'
  return 'dark'
}
