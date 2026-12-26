import type { PricingConfig } from './pricing'
import { FREE_KARACHI } from './advance'
import { toBool, toNum } from './coerce'
import type { PaymentMethod, Settings } from './types'

export interface PaymentOption {
  method: PaymentMethod
  label: string
  /** Account details to show the customer (empty for cash on delivery). */
  details: { label: string; value: string }[]
}

export interface StoreSettings {
  name: string
  tagline: string
  email: string
  phoneDisplay: string
  hours: string
  announcements: string[]
  pricing: PricingConfig
  address: string
  social: { instagram: string; facebook: string; tiktok: string; youtube: string }
  instagramPosts: { image: string; link: string }[]
  payments: PaymentOption[]
  courierName: string
  courierTrackingUrl: string
  defaultDeliveryDays: string
  dispatchDays: string
  madeToOrderDays: string
  allowOtherCities: boolean
  homeSeoText: string
}

/**
 * The shop no longer offers a 7-day exchange or return. A Settings tab that still promises it (in an announcement or in
 * the home page text) must not show it on the website.
 */
const promisesReturn = (text: string): boolean =>
  /(exchange|return|warranty|refund)/i.test(text) && /\b(7|seven)[\s\u2010-\u2015-]*days?\b/i.test(text)

const get = (s: Settings, key: string, dflt = ''): string => (s[key] ?? '').trim() || dflt

export function readSettings(s: Settings): StoreSettings {
  const instagram = get(s, 'instagram_url')

  const bankDetails = [
    { label: 'Bank', value: get(s, 'bank_name') },
    { label: 'Account title', value: get(s, 'bank_account_title') },
    { label: 'Account number', value: get(s, 'bank_account_number') },
    { label: 'IBAN', value: get(s, 'bank_iban') },
  ].filter((d) => d.value)

  const payments: PaymentOption[] = [{ method: 'cod', label: 'Cash on Delivery', details: [] }]
  if (bankDetails.length) payments.push({ method: 'bank', label: 'Bank transfer', details: bankDetails })
  if (get(s, 'jazzcash_number')) {
    payments.push({
      method: 'jazzcash',
      label: 'JazzCash',
      details: [
        { label: 'Number', value: get(s, 'jazzcash_number') },
        { label: 'Account title', value: get(s, 'jazzcash_title') },
      ].filter((d) => d.value),
    })
  }
  if (get(s, 'easypaisa_number')) {
    payments.push({
      method: 'easypaisa',
      label: 'Easypaisa',
      details: [
        { label: 'Number', value: get(s, 'easypaisa_number') },
        { label: 'Account title', value: get(s, 'easypaisa_title') },
      ].filter((d) => d.value),
    })
  }

  const instagramPosts = [1, 2, 3, 4, 5, 6]
    .map((i) => ({ image: get(s, `instagram_${i}_image`), link: get(s, `instagram_${i}_link`) || instagram }))
    .filter((p) => p.image)

  return {
    name: get(s, 'store_name', 'TipTop Abaya House'),
    tagline: get(s, 'store_tagline', 'Premium Quality'),
    email: get(s, 'store_email'),
    phoneDisplay: get(s, 'phone_display'),
    hours: get(s, 'business_hours'),
    announcements: [get(s, 'announcement_1'), get(s, 'announcement_2'), get(s, 'announcement_3')]
      .map((a) => (promisesReturn(a) ? FREE_KARACHI : a))
      .filter((a, i, all) => a && all.indexOf(a) === i),
    pricing: {
      deliveryFee: toNum(s.delivery_fee) ?? 200,
      freeDeliveryThreshold: toNum(s.free_delivery_threshold) ?? 5000,
      codFee: toNum(s.cod_fee) ?? 0,
      hijabAddonPrice: toNum(s.hijab_addon_price) ?? 0,
    },
    address: get(s, 'store_address'),
    social: {
      instagram,
      facebook: get(s, 'facebook_url'),
      tiktok: get(s, 'tiktok_url'),
      youtube: get(s, 'youtube_url'),
    },
    instagramPosts,
    payments,
    courierName: get(s, 'courier_name'),
    courierTrackingUrl: get(s, 'courier_tracking_url'),
    defaultDeliveryDays: get(s, 'default_delivery_days', '4-6'),
    dispatchDays: get(s, 'dispatch_days', '2-3'),
    madeToOrderDays: get(s, 'made_to_order_days', '10-12'),
    allowOtherCities: toBool(s.allow_other_cities, true),
    homeSeoText: get(s, 'home_seo_text')
      .split(/(?<=[.!?])\s+/)
      .filter((sentence) => !promisesReturn(sentence))
      .join(' '),
  }
}
