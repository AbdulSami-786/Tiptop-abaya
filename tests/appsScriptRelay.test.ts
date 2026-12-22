import { afterEach, describe, expect, it, vi } from 'vitest'
import { forwardToAppsScript, isAppsScriptUrl } from '../server/appsScriptRelay'

const TARGET = 'https://script.google.com/macros/s/EXAMPLE_ID/exec'
const get = (q: string) => new Request(`https://shop.test/api/store${q}`)
const post = (body: unknown, raw?: string) =>
  new Request('https://shop.test/api/store', {
    method: 'POST',
    body: raw ?? JSON.stringify(body),
  })

function mockFetch(text: string, status = 200) {
  const fn = vi.fn(async (..._args: unknown[]) => new Response(text, { status }))
  vi.stubGlobal('fetch', fn)
  return fn
}
afterEach(() => vi.unstubAllGlobals())

describe('store relay (keeps the Apps Script address out of the browser)', () => {
  it('only accepts a real https script.google.com address', () => {
    expect(isAppsScriptUrl(TARGET)).toBe(true)
    expect(isAppsScriptUrl('http://script.google.com/macros/s/x/exec')).toBe(false)
    expect(isAppsScriptUrl('https://evil.example.com/macros/s/x/exec')).toBe(false)
    expect(isAppsScriptUrl('https://script.google.com.evil.com/x')).toBe(false)
    expect(isAppsScriptUrl('')).toBe(false)
    expect(isAppsScriptUrl(undefined)).toBe(false)
  })

  it('says "not connected" (and calls nobody) when APPS_SCRIPT_URL is missing or wrong', async () => {
    const f = mockFetch('{}')
    for (const t of [undefined, '', 'https://example.com/x']) {
      const res = await forwardToAppsScript(get('?action=catalog'), t)
      expect(res.status).toBe(503)
      expect(await res.json()).toMatchObject({ ok: false, code: 'not_configured' })
    }
    expect(f).not.toHaveBeenCalled()
  })

  it('forwards a catalogue request and returns the JSON as it is', async () => {
    const f = mockFetch('{"ok":true,"products":[]}')
    const res = await forwardToAppsScript(get('?action=catalog'), TARGET)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, products: [] })
    expect(f.mock.calls[0][0]).toBe(`${TARGET}?action=catalog`)
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('forwards the query of a track request', async () => {
    const f = mockFetch('{"ok":true}')
    await forwardToAppsScript(get('?action=track&order_id=TT-1&phone=0300'), TARGET)
    expect(String(f.mock.calls[0][0])).toContain('action=track&order_id=TT-1&phone=0300')
  })

  it('forwards a POST body unchanged as text/plain', async () => {
    const f = mockFetch('{"ok":true,"token":"t"}')
    const body = { action: 'login', email: 'a@b.co', password: 'secret-pass' }
    const res = await forwardToAppsScript(post(body), TARGET)
    expect(await res.json()).toMatchObject({ ok: true })
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(TARGET)
    expect(init.method).toBe('POST')
    expect(init.body).toBe(JSON.stringify(body))
    expect((init.headers as Record<string, string>)['Content-Type']).toContain('text/plain')
  })

  it('refuses unknown actions, bad JSON, empty and oversized bodies without contacting Google', async () => {
    const f = mockFetch('{}')
    expect((await forwardToAppsScript(get('?action=dump'), TARGET)).status).toBe(400)
    expect((await forwardToAppsScript(post({ action: 'delete_everything' }), TARGET)).status).toBe(400)
    expect((await forwardToAppsScript(post(null, 'not json'), TARGET)).status).toBe(400)
    expect((await forwardToAppsScript(post(null, ''), TARGET)).status).toBe(400)
    expect(
      (await forwardToAppsScript(post({ action: 'order', pad: 'x'.repeat(21_000) }), TARGET)).status,
    ).toBe(400)
    expect(f).not.toHaveBeenCalled()
  })

  it('rejects other HTTP methods', async () => {
    const res = await forwardToAppsScript(
      new Request('https://shop.test/api/store', { method: 'DELETE' }),
      TARGET,
    )
    expect(res.status).toBe(405)
  })

  it('never passes a Google HTML error page on to the visitor', async () => {
    mockFetch('<!DOCTYPE html><title>Error</title>')
    const res = await forwardToAppsScript(get('?action=catalog'), TARGET)
    expect(res.status).toBe(502)
    expect(JSON.stringify(await res.json())).not.toContain('DOCTYPE')
  })

  it('answers with a friendly error when Google cannot be reached', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new Error('down'))),
    )
    const res = await forwardToAppsScript(get('?action=ping'), TARGET)
    expect(res.status).toBe(504)
  })
})
