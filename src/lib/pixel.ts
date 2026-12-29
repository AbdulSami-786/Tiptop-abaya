/**
 * Meta Pixel. This is the only place that loads it. Without NEXT_PUBLIC_META_PIXEL_ID nothing is loaded or sent.
 * Tracking must never break the shop, so no function here throws.
 */
import { purchaseEventId, isRealOrder, toCustomData, type MetaLine } from './metaEvents'
import type { OrderResult } from './types'

const PIXEL_ID = (process.env.NEXT_PUBLIC_META_PIXEL_ID ?? '').trim()
const SENT_KEY = 'tt.purchases.v1'

interface Fbq {
  (...args: unknown[]): void
  callMethod?: (...args: unknown[]) => void
  queue: unknown[][]
  push: Fbq
  loaded: boolean
  version: string
  disablePushState: boolean
}
type PixelWindow = Window & { fbq?: Fbq; _fbq?: Fbq }

/** Meta's standard loader: calls wait in a queue until fbevents.js has arrived. */
function getFbq(): Fbq | null {
  if (typeof window === 'undefined' || !/^\d+$/.test(PIXEL_ID)) return null
  const w = window as PixelWindow
  if (w.fbq) return w.fbq
  const fbq = ((...args: unknown[]) => {
    if (fbq.callMethod) fbq.callMethod(...args)
    else fbq.queue.push(args)
  }) as Fbq
  fbq.queue = []
  fbq.push = fbq
  fbq.loaded = true
  fbq.version = '2.0'
  // Meta would send its own PageView on every route change, next to the one from MetaPixel.tsx
  fbq.disablePushState = true
  w.fbq = fbq
  w._fbq ??= fbq
  const script = document.createElement('script')
  script.async = true
  script.src = 'https://connect.facebook.net/en_US/fbevents.js'
  document.head.appendChild(script)
  fbq('init', PIXEL_ID)
  return fbq
}

/**
 * Every event carries its own id. "Conversions API with Meta" (Events Manager) sends each browser event a second time from
 * Meta's server, and the id is how Meta sees that both are the same one.
 */
const newId = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`

function track(event: string, data?: object, eventID?: string) {
  try {
    getFbq()?.('track', event, data ?? {}, { eventID: eventID ?? newId() })
  } catch {
    // ignore: an ad blocker or a broken script must not affect the page
  }
}

export const trackPageView = () => track('PageView')

export const trackViewContent = (p: { sku: string; title: string; price: number }) =>
  track('ViewContent', {
    ...toCustomData([{ id: p.sku, qty: 1, unitPrice: p.price }]),
    content_name: p.title,
  })

export const trackAddToCart = (title: string, line: MetaLine) =>
  track('AddToCart', { ...toCustomData([line]), content_name: title })

export const trackSearch = (query: string, results: { sku: string }[]) =>
  track('Search', {
    search_string: query.slice(0, 100),
    content_type: 'product',
    content_ids: results.slice(0, 10).map((p) => p.sku),
    currency: 'PKR',
  })

export const trackInitiateCheckout = (lines: MetaLine[], value: number) =>
  track('InitiateCheckout', toCustomData(lines, value))

export const trackAddPaymentInfo = (lines: MetaLine[], value: number) =>
  track('AddPaymentInfo', toCustomData(lines, value))

/** Remembers the order on this device. False when its Purchase was already sent. */
function firstTime(orderId: string): boolean {
  try {
    const sent = JSON.parse(localStorage.getItem(SENT_KEY) ?? '[]') as string[]
    if (sent.includes(orderId)) return false
    localStorage.setItem(SENT_KEY, JSON.stringify([...sent, orderId].slice(-20)))
  } catch {
    // storage blocked: Meta still recognises a repeat by its event id
  }
  return true
}

/** Call only with an order that the server has saved. */
export function trackPurchase(order: OrderResult, contentId: (handle: string, sku: string) => string) {
  if (!isRealOrder(order) || !firstTime(order.orderId)) return
  const lines = order.items.map((i) => ({
    id: contentId(i.handle, i.sku),
    qty: i.qty,
    unitPrice: i.unitPrice,
  }))
  track(
    'Purchase',
    { ...toCustomData(lines, order.total), order_id: order.orderId },
    purchaseEventId(order.orderId),
  )
}
