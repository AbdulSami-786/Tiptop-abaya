import { describe, expect, it } from 'vitest'
import { formatPkPhone, isValidPkPhone, normalizePkPhone } from '../src/lib/phone'

describe('Pakistani mobile numbers', () => {
  it.each([
    ['03001234567', '923001234567'],
    ['0300 1234567', '923001234567'],
    ['0300-1234567', '923001234567'],
    ['+92 300 1234567', '923001234567'],
    ['+923001234567', '923001234567'],
    ['923001234567', '923001234567'],
    ['(0345) 123 4567', '923451234567'],
  ])('accepts %s', (input, expected) => {
    expect(normalizePkPhone(input)).toBe(expected)
  })

  it.each([
    '',
    '0300123456', // too short
    '030012345678', // too long
    '02101234567', // landline
    '04001234567', // wrong prefix
    '+913001234567', // other country
    'abcdefghijk',
    '0300 123 45 6x',
  ])('rejects %j', (input) => {
    expect(normalizePkPhone(input)).toBeNull()
    expect(isValidPkPhone(input)).toBe(false)
  })

  it('formats for display', () => {
    expect(formatPkPhone('923001234567')).toBe('0300 1234567')
    expect(formatPkPhone('weird')).toBe('weird')
  })
})
