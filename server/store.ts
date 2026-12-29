import { forwardToAppsScript } from './appsScriptRelay.js'
import { appsScriptUrl } from './config.js'
import { buildPurchase, isCapiConfigured, sendToMeta } from './metaCapi.js'

/**
 * A change in the Sheet must show at once. Vercel keeps the catalogue for only 10 seconds, so that many visitors at the
 * same moment are one question to Google. After a minute without visitors nothing old is shown at all.
 */
const CATALOG_CACHE = 'public, max-age=0, s-maxage=10, stale-while-revalidate=50'

/**
 * The only door between the website and the Google Sheet. The browser talks to /api/store; the real Apps Script
 * address is read here on the server and never reaches the browser.
 *
 * `later` keeps the server awake for work that the customer does not have to wait for.
 */
export async function handleStore(req: Request, later: (work: Promise<void>) => void): Promise<Response> {
  if (req.method === 'POST' && isCapiConfigured()) {
    const sent = req.clone()
    const res = await forwardToAppsScript(req, appsScriptUrl())
    // Meta can neither slow down nor break an order: the customer gets the answer first
    if (res.ok) later(reportPurchase(sent, res.clone()))
    return res
  }
  const res = await forwardToAppsScript(req, appsScriptUrl())
  if (req.method === 'GET' && isCatalogRequest(req) && res.ok) {
    const text = await res.text()
    const complete = /^\s*\{\s*"ok"\s*:\s*true/.test(text) // an error must not be kept
    return new Response(text, {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': complete ? CATALOG_CACHE : 'no-store',
      },
    })
  }
  return res
}

const isCatalogRequest = (req: Request) =>
  (new URL(req.url).searchParams.get('action') ?? 'catalog').toLowerCase() === 'catalog'

async function reportPurchase(sent: Request, answer: Response): Promise<void> {
  try {
    const event = buildPurchase(sent, await sent.clone().json(), await answer.json())
    if (event) await sendToMeta(event)
  } catch (err) {
    console.error('[meta-capi] skipped', err instanceof Error ? err.name : 'error')
  }
}
