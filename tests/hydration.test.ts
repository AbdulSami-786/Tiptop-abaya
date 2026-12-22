import { describe, expect, it, vi } from 'vitest'

// the storage wrapper only needs localStorage
const store = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
})

describe('saved cart / login storage', () => {
  it('does not overwrite what is saved until the saved data has been loaded', async () => {
    const { persistOptions, markStorageReady } = await import('../src/store/storage')
    const opts = persistOptions('tt.test.v1')
    store.set('tt.test.v1', '{"state":{"a":1},"version":1}')
    opts.storage!.setItem('tt.test.v1', { state: { a: 0 }, version: 1 })
    expect(store.get('tt.test.v1')).toBe('{"state":{"a":1},"version":1}')
    markStorageReady()
    opts.storage!.setItem('tt.test.v1', { state: { a: 2 }, version: 1 })
    expect(store.get('tt.test.v1')).toContain('"a":2')
    expect(opts.skipHydration).toBe(true)
  })
})
