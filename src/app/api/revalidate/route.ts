import { createHash, timingSafeEqual } from 'node:crypto'
import { revalidateTag } from 'next/cache'

/**
 * Called by Apps Script (apps-script/SiteRevalidate.gs) only when the catalogue in the Sheet has really changed:
 * a price, stock, product, review, banner or setting. It marks the cached catalogue as stale, and each page is rebuilt
 * the next time someone opens it (pages nobody visits are not rebuilt).
 *
 * Needs the REVALIDATE_SECRET environment variable in Vercel, with the same value as the Apps Script property.
 * Without it this endpoint refuses every call.
 */
export const dynamic = 'force-dynamic'

const reply = (status: number, body: Record<string, unknown>) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/** Compares hashes, so neither the length nor the content of the secret leaks through timing. */
function sameSecret(given: string, expected: string): boolean {
  const a = createHash('sha256').update(given).digest()
  const b = createHash('sha256').update(expected).digest()
  return timingSafeEqual(a, b)
}

export async function POST(req: Request) {
  const expected = process.env.REVALIDATE_SECRET?.trim()
  if (!expected || expected.length < 16) return reply(503, { ok: false, error: 'not_configured' })

  const given = req.headers.get('x-revalidate-secret')?.trim() ?? ''
  if (!sameSecret(given, expected)) return reply(401, { ok: false, error: 'unauthorized' })

  // 'max': visitors keep getting the current page while the fresh one is built in the background (as with the timer)
  revalidateTag('catalog', 'max')
  return reply(200, { ok: true, revalidated: 'catalog', at: new Date().toISOString() })
}
