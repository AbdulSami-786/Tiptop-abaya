/**
 * Pakistani mobile numbers.
 * Accepts 03XXXXXXXXX, +923XXXXXXXXX or 923XXXXXXXXX (spaces, dashes and brackets ignored)
 * and normalises to 923XXXXXXXXX (12 digits). Returns null when invalid.
 */
const PK_MOBILE = /^(?:\+?92|0)3\d{9}$/

export function normalizePkPhone(input: string): string | null {
  const cleaned = input.replace(/[\s\-().]/g, '')
  if (!PK_MOBILE.test(cleaned)) return null
  const digits = cleaned.replace(/^\+/, '')
  return digits.startsWith('92') ? digits : `92${digits.slice(1)}`
}

export const isValidPkPhone = (input: string): boolean => normalizePkPhone(input) !== null

/** 923001234567 → 0300 1234567 */
export function formatPkPhone(normalized: string): string {
  const m = /^92(3\d{2})(\d{7})$/.exec(normalized)
  return m ? `0${m[1]} ${m[2]}` : normalized
}
