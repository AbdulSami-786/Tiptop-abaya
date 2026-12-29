import { afterEach, describe, expect, it, vi } from 'vitest'
import { createEnv } from './helpers/appsScriptEnv'

const later: (() => Promise<void>)[] = []
vi.mock('server-only', () => ({}))
vi.mock('next/server', () => ({ after: (task: () => Promise<void>) => later.push(task) }))

const TARGET = 'https://script.google.com/macros/s/EXAMPLE_ID/exec'

/** POST /api/store with the real Code.gs behind it; `meta` receives what would go to Meta. */
async function post(over: Record<string, unknown> = {}, metaFails = false) {
  const env = createEnv()
  const meta: { data: Record<string, unknown>[] }[] = []
  vi.stubEnv('APPS_SCRIPT_URL', TARGET)
  vi.stubEnv('NEXT_PUBLIC_META_PIXEL_ID', '123')
  vi.stubEnv('META_CAPI_ACCESS_TOKEN', 'SECRET')
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith('https://graph.facebook.com/')) {
        meta.push(JSON.parse(String(init?.body)))
        if (metaFails) throw new Error('offline')
        return Response.json({ events_received: 1 })
      }
      // the catalogue is "down": the saved copy is used
      if (init?.method !== 'POST') return new Response('', { status: 500 })
      return Response.json(env.postRaw(String(init.body)))
    }),
  )
  const { POST } = await import('../src/app/api/store/route')
  const res = await POST(
    new Request('https://shop.test/api/store', {
      method: 'POST',
      body: JSON.stringify({
        action: 'order',
        customer: { name: 'TEST Khan', phone: '03001234567', city: 'Karachi', address: 'House 12, Street 4' },
        items: [{ variant_sku: 'TT-ABY-001-WHI-58', qty: 1 }],
        payment_method: 'cod',
        ...over,
      }),
    }),
  )
  const answer = (await res.json()) as Record<string, unknown>
  const sentBeforeAnswer = meta.length
  for (const task of later.splice(0)) await task()
  return { env, answer, meta, sentBeforeAnswer }
}

describe('POST /api/store', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('answers the customer first, then reports the saved order once', async () => {
    const { answer, meta, sentBeforeAnswer } = await post()
    expect(answer.ok).toBe(true)
    expect(sentBeforeAnswer).toBe(0)
    expect(meta).toHaveLength(1)
    expect(meta[0]!.data[0]).toMatchObject({
      event_id: `purchase_${String(answer.order_id)}`,
      custom_data: { content_ids: ['TT-ABY-001'], value: answer.total },
    })
  })

  it('reports nothing for a refused order', async () => {
    const { env, answer, meta } = await post({ items: [{ variant_sku: 'NOPE', qty: 1 }] })
    expect(answer.ok).toBe(false)
    expect(meta).toHaveLength(0)
    expect(env.sheet('Orders').records()).toHaveLength(0)
  })

  it('keeps the order when Meta is down', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { env, answer } = await post({}, true)
    expect(answer.ok).toBe(true)
    expect(env.sheet('Orders').records()).toHaveLength(1)
  })
})
