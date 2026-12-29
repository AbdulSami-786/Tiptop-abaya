import { after } from 'next/server'
import { getCatalog } from '@/lib/catalog.server'
import { forwardToAppsScript } from '../../../../server/appsScriptRelay'
import { appsScriptUrl } from '../../../../server/config'
import { buildPurchase, isCapiConfigured, sendToMeta } from '../../../../server/metaCapi'

/**
 * The only door between the website and the Google Sheet. The browser talks to /api/store; the real Apps Script
 * address (APPS_SCRIPT_URL) is read here on the server and never reaches the browser.
 */
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export const GET = (req: Request) => forwardToAppsScript(req, appsScriptUrl())

export async function POST(req: Request) {
  if (!isCapiConfigured()) return forwardToAppsScript(req, appsScriptUrl())
  const sent = req.clone()
  const res = await forwardToAppsScript(req, appsScriptUrl())
  if (res.ok) {
    const answer = res.clone()
    // after the customer has the answer: Meta can neither slow down nor break an order
    after(() => reportPurchase(sent, answer))
  }
  return res
}

async function reportPurchase(sent: Request, answer: Response) {
  try {
    const response: unknown = await answer.json()
    const body: unknown = await sent.json()
    if ((body as { action?: unknown } | null)?.action !== 'order') return
    const products = new Map((await getCatalog()).products.map((p) => [p.handle, p.sku]))
    const event = buildPurchase(sent, body, response, (handle, sku) => products.get(handle) ?? sku)
    if (event) await sendToMeta(event)
  } catch (err) {
    console.error('[meta-capi] skipped', err instanceof Error ? err.name : 'error')
  }
}
