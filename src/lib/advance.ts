/**
 * Orders outside Karachi need a fixed advance payment; Karachi gets free delivery and no advance.
 * Mirrors apps-script/Code.gs, which enforces the same rules when the order arrives: change both together.
 */
export const ADVANCE_AMOUNT = 500

export const ADVANCE_ACCOUNT = {
  method: 'Meezan Bank',
  number: '01280114183643',
  title: 'TIPTOP ABAYA HOUSE',
} as const

export const ADVANCE_PENDING = 'Advance Payment Pending Verification'

export const FREE_KARACHI = 'Free Delivery in Karachi'

/** "Karachi", " karachi ", "Karachi, Sindh" → true */
export function isKarachi(city: string): boolean {
  return /^karachi(city|sindh|pakistan)*$/.test(city.toLowerCase().replace(/[^a-z]/g, ''))
}

/** True for any chosen city that is not Karachi (no city chosen yet = false). */
export function needsAdvance(city: string): boolean {
  return city.trim() !== '' && !isKarachi(city)
}
