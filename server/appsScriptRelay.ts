/**
 * Server-side relay between the website and the Google Apps Script web app.
 *
 * The real Apps Script address lives ONLY in the server environment variable APPS_SCRIPT_URL (Vercel / Netlify
 * settings, or .env for local development). The browser talks to `/api/store` and never sees that address,
 * so it is not part of any JavaScript file the visitor downloads.
 *
 * This is not an open relay: only the known actions are forwarded, bodies are size-limited,
 * and the target is fixed. Everything else is refused here before Google is contacted.
 */

const GET_ACTIONS = new Set(['catalog', 'track', 'ping'])
const POST_ACTIONS = new Set([
  'order',
  'newsletter',
  'review',
  'signup',
  'login',
  'me',
  'update_profile',
  'change_password',
  'my_orders',
  'chat_list',
  'chat_send',
  'chat_unread',
])
const MAX_BODY_CHARS = 20_000
/** the payment screenshot inside an order (base64) is counted separately */
const MAX_SCREENSHOT_CHARS = 2_000_000
const TIMEOUT_MS = 28_000
/** an order can wait for others and uploads a picture; giving up early shows an error for an order that was saved */
const ORDER_TIMEOUT_MS = 50_000

const json = (status: number, error: string, code: string): Response =>
  new Response(JSON.stringify({ ok: false, error, code }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })

/** Accepts only a real https Apps Script address, so a wrong setting can never point the relay elsewhere. */
export function isAppsScriptUrl(value: string | undefined): value is string {
  if (!value) return false
  try {
    const u = new URL(value.trim())
    return u.protocol === 'https:' && u.hostname === 'script.google.com'
  } catch {
    return false
  }
}

export async function forwardToAppsScript(req: Request, target: string | undefined): Promise<Response> {
  if (!isAppsScriptUrl(target)) {
    return json(503, 'The store is not connected yet. Please try again later.', 'not_configured')
  }
  const base = target.trim()

  let init: RequestInit
  let timeout = TIMEOUT_MS
  let url = base
  if (req.method === 'GET') {
    const params = new URL(req.url).searchParams
    const action = (params.get('action') ?? 'catalog').toLowerCase()
    if (!GET_ACTIONS.has(action)) return json(400, 'Unknown action.', 'bad_request')
    url = `${base}${base.includes('?') ? '&' : '?'}${new URLSearchParams(params).toString()}`
    init = { method: 'GET' }
  } else if (req.method === 'POST') {
    const raw = await req.text()
    if (!raw || raw.length > MAX_BODY_CHARS + MAX_SCREENSHOT_CHARS)
      return json(400, 'Invalid request.', 'bad_request')
    let action: string
    let screenshotChars = 0
    try {
      const body: unknown = JSON.parse(raw)
      action = String((body as { action?: unknown } | null)?.action ?? '').toLowerCase()
      const shot = (body as { advance_screenshot?: { data?: unknown } | null } | null)?.advance_screenshot
        ?.data
      if (action === 'order' && typeof shot === 'string') screenshotChars = shot.length
    } catch {
      return json(400, 'Invalid request.', 'bad_request')
    }
    if (action === 'order') timeout = ORDER_TIMEOUT_MS
    if (!POST_ACTIONS.has(action)) return json(400, 'Unknown action.', 'bad_request')
    if (raw.length - screenshotChars > MAX_BODY_CHARS) return json(400, 'Invalid request.', 'bad_request')
    // text/plain, like the browser used to send, so Apps Script needs no special handling
    init = { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: raw }
  } else {
    return new Response(null, { status: 405, headers: { Allow: 'GET, POST' } })
  }

  try {
    // Apps Script answers with a redirect to the result; following it turns a POST into a GET, as in a browser.
    const res = await fetch(url, { ...init, redirect: 'follow', signal: AbortSignal.timeout(timeout) })
    const text = await res.text()
    const trimmed = text.trimStart()
    // an HTML page here means Google refused the call (wrong deployment access, quota, ...), never pass that through
    if (!res.ok || !(trimmed.startsWith('{') || trimmed.startsWith('['))) {
      return json(502, 'The store server returned an unexpected answer. Please try again.', 'server_error')
    }
    return new Response(text, {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  } catch {
    return json(504, 'The store server took too long to answer. Please try again.', 'timeout')
  }
}
