/**
 * Meta Conversions API: tells Meta about a saved order from the server, so orders are counted even when the browser
 * blocks the pixel. META_CAPI_ACCESS_TOKEN is a server-only environment variable; without it nothing is sent.
 *
 * The browser sends the same Purchase with the same event id (src/lib/pixel.ts) and Meta keeps one of the two.
 */
import { createHash } from 'node:crypto'
import { isRealOrder, purchaseEventId, toCustomData } from '../src/lib/metaEvents.js'

const GRAPH_VERSION = 'v26.0'
const TIMEOUT_MS = 5_000

type Json = Record<string, unknown>
const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {})
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const sha256 = (v: string) => createHash('sha256').update(v).digest('hex')

function cookie(req: Request, name: string): string {
  const match = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(req.headers.get('cookie') ?? '')
  return match?.[1] ?? ''
}

/** Meta's click cookie, or the same value rebuilt from the saved click when the browser blocked the pixel. */
function clickId(req: Request, attribution: Json): string {
  const fromCookie = cookie(req, '_fbc')
  if (fromCookie) return fromCookie
  const fbclid = str(attribution.fbclid)
  const at = Number(attribution.clicked_at)
  return fbclid && fbclid.length <= 500 && at > 0 ? `fb.1.${Math.floor(at)}.${fbclid}` : ''
}

/** variant SKU → product SKU (the Content ID in the Meta catalogue), as the website sent it with the order. */
function contentIds(body: Json): Map<string, string> {
  const items = Array.isArray(body.items) ? body.items.map(obj) : []
  return new Map(
    items
      .map((i) => [str(i.variant_sku), str(i.product_sku)] as const)
      .filter(([, id]) => /^[\w.-]{1,60}$/.test(id)),
  )
}

/** The Purchase event for an answer from Code.gs, or null when there is nothing to report. */
export function buildPurchase(
  req: Request,
  requestBody: unknown,
  response: unknown,
  now = Date.now(),
): Json | null {
  const body = obj(requestBody)
  const res = obj(response)
  // a repeated submit gets the first order back: it was reported then, and Meta does not merge two server events
  if (str(body.action).toLowerCase() !== 'order' || res.ok !== true || res.replayed === true) return null
  const items = Array.isArray(res.items) ? res.items.map(obj) : []
  const order = { orderId: str(res.order_id), total: Number(res.total) || 0, items }
  if (!isRealOrder(order)) return null

  const productSku = contentIds(body)
  const customer = obj(body.customer)
  const email = str(customer.email).toLowerCase()
  const phone = str(res.phone).replace(/\D/g, '') // Code.gs returns 923XXXXXXXXX: country code, no plus sign
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0]!.trim()
  const fbp = cookie(req, '_fbp')
  const fbc = clickId(req, obj(body.attribution))

  return {
    event_name: 'Purchase',
    event_time: Math.floor(now / 1000),
    event_id: purchaseEventId(order.orderId),
    action_source: 'website',
    event_source_url: req.headers.get('referer') ?? new URL('/checkout', req.url).toString(),
    user_data: {
      ...(email && { em: [sha256(email)] }),
      ...(phone && { ph: [sha256(phone)] }),
      ...(ip && { client_ip_address: ip }),
      client_user_agent: req.headers.get('user-agent') ?? '',
      ...(fbp && { fbp }),
      ...(fbc && { fbc }),
    },
    custom_data: {
      ...toCustomData(
        items.map((i) => ({
          id: productSku.get(str(i.sku)) ?? str(i.sku),
          qty: Number(i.qty) || 1,
          unitPrice: Number(i.unit_price) || 0,
        })),
        order.total,
      ),
      order_id: order.orderId,
    },
  }
}

export const isCapiConfigured = (): boolean =>
  /^\d+$/.test((process.env.NEXT_PUBLIC_META_PIXEL_ID ?? '').trim()) &&
  !!process.env.META_CAPI_ACCESS_TOKEN?.trim()

/** Never throws: the order is already saved, whatever Meta answers. */
export async function sendToMeta(event: Json): Promise<void> {
  if (!isCapiConfigured()) return
  const testCode = process.env.META_TEST_EVENT_CODE?.trim()
  try {
    const res = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${process.env.NEXT_PUBLIC_META_PIXEL_ID!.trim()}/events`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // the token goes in the body, so it cannot end up in an address or a log
        body: JSON.stringify({
          data: [event],
          access_token: process.env.META_CAPI_ACCESS_TOKEN!.trim(),
          ...(testCode && { test_event_code: testCode }),
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    )
    if (!res.ok) {
      const error = obj(obj(await res.json().catch(() => null)).error)
      console.error('[meta-capi] refused', res.status, error.code, error.error_subcode, error.fbtrace_id)
    }
  } catch (err) {
    console.error('[meta-capi] could not send', err instanceof Error ? err.name : 'error')
  }
}
