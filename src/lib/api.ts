/**
 * Client for the Google Apps Script web app (the store's only backend).
 *
 * POST bodies are sent as `text/plain` JSON on purpose: it is a CORS "simple request", so the browser
 * skips the preflight OPTIONS call that Apps Script cannot answer.
 */
import { API_URL, IS_DEV } from './env'
import type { Attribution } from './attribution'
import { toBool, toNum, toStr } from './coerce'
import type { Screenshot } from './screenshot'
import type {
  Catalog,
  OrderLineError,
  OrderResult,
  OrderResultItem,
  OrderStatus,
  PaymentMethod,
  TrackResult,
} from './types'

export class ApiError extends Error {
  readonly lineErrors: OrderLineError[]
  readonly code: string
  constructor(message: string, lineErrors: OrderLineError[] = [], code = 'error') {
    super(message)
    this.name = 'ApiError'
    this.lineErrors = lineErrors
    this.code = code
  }
}

type Json = Record<string, unknown>
const TIMEOUT_MS = 25_000
/** an order can carry a payment screenshot, which takes longer on a slow phone connection */
const ORDER_TIMEOUT_MS = 60_000

export const isApiConfigured = API_URL !== ''
/** In `npm run dev` without an API URL the order/track/newsletter calls are simulated locally. */
const useMock = !isApiConfigured && IS_DEV

function mapLineErrors(v: unknown): OrderLineError[] {
  if (!Array.isArray(v)) return []
  return (v as Json[]).map((e) => ({
    sku: toStr(e.sku ?? e.variant_sku),
    message: toStr(e.message),
    available: toNum(e.available),
  }))
}

async function request(
  init: { method: 'GET'; params: Record<string, string> } | { method: 'POST'; body: unknown },
  timeoutMs = TIMEOUT_MS,
): Promise<Json> {
  if (!isApiConfigured)
    throw new ApiError('The store is not connected yet. Please try again later.', [], 'not_configured')
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    let res: Response
    if (init.method === 'GET') {
      const url = `${API_URL}${API_URL.includes('?') ? '&' : '?'}${new URLSearchParams(init.params).toString()}`
      res = await fetch(url, { signal: ctrl.signal })
    } else {
      res = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(init.body),
        signal: ctrl.signal,
      })
    }
    if (!res.ok) throw new ApiError(`The store server returned an error (${res.status}). Please try again.`)
    const data = (await res.json()) as Json
    if (data.ok === false) {
      throw new ApiError(
        toStr(data.error) || 'Something went wrong. Please try again.',
        mapLineErrors(data.line_errors),
        toStr(data.code) || 'error',
      )
    }
    return data
  } catch (e) {
    if (e instanceof ApiError) throw e
    if (e instanceof DOMException && e.name === 'AbortError') {
      throw new ApiError(
        'The request took too long. Please check your connection and try again.',
        [],
        'timeout',
      )
    }
    throw new ApiError(
      'We could not reach the store. Please check your connection and try again.',
      [],
      'network',
    )
  } finally {
    clearTimeout(timer)
  }
}

// ---------- catalogue ----------
/** Today's products, prices and stock from the Sheet. */
export async function fetchLiveCatalog(): Promise<Catalog> {
  // the validation code is only downloaded here, after the page is already on screen
  const [raw, { parseCatalog }] = await Promise.all([
    request({ method: 'GET', params: { action: 'catalog' } }),
    import('./catalog'),
  ])
  return parseCatalog(raw)
}

// ---------- orders ----------
export interface OrderRequest {
  customer: {
    name: string
    phone: string
    email: string
    city: string
    address: string
    landmark: string
    notes: string
  }
  /** productSku: the product's ID in the Meta catalogue, only used for the Purchase event */
  items: { sku: string; qty: number; hijab: boolean; productSku?: string }[]
  paymentMethod: PaymentMethod
  paymentRef: string
  /** The advance payment, required for every city except Karachi. */
  advance?: { confirmed: boolean; screenshot: Screenshot }
  /** Same value when the same checkout is sent again, so a retry never creates a second order. */
  requestId: string
  /** Which ad the visitor came from, saved in the Orders tab. */
  attribution?: Attribution
  /** Honeypot: real visitors never fill this, bots do. */
  honeypot: string
  /** Login token: when given (and valid) the order is saved in the customer's account. */
  token?: string
}

function mapOrder(d: Json): OrderResult {
  const items: OrderResultItem[] = (Array.isArray(d.items) ? (d.items as Json[]) : []).map((i) => ({
    sku: toStr(i.sku ?? i.variant_sku),
    handle: toStr(i.handle),
    title: toStr(i.title),
    color: toStr(i.color),
    size: toStr(i.size),
    qty: toNum(i.qty) ?? 1,
    hijab: toBool(i.hijab),
    unitPrice: toNum(i.unit_price) ?? 0,
    lineTotal: toNum(i.line_total) ?? 0,
  }))
  return {
    orderId: toStr(d.order_id),
    total: toNum(d.total) ?? 0,
    subtotal: toNum(d.subtotal) ?? 0,
    deliveryFee: toNum(d.delivery_fee) ?? 0,
    codFee: toNum(d.cod_fee) ?? 0,
    advanceAmount: toNum(d.advance_amount) ?? 0,
    balanceDue: toNum(d.balance_due) ?? toNum(d.total) ?? 0,
    paymentStatus: toStr(d.payment_status),
    eta: toStr(d.eta),
    paymentMethod: (toStr(d.payment_method) || 'cod') as PaymentMethod,
    items,
    customerName: toStr(d.customer_name),
    phone: toStr(d.phone),
    city: toStr(d.city),
    createdAt: toStr(d.created_at) || new Date().toISOString(),
  }
}

export async function placeOrder(req: OrderRequest): Promise<OrderResult> {
  if (useMock) {
    return (await mock()).placeOrder(req)
  }
  const data = await request(
    {
      method: 'POST',
      body: {
        action: 'order',
        source: 'web',
        token: req.token ?? '',
        website: req.honeypot,
        customer: req.customer,
        items: req.items.map((i) => ({
          variant_sku: i.sku,
          qty: i.qty,
          hijab: i.hijab,
          product_sku: i.productSku,
        })),
        payment_method: req.paymentMethod,
        payment_ref: req.paymentRef,
        request_id: req.requestId,
        ...(req.attribution ? { attribution: req.attribution } : {}),
        ...(req.advance
          ? {
              advance_confirmed: req.advance.confirmed,
              advance_screenshot: { data: req.advance.screenshot.data },
            }
          : {}),
      },
    },
    ORDER_TIMEOUT_MS,
  )
  return mapOrder(data)
}

// ---------- newsletter / reviews / tracking ----------
export async function subscribeNewsletter(email: string, source: string, honeypot = ''): Promise<void> {
  if (useMock) return sleep(400)
  await request({ method: 'POST', body: { action: 'newsletter', email, source, website: honeypot } })
}

export interface ReviewRequest {
  productHandle: string
  name: string
  city: string
  rating: number
  text: string
  photoUrl: string
  honeypot: string
}

export async function submitReview(r: ReviewRequest): Promise<void> {
  if (useMock) return sleep(400)
  await request({
    method: 'POST',
    body: {
      action: 'review',
      product_handle: r.productHandle,
      name: r.name,
      city: r.city,
      rating: r.rating,
      text: r.text,
      photo_url: r.photoUrl,
      website: r.honeypot,
    },
  })
}

export async function trackOrder(orderId: string, phone: string): Promise<TrackResult> {
  if (useMock) {
    await sleep(500)
    return {
      orderId,
      status: 'Dispatched',
      createdAt: new Date().toISOString(),
      trackingNumber: 'DEMO123456',
      city: 'Lahore',
      total: 6190,
      items: [{ title: 'Noor Abaya', color: 'Black', size: '56', qty: 1 }],
    }
  }
  const d = await request({ method: 'GET', params: { action: 'track', order_id: orderId, phone } })
  return {
    orderId: toStr(d.order_id) || orderId,
    status: (toStr(d.status) || 'New') as OrderStatus,
    createdAt: toStr(d.created_at),
    trackingNumber: toStr(d.tracking_number),
    city: toStr(d.city),
    total: toNum(d.total) ?? 0,
    items: (Array.isArray(d.items) ? (d.items as Json[]) : []).map((i) => ({
      title: toStr(i.title),
      color: toStr(i.color),
      size: toStr(i.size),
      qty: toNum(i.qty) ?? 1,
    })),
  }
}

// development only: the whole simulation is left out of production builds
const mock = () =>
  process.env.NODE_ENV === 'development'
    ? import('./mockAuth')
    : Promise.reject(new ApiError('Not available.', [], 'not_configured'))

// ---------- accounts ----------
export interface AccountUser {
  id: string
  name: string
  email: string
  phone: string
  city: string
  address: string
}
export interface AccountOrder {
  orderId: string
  createdAt: string
  status: OrderStatus
  trackingNumber: string
  city: string
  total: number
  paymentMethod: string
  items: { title: string; color: string; size: string; qty: number; handle: string }[]
}
export interface ChatMessage {
  id: string
  sender: 'customer' | 'store'
  text: string
  createdAt: string
}

function mapUser(d: unknown): AccountUser {
  const u = (d ?? {}) as Json
  return {
    id: toStr(u.id),
    name: toStr(u.name),
    email: toStr(u.email),
    phone: toStr(u.phone),
    city: toStr(u.city),
    address: toStr(u.address),
  }
}

/** Every account call is a POST with the login token in the body (never in the URL, so it cannot end up in logs or history). */
export async function signup(input: {
  name: string
  email: string
  phone: string
  password: string
  honeypot?: string
}): Promise<{ token: string; user: AccountUser }> {
  if (useMock) return (await mock()).signup(input)
  const d = await request({
    method: 'POST',
    body: { action: 'signup', ...input, website: input.honeypot ?? '' },
  })
  return { token: toStr(d.token), user: mapUser(d.user) }
}

export async function login(email: string, password: string): Promise<{ token: string; user: AccountUser }> {
  if (useMock) return (await mock()).login(email, password)
  const d = await request({ method: 'POST', body: { action: 'login', email, password } })
  return { token: toStr(d.token), user: mapUser(d.user) }
}

export async function fetchMe(token: string): Promise<AccountUser> {
  if (useMock) return (await mock()).me(token)
  const d = await request({ method: 'POST', body: { action: 'me', token } })
  return mapUser(d.user)
}

export async function updateProfile(
  token: string,
  profile: { name: string; phone: string; city: string; address: string },
): Promise<AccountUser> {
  if (useMock) return (await mock()).update(token, profile)
  const d = await request({ method: 'POST', body: { action: 'update_profile', token, ...profile } })
  return mapUser(d.user)
}

export async function changePassword(token: string, current: string, next: string): Promise<string> {
  if (useMock) return (await mock()).changePassword(token, current, next)
  const d = await request({
    method: 'POST',
    body: { action: 'change_password', token, current_password: current, new_password: next },
  })
  return toStr(d.token)
}

export async function fetchMyOrders(token: string): Promise<AccountOrder[]> {
  if (useMock) return (await mock()).orders(token)
  const d = await request({ method: 'POST', body: { action: 'my_orders', token } })
  return (Array.isArray(d.orders) ? (d.orders as Json[]) : []).map((o) => ({
    orderId: toStr(o.order_id),
    createdAt: toStr(o.created_at),
    status: (toStr(o.status) || 'New') as OrderStatus,
    trackingNumber: toStr(o.tracking_number),
    city: toStr(o.city),
    total: toNum(o.total) ?? 0,
    paymentMethod: toStr(o.payment_method),
    items: (Array.isArray(o.items) ? (o.items as Json[]) : []).map((i) => ({
      title: toStr(i.title),
      color: toStr(i.color),
      size: toStr(i.size),
      qty: toNum(i.qty) ?? 1,
      handle: toStr(i.handle),
    })),
  }))
}

// ---------- chat with the store ----------
function mapMessage(m: Json): ChatMessage {
  return {
    id: toStr(m.id),
    sender: toStr(m.sender) === 'store' ? 'store' : 'customer',
    text: toStr(m.text),
    createdAt: toStr(m.created_at),
  }
}

export async function chatList(token: string): Promise<ChatMessage[]> {
  if (useMock) return (await mock()).chatList(token)
  const d = await request({ method: 'POST', body: { action: 'chat_list', token } })
  return (Array.isArray(d.messages) ? (d.messages as Json[]) : []).map(mapMessage)
}

export async function chatSend(token: string, text: string): Promise<ChatMessage> {
  if (useMock) return (await mock()).chatSend(token, text)
  const d = await request({ method: 'POST', body: { action: 'chat_send', token, text } })
  return mapMessage((d.message ?? {}) as Json)
}

export async function chatUnread(token: string): Promise<number> {
  if (useMock) return (await mock()).chatUnread(token)
  const d = await request({ method: 'POST', body: { action: 'chat_unread', token } })
  return toNum(d.unread) ?? 0
}

// ---------- local simulation (development only) ----------
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
