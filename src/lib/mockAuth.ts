/**
 * Development-only stand-in for the accounts and chat part of the Apps Script API.
 * Used when `npm run dev` runs without NEXT_PUBLIC_API_URL (and by the end-to-end tests), so nothing touches a real Sheet.
 * It is loaded with a dynamic import and is never used in a production build.
 * Data lives in localStorage; the "password hash" is NOT secure, it only exists to make the forms testable.
 */
import { ADVANCE_PENDING, needsAdvance } from './advance'
import { ApiError } from './api'
import type { AccountOrder, AccountUser, ChatMessage, OrderRequest } from './api'
import { calculateTotals } from './pricing'
import { readSettings } from './settings'
import { snapshotCatalog } from './snapshot'
import type { OrderLineError, OrderResult, OrderResultItem } from './types'

interface MockUser extends AccountUser {
  pw: string
}
interface Db {
  users: MockUser[]
  orders: (AccountOrder & { userId: string })[]
  chats: (ChatMessage & { userId: string; read: boolean })[]
}

const KEY = 'tt.mock.db'
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

function load(): Db {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return JSON.parse(raw) as Db
  } catch {
    /* start fresh */
  }
  return { users: [], orders: [], chats: [] }
}
const save = (db: Db) => localStorage.setItem(KEY, JSON.stringify(db))
const pub = ({ pw, ...u }: MockUser): AccountUser => {
  void pw
  return u
}
const tokenFor = (u: MockUser) => `mock.${u.id}.${u.pw.length}`

function who(db: Db, token: string): MockUser {
  const u = db.users.find((x) => token === tokenFor(x))
  if (!u) throw new ApiError('Please log in again.', [], 'auth')
  return u
}

export async function signup(input: {
  name: string
  email: string
  phone: string
  password: string
}): Promise<{ token: string; user: AccountUser }> {
  await sleep(300)
  const db = load()
  const email = input.email.trim().toLowerCase()
  if (db.users.some((u) => u.email === email))
    throw new ApiError('An account with this email already exists. Please log in.', [], 'exists')
  const u: MockUser = {
    id: `U${Date.now().toString(36)}`,
    name: input.name.trim(),
    email,
    phone: input.phone.trim(),
    city: '',
    address: '',
    pw: input.password,
  }
  db.users.push(u)
  save(db)
  return { token: tokenFor(u), user: pub(u) }
}

export async function login(email: string, password: string): Promise<{ token: string; user: AccountUser }> {
  await sleep(300)
  const u = load().users.find((x) => x.email === email.trim().toLowerCase())
  if (!u || u.pw !== password) throw new ApiError('Incorrect email or password.', [], 'bad_login')
  return { token: tokenFor(u), user: pub(u) }
}

export async function me(token: string): Promise<AccountUser> {
  return pub(who(load(), token))
}

export async function update(
  token: string,
  p: { name: string; phone: string; city: string; address: string },
): Promise<AccountUser> {
  await sleep(200)
  const db = load()
  const u = who(db, token)
  Object.assign(u, p)
  save(db)
  return pub(u)
}

export async function changePassword(token: string, current: string, next: string): Promise<string> {
  await sleep(200)
  const db = load()
  const u = who(db, token)
  if (u.pw !== current) throw new ApiError('Your current password is not correct.', [], 'validation')
  if (next.length < 8) throw new ApiError('Your password needs at least 8 characters.', [], 'validation')
  u.pw = next
  save(db)
  return tokenFor(u)
}

export async function orders(token: string): Promise<AccountOrder[]> {
  const db = load()
  const u = who(db, token)
  return db.orders.filter((o) => o.userId === u.id).map(({ userId, ...o }) => (void userId, o))
}

/** Called by the simulated checkout so a demo order shows up in "My orders". */
export function recordOrder(token: string | undefined, order: OrderResult): void {
  if (!token) return
  const db = load()
  const u = db.users.find((x) => token === tokenFor(x))
  if (!u) return
  db.orders.unshift({
    userId: u.id,
    orderId: order.orderId,
    createdAt: order.createdAt,
    status: 'New',
    trackingNumber: '',
    city: order.city,
    total: order.total,
    paymentMethod: order.paymentMethod,
    items: order.items.map((i) => ({
      title: i.title,
      color: i.color,
      size: i.size,
      qty: i.qty,
      handle: i.handle,
    })),
  })
  save(db)
}

export async function chatList(token: string): Promise<ChatMessage[]> {
  const db = load()
  const u = who(db, token)
  const mine = db.chats.filter((m) => m.userId === u.id)
  mine.forEach((m) => {
    if (m.sender === 'store') m.read = true
  })
  save(db)
  return mine.map(({ userId, read, ...m }) => (void userId, void read, m))
}

export async function chatSend(token: string, text: string): Promise<ChatMessage> {
  await sleep(150)
  const db = load()
  const u = who(db, token)
  const t = text.trim()
  if (!t) throw new ApiError('Please type a message.', [], 'validation')
  if (t.length > 1000)
    throw new ApiError('That message is too long (up to 1000 characters).', [], 'validation')
  const now = new Date()
  const msg = { id: `M${now.getTime()}`, sender: 'customer' as const, text: t, createdAt: now.toISOString() }
  db.chats.push({ ...msg, userId: u.id, read: true })
  // the demo "store" answers, so both sides of the chat can be seen while developing
  db.chats.push({
    id: `M${now.getTime()}r`,
    sender: 'store',
    text: 'Thanks for your message! (demo reply. In the live store you answer from your Google Sheet.)',
    createdAt: new Date(now.getTime() + 1000).toISOString(),
    userId: u.id,
    read: false,
  })
  save(db)
  return msg
}

export async function chatUnread(token: string): Promise<number> {
  const db = load()
  const u = who(db, token)
  return db.chats.filter((m) => m.userId === u.id && m.sender === 'store' && !m.read).length
}

// ---------- simulated checkout ----------
async function simulateOrder(req: OrderRequest): Promise<OrderResult> {
  await sleep(700)
  // set by e2e/pixel.spec.ts
  if ((window as { __failOrder?: boolean }).__failOrder) throw new ApiError('Simulated failure')
  if (needsAdvance(req.customer.city) && !(req.advance?.confirmed && req.advance.screenshot.data))
    throw new ApiError(
      'Orders outside Karachi need a Rs 500 advance payment. Please upload your payment screenshot (JPG or PNG).',
      [],
      'advance_required',
    )
  const cat = snapshotCatalog.catalog
  const s = readSettings(cat.settings)
  const lines: OrderResultItem[] = []
  const errors: OrderLineError[] = []
  for (const item of req.items) {
    const product = cat.products.find((p) => p.variants.some((v) => v.sku === item.sku))
    const variant = product?.variants.find((v) => v.sku === item.sku)
    if (!product || !variant) {
      errors.push({ sku: item.sku, message: 'This item is no longer available.' })
      continue
    }
    if (!variant.allowBackorder && variant.stock < item.qty) {
      errors.push({
        sku: item.sku,
        message: `Only ${variant.stock} left in size ${variant.size}.`,
        available: variant.stock,
      })
      continue
    }
    const unit = product.price + (item.hijab ? s.pricing.hijabAddonPrice : 0)
    lines.push({
      sku: item.sku,
      handle: product.handle,
      title: product.title,
      color: variant.color,
      size: variant.size,
      qty: item.qty,
      hijab: item.hijab,
      unitPrice: unit,
      lineTotal: unit * item.qty,
    })
  }
  if (errors.length) throw new ApiError('Some items in your cart need attention.', errors, 'line_errors')
  const totals = calculateTotals(
    lines.map((l) => ({ unitPrice: l.unitPrice, qty: l.qty })),
    s.pricing,
    req.paymentMethod,
    req.customer.city,
  )
  const d = new Date()
  const stamp = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
  return {
    orderId: `TT-${stamp}-DEMO`,
    total: totals.total,
    subtotal: totals.subtotal,
    deliveryFee: totals.deliveryFee,
    codFee: totals.codFee,
    advanceAmount: totals.advanceAmount,
    balanceDue: totals.balanceDue,
    paymentStatus: totals.advanceAmount ? ADVANCE_PENDING : 'No Advance Required',
    eta: '4-6 working days',
    paymentMethod: req.paymentMethod,
    items: lines,
    customerName: req.customer.name,
    phone: req.customer.phone,
    city: req.customer.city,
    createdAt: d.toISOString(),
  }
}

/** The simulated order: validated against the sample catalogue, and saved to the customer's account if logged in. */
export async function placeOrder(req: OrderRequest): Promise<OrderResult> {
  const order = await simulateOrder(req)
  recordOrder(req.token, order)
  return order
}
