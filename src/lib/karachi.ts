/** Karachi gets free delivery. Mirrors isKarachi_ in apps-script/Code.gs: change both together. */
export const FREE_KARACHI = 'Free Delivery in Karachi'

/** "Karachi", " karachi ", "Karachi, Sindh" → true */
export function isKarachi(city: string): boolean {
  return /^karachi(city|sindh|pakistan)*$/.test(city.toLowerCase().replace(/[^a-z]/g, ''))
}
