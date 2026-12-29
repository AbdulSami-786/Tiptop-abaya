/**
 * The id that lets the server recognise a repeated order. It is kept for this browser tab, so a customer who refreshes
 * after a slow connection and orders the same thing again gets the first order back instead of a second one.
 */
const KEY = 'tt.checkoutRequest.v1'

/** crypto.randomUUID only exists on https pages, so this also works on a local network address. */
const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')

/** Short fingerprint (cyrb53), so the customer's details themselves are not stored. */
export function fingerprint(text: string): string {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

let current: { print: string; id: string } | null = null

/** Same order content = same id; anything changed = new id. */
export function requestIdFor(content: string): string {
  const print = fingerprint(content)
  if (!current) {
    try {
      current = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as typeof current
    } catch {
      // storage blocked: the id lives in memory only
    }
  }
  if (current?.print !== print) {
    current = { print, id: newId() }
    try {
      sessionStorage.setItem(KEY, JSON.stringify(current))
    } catch {
      // as above
    }
  }
  return current.id
}

/** After a saved order: the same basket bought again later is a new order. */
export function clearRequestId() {
  current = null
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // as above
  }
}
