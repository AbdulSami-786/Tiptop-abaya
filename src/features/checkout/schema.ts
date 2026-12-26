import { z } from 'zod'
import { needsAdvance } from '@/lib/advance'
import { isValidPkPhone } from '@/lib/phone'
import type { Screenshot } from '@/lib/screenshot'

export const OTHER_CITY = '__other__'

/** The city the parcel goes to. "Other city" that is not typed yet stays OTHER_CITY (so it counts as outside Karachi). */
export const deliveryCity = (city: string, otherCity: string): string =>
  city === OTHER_CITY ? otherCity.trim() || OTHER_CITY : city

const email = z
  .string()
  .trim()
  .max(120, 'Email is too long')
  .refine((v) => v === '' || z.email().safeParse(v).success, 'Please enter a valid email address')

/** Checkout form. The server validates again: this is only for quick, friendly feedback. */
export const checkoutSchema = z
  .object({
    name: z.string().trim().min(2, 'Please enter your full name').max(80, 'Name is too long'),
    phone: z
      .string()
      .trim()
      .min(1, 'Please enter your mobile number')
      .refine(isValidPkPhone, 'Enter a Pakistani mobile number, e.g. 0300 1234567'),
    email,
    city: z.string().min(1, 'Please select your city'),
    otherCity: z.string().trim().max(60, 'City name is too long'),
    address: z
      .string()
      .trim()
      .min(10, 'Please enter your full delivery address (house, street, area)')
      .max(300, 'Address is too long'),
    landmark: z.string().trim().max(120, 'Landmark is too long'),
    notes: z.string().trim().max(300, 'Notes are too long'),
    paymentMethod: z.enum(['cod', 'bank', 'jazzcash', 'easypaisa']),
    paymentRef: z.string().trim().max(60, 'Transaction ID is too long'),
    /** advance payment (every city except Karachi) */
    screenshot: z.custom<Screenshot | null>(),
    advanceConfirmed: z.boolean(),
    /** honeypot */
    website: z.string(),
  })
  .superRefine((v, ctx) => {
    if (v.city === OTHER_CITY && v.otherCity.length < 2) {
      ctx.addIssue({ code: 'custom', path: ['otherCity'], message: 'Please type your city name' })
    }
    if (v.paymentMethod !== 'cod' && v.paymentRef.length < 4) {
      ctx.addIssue({
        code: 'custom',
        path: ['paymentRef'],
        message: 'Please enter the transaction ID from your payment',
      })
    }
    if (needsAdvance(deliveryCity(v.city, v.otherCity))) {
      if (!v.screenshot?.data) {
        ctx.addIssue({
          code: 'custom',
          path: ['screenshot'],
          message: 'Please upload your Rs 500 payment screenshot',
        })
      }
      if (!v.advanceConfirmed) {
        ctx.addIssue({
          code: 'custom',
          path: ['advanceConfirmed'],
          message: 'Please confirm that you have transferred Rs 500',
        })
      }
    }
  })

export type CheckoutValues = z.infer<typeof checkoutSchema>
