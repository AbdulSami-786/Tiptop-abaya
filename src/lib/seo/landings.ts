import type { FaqItem } from '@/lib/content'
import { formatPrice } from '@/lib/format'
import type { StoreSettings } from '@/lib/settings'
import type { Catalog, Product } from '@/lib/types'

/**
 * Keyword landing pages ("abaya in Karachi", "black abaya", "Umrah abaya" …).
 * Each page lists the products that really match, with its own text and FAQs written from the live catalogue,
 * so nothing is claimed that the shop does not offer. Slugs sit at the top level of the site (/black-abaya).
 */
export interface LandingContext {
  name: string
  count: number
  minPrice: number
  maxPrice: number
  /** e.g. "2–3 working days" for Karachi; falls back to the shop's default */
  karachiDays: string
  nationwideDays: string
  deliveryFee: number
  freeDelivery: number
  cityCount: number
  address: string
  matches: Product[]
  colorNames: string[]
  styleNames: string[]
}

export interface Landing {
  slug: string
  /** <title>, kept under ~60 characters before the store name is added */
  title: string
  /** <meta description>, ~150 characters */
  description: string
  h1: string
  /** short line under the heading */
  lead: string
  keywords: string[]
  match: (p: Product) => boolean
  intro: (c: LandingContext) => string[]
  faqs: (c: LandingContext) => FaqItem[]
  /** other landing slugs to link to */
  related: string[]
}

const style =
  (...names: string[]) =>
  (p: Product) =>
    names.includes(p.style.toLowerCase())
const color =
  (...names: string[]) =>
  (p: Product) =>
    p.colors.some((c) => names.includes(c.name.toLowerCase()))
const category =
  (...names: string[]) =>
  (p: Product) =>
    names.includes(p.category.toLowerCase())
const all = () => true

const delivery = (c: LandingContext) =>
  `Orders ship from Karachi and reach Karachi in about ${c.karachiDays}, and ${c.cityCount > 1 ? `${c.cityCount} cities` : 'other cities'} across Pakistan in ${c.nationwideDays}. Cash on delivery is available.`

const exchange =
  'You can request an exchange within 7 days of delivery. The item must be unworn and unwashed, with tags and original packaging.'

const commonFaqs = (c: LandingContext): FaqItem[] => [
  {
    question: 'Do you offer cash on delivery?',
    answer: `Yes. Cash on Delivery is available at ${c.name}. You pay the rider when the parcel reaches you.`,
  },
  {
    question: 'What is the delivery charge?',
    answer: `Delivery is ${formatPrice(c.deliveryFee)} per order, and it is free when your order is ${formatPrice(c.freeDelivery)} or more.`,
  },
]

export const LANDINGS: Landing[] = [
  {
    slug: 'abaya-in-karachi',
    title: 'Abaya in Karachi – Buy Online',
    description:
      'Shop abayas in Karachi from TipTop Abaya House, Azizabad. Black, embroidered, open-front and Umrah abayas, cash on delivery and 7-day exchange.',
    h1: 'Abaya in Karachi',
    lead: 'Abayas from our Karachi house, delivered to your door with cash on delivery.',
    keywords: [
      'abaya in karachi',
      'abaya shop in karachi',
      'abaya karachi',
      'abaya online karachi',
      'abaya house karachi',
      'abaya in azizabad',
      'best abaya in karachi',
    ],
    match: all,
    intro: (c) => [
      `${c.name} is an abaya house in Karachi. Our address is ${c.address || 'Azizabad, Karachi'}. This page lists every abaya we sell, ${c.count} designs from ${formatPrice(c.minPrice)} to ${formatPrice(c.maxPrice)}, in everyday, office, occasion and Umrah styles.`,
      `If you live in Karachi your order usually reaches you in about ${c.karachiDays}. You can pay by cash on delivery, and if the size is not right you can exchange within 7 days. We also deliver to the rest of Pakistan.`,
    ],
    faqs: (c) => [
      {
        question: 'Where is TipTop Abaya House in Karachi?',
        answer: `We are at ${c.address || 'Azizabad, Karachi'}. You can also order everything on this website and have it delivered.`,
      },
      {
        question: 'How fast do you deliver abayas in Karachi?',
        answer: `Karachi orders usually arrive in about ${c.karachiDays}. Made-to-order items take longer, and the time is shown on each product page.`,
      },
      ...commonFaqs(c),
      { question: 'Can I exchange an abaya if the size is wrong?', answer: exchange },
    ],
    related: ['best-abaya-in-pakistan', 'abaya-online-pakistan', 'black-abaya', 'embroidered-abaya'],
  },
  {
    slug: 'best-abaya-in-pakistan',
    title: 'Best Abaya in Pakistan – New Designs',
    description:
      'Looking for the best abaya in Pakistan? Browse TipTop Abaya House designs in sizes 52 to 58, many colours, cash on delivery and 7-day exchange.',
    h1: 'Best abayas in Pakistan',
    lead: 'A made-for-Pakistan range, in many colours and sizes.',
    keywords: [
      'best abaya in pakistan',
      'best abaya brand in pakistan',
      'abaya designs in pakistan',
      'latest abaya designs',
      'new abaya design 2026',
      'premium abaya pakistan',
    ],
    match: all,
    intro: (c) => [
      `At ${c.name} we focus on abayas that are easy to wear and easy to order. The range has ${c.count} designs in ${c.colorNames.length} colours, from ${formatPrice(c.minPrice)}, across styles like ${c.styleNames.slice(0, 5).join(', ').toLowerCase()}.`,
      `Every design has a size chart, clear photos in each colour and honest delivery times. ${delivery(c)}`,
    ],
    faqs: (c) => [
      {
        question: 'How do I choose the right abaya size?',
        answer:
          'Open the size guide on any product page and compare your height and bust with the chart. If you are between sizes, choose the larger one, and remember you can exchange within 7 days.',
      },
      ...commonFaqs(c),
      { question: 'Do you deliver all over Pakistan?', answer: delivery(c) },
    ],
    related: ['abaya-in-karachi', 'abaya-online-pakistan', 'embroidered-abaya', 'party-wear-abaya'],
  },
  {
    slug: 'abaya-online-pakistan',
    title: 'Buy Abaya Online in Pakistan',
    description:
      'Buy abayas online in Pakistan from TipTop Abaya House. Order from home, pay cash on delivery, delivery to Karachi, Lahore, Islamabad and more.',
    h1: 'Buy abaya online in Pakistan',
    lead: 'Order from home, pay when it arrives.',
    keywords: [
      'abaya online pakistan',
      'buy abaya online',
      'online abaya shopping pakistan',
      'abaya cash on delivery',
      'abaya online karachi',
      'abaya delivery all over pakistan',
    ],
    match: all,
    intro: (c) => [
      `Ordering an abaya online should feel safe. At ${c.name} you see real photos, pick your colour and size, and pay cash on delivery. There is no card needed.`,
      `${delivery(c)} Delivery is ${formatPrice(c.deliveryFee)}, free on orders of ${formatPrice(c.freeDelivery)} or more.`,
    ],
    faqs: (c) => [
      {
        question: 'How do I order an abaya online?',
        answer:
          'Choose a design, pick colour and size, add it to your cart and enter your address. We confirm your order and send it by courier. You can track it from the Track order page.',
      },
      ...commonFaqs(c),
      { question: 'Can I return or exchange an abaya?', answer: exchange },
    ],
    related: ['abaya-in-karachi', 'best-abaya-in-pakistan', 'black-abaya', 'everyday-abaya'],
  },
  {
    slug: 'black-abaya',
    title: 'Black Abaya – Plain & Embroidered',
    description:
      'Shop black abayas at TipTop Abaya House: plain, embroidered, open-front and more. Sizes 52 to 58, cash on delivery across Pakistan.',
    h1: 'Black abayas',
    lead: 'The classic colour, in many cuts.',
    keywords: [
      'black abaya',
      'black abaya karachi',
      'black abaya online pakistan',
      'plain black abaya',
      'black abaya design',
      'black abaya with embroidery',
    ],
    match: color('black'),
    intro: (c) => [
      `Black stays the most requested abaya colour, and we have ${c.count} black designs at ${c.name}, from ${formatPrice(c.minPrice)}. They cover simple everyday cuts as well as embroidered and open-front styles.`,
      `Each page shows the real photo of the black version, the size chart and the delivery time to your city. ${delivery(c)}`,
    ],
    faqs: (c) => [
      {
        question: 'Which black abaya is best for daily wear?',
        answer:
          'Choose a classic or button-front style for every day, and an embroidered or open-front style when you want something dressier. Each product page lists its details.',
      },
      ...commonFaqs(c),
      {
        question: 'Do you have black abayas in karachi?',
        answer: `Yes. Karachi orders usually arrive in about ${c.karachiDays}.`,
      },
    ],
    related: ['embroidered-abaya', 'open-front-abaya', 'everyday-abaya', 'abaya-in-karachi'],
  },
  {
    slug: 'embroidered-abaya',
    title: 'Embroidered Abaya – Designer Styles',
    description:
      'Embroidered abayas from TipTop Abaya House: detailed sleeves, borders and fronts for weddings and gatherings. Cash on delivery in Pakistan.',
    h1: 'Embroidered abayas',
    lead: 'Detail on the sleeves, borders and fronts.',
    keywords: [
      'embroidered abaya',
      'embroidery abaya design',
      'designer abaya',
      'abaya with embroidery',
      'embroidered abaya karachi',
    ],
    match: style('embroidered'),
    intro: (c) => [
      `Our embroidered range has ${c.count} designs, priced from ${formatPrice(c.minPrice)} to ${formatPrice(c.maxPrice)}. Choose a quiet border for the office or richer work for a wedding or gathering.`,
      `The product photos show the embroidery in each colour. ${delivery(c)}`,
    ],
    faqs: (c) => [
      {
        question: 'Can I wear an embroidered abaya every day?',
        answer:
          'Yes, many of our embroidered designs are light enough for everyday wear. Check the product details and care notes before you order.',
      },
      ...commonFaqs(c),
      {
        question: 'How should I care for an embroidered abaya?',
        answer:
          'Follow the care notes on the product page. In general, wash gently and avoid harsh rubbing on the embroidered areas.',
      },
    ],
    related: ['party-wear-abaya', 'black-abaya', 'best-abaya-in-pakistan', 'abaya-in-karachi'],
  },
  {
    slug: 'party-wear-abaya',
    title: 'Party Wear Abaya – Eid & Weddings',
    description:
      'Party wear and occasion abayas for Eid, weddings and dawats from TipTop Abaya House. Many colours, cash on delivery, 7-day exchange.',
    h1: 'Party wear abayas',
    lead: 'For Eid, weddings and special evenings.',
    keywords: [
      'party wear abaya',
      'wedding abaya',
      'eid abaya',
      'occasion abaya',
      'formal abaya',
      'abaya for dawat',
    ],
    match: category('occasion'),
    intro: (c) => [
      `${c.count} of our abayas are made for occasions: Eid, weddings and family gatherings. Prices start from ${formatPrice(c.minPrice)}.`,
      `If you need it by a date, order early and check the delivery time on the product page. ${delivery(c)}`,
    ],
    faqs: (c) => [
      {
        question: 'Which abaya should I wear to a wedding?',
        answer:
          'Embroidered, butterfly and open-front designs in deeper or softer colours are popular choices. Browse the list above and open a design to see colours and sizes.',
      },
      ...commonFaqs(c),
      {
        question: 'How early should I order before Eid?',
        answer:
          'Order as early as you can. Ready-to-ship designs go out in a few days, but made-to-order designs take longer, and the time is shown on the product page.',
      },
    ],
    related: ['embroidered-abaya', 'butterfly-abaya', 'open-front-abaya', 'best-abaya-in-pakistan'],
  },
  {
    slug: 'umrah-abaya',
    title: 'Umrah Abaya & Prayer Sets',
    description:
      'Umrah abayas and prayer sets from TipTop Abaya House: easy to wear and easy to move in. Cash on delivery across Pakistan.',
    h1: 'Umrah abayas & prayer sets',
    lead: 'Simple, comfortable and ready for travel.',
    keywords: [
      'umrah abaya',
      'abaya for umrah',
      'prayer abaya',
      'hajj abaya',
      'namaz abaya',
      'prayer set abaya',
    ],
    match: (p) => p.category.toLowerCase().startsWith('umrah') || p.style.toLowerCase() === 'prayer set',
    intro: (c) => [
      `For Umrah and daily prayer we offer ${c.count} designs from ${formatPrice(c.minPrice)}, including prayer sets. They are cut to be easy to move in.`,
      `Planning a trip? Check the delivery time to your city before you order. ${delivery(c)}`,
    ],
    faqs: (c) => [
      {
        question: 'Which abaya is suitable for Umrah?',
        answer:
          'Choose a simple, comfortable design in a plain colour. See the product details for the cut and the care notes.',
      },
      ...commonFaqs(c),
      { question: 'Can I exchange the size before my trip?', answer: exchange },
    ],
    related: ['everyday-abaya', 'black-abaya', 'niqab-set-abaya', 'abaya-in-karachi'],
  },
  {
    slug: 'butterfly-abaya',
    title: 'Butterfly Abaya – Flowy Designs',
    description:
      'Butterfly abayas with wide, flowy sleeves from TipTop Abaya House. Many colours and sizes, cash on delivery across Pakistan.',
    h1: 'Butterfly abayas',
    lead: 'Wide, flowing sleeves with a graceful fall.',
    keywords: [
      'butterfly abaya',
      'butterfly abaya design',
      'butterfly abaya karachi',
      'flared abaya',
      'butterfly style abaya',
    ],
    match: style('butterfly', 'flared'),
    intro: (c) => [
      `Butterfly and flared abayas open out from the shoulder for a flowing look. We have ${c.count} designs from ${formatPrice(c.minPrice)}.`,
      `${delivery(c)}`,
    ],
    faqs: (c) => [
      {
        question: 'What is a butterfly abaya?',
        answer: 'A butterfly abaya has wide, open sleeves that spread like wings when you move.',
      },
      ...commonFaqs(c),
      { question: 'Can I exchange a butterfly abaya?', answer: exchange },
    ],
    related: ['party-wear-abaya', 'open-front-abaya', 'embroidered-abaya', 'abaya-in-karachi'],
  },
  {
    slug: 'open-front-abaya',
    title: 'Open Front Abaya – Shrug & Kimono',
    description:
      'Open front abayas from TipTop Abaya House: easy layering over your outfit. Black and coloured styles, cash on delivery in Pakistan.',
    h1: 'Open front abayas',
    lead: 'Easy to layer over your own outfit.',
    keywords: [
      'open front abaya',
      'open abaya',
      'shrug abaya',
      'kimono abaya',
      'open abaya design',
      'open front abaya karachi',
    ],
    match: style('open-front'),
    intro: (c) => [
      `An open front abaya goes over your clothes like a long jacket. We have ${c.count} designs from ${formatPrice(c.minPrice)}.`,
      `${delivery(c)}`,
    ],
    faqs: (c) => [
      {
        question: 'What do you wear under an open front abaya?',
        answer:
          'Most customers wear a modest dress or a long top with trousers or a skirt. Choose a colour that works with your outfit.',
      },
      ...commonFaqs(c),
      { question: 'Can I exchange an open front abaya?', answer: exchange },
    ],
    related: ['butterfly-abaya', 'black-abaya', 'office-wear-abaya', 'abaya-in-karachi'],
  },
  {
    slug: 'office-wear-abaya',
    title: 'Office Wear Abaya – Work Abayas',
    description:
      'Office wear abayas from TipTop Abaya House: neat, comfortable designs for work. Sizes 52 to 58, cash on delivery across Pakistan.',
    h1: 'Office wear abayas',
    lead: 'Neat, comfortable and easy to wear all day.',
    keywords: [
      'office abaya',
      'office wear abaya',
      'abaya for work',
      'professional abaya',
      'abaya for job',
      'formal office abaya',
    ],
    match: category('office'),
    intro: (c) => [
      `${c.count} of our designs are made for the office, from ${formatPrice(c.minPrice)}. They are neat and easy to wear for a full day.`,
      `${delivery(c)}`,
    ],
    faqs: (c) => [
      {
        question: 'Which abaya is best for office?',
        answer:
          'A classic or button-front cut in a plain colour works well. Open each design to see the sizes and care notes.',
      },
      ...commonFaqs(c),
      { question: 'Can I exchange the size?', answer: exchange },
    ],
    related: ['everyday-abaya', 'button-front-abaya', 'black-abaya', 'abaya-in-karachi'],
  },
  {
    slug: 'everyday-abaya',
    title: 'Everyday Abaya – Daily Wear',
    description:
      'Everyday abayas from TipTop Abaya House: comfortable, easy-care designs for daily wear. Cash on delivery across Pakistan.',
    h1: 'Everyday abayas',
    lead: 'Comfortable designs for every day.',
    keywords: [
      'everyday abaya',
      'daily wear abaya',
      'simple abaya',
      'casual abaya',
      'plain abaya',
      'abaya for college',
    ],
    match: category('everyday'),
    intro: (c) => [
      `${c.count} designs for daily wear, from ${formatPrice(c.minPrice)}. They are simple to style and easy to care for.`,
      `${delivery(c)}`,
    ],
    faqs: (c) => [
      {
        question: 'Which abaya is good for daily use?',
        answer:
          'Pick a simple cut in a colour you wear often. Check the care notes on the product page so it stays looking new.',
      },
      ...commonFaqs(c),
      { question: 'Can I exchange the size?', answer: exchange },
    ],
    related: ['office-wear-abaya', 'black-abaya', 'button-front-abaya', 'abaya-online-pakistan'],
  },
  {
    slug: 'niqab-set-abaya',
    title: 'Abaya with Niqab Set',
    description:
      'Abaya and niqab sets from TipTop Abaya House, ready to wear together. Cash on delivery and 7-day exchange across Pakistan.',
    h1: 'Abaya & niqab sets',
    lead: 'Matching sets, ready to wear.',
    keywords: ['niqab set abaya', 'abaya with niqab', 'abaya niqab set', 'abaya with hijab', 'abaya set'],
    match: style('niqab set', 'prayer set'),
    intro: (c) => [
      `Our sets come together so you do not have to match pieces. We have ${c.count} designs from ${formatPrice(c.minPrice)}.`,
      `${delivery(c)}`,
    ],
    faqs: (c) => [
      {
        question: 'What is included in a niqab set?',
        answer: 'The pieces included are listed in the details on each product page.',
      },
      ...commonFaqs(c),
      { question: 'Can I exchange a set?', answer: exchange },
    ],
    related: ['umrah-abaya', 'black-abaya', 'everyday-abaya', 'abaya-in-karachi'],
  },
  {
    slug: 'ombre-abaya',
    title: 'Ombré Abaya – Shaded Colours',
    description:
      'Ombré abayas from TipTop Abaya House with shaded colours that blend softly. Cash on delivery and 7-day exchange across Pakistan.',
    h1: 'Ombré abayas',
    lead: 'Colours that fade softly from light to deep.',
    keywords: ['ombre abaya', 'ombre abaya design', 'shaded abaya', 'gradient abaya', 'coloured abaya'],
    match: style('ombré', 'ombre'),
    intro: (c) => [
      `Ombré abayas blend one colour into another. We have ${c.count} designs from ${formatPrice(c.minPrice)}.`,
      `${delivery(c)}`,
    ],
    faqs: (c) => [
      {
        question: 'Will the colours look the same as the photos?',
        answer:
          'We show photos of each colour. Screens differ a little, so shades may look slightly different in person.',
      },
      ...commonFaqs(c),
      { question: 'Can I exchange an ombré abaya?', answer: exchange },
    ],
    related: ['butterfly-abaya', 'party-wear-abaya', 'best-abaya-in-pakistan', 'abaya-in-karachi'],
  },
  {
    slug: 'button-front-abaya',
    title: 'Button Front Abaya – Easy Wear',
    description:
      'Button front abayas from TipTop Abaya House: easy to put on, neat for work and daily wear. Cash on delivery across Pakistan.',
    h1: 'Button front abayas',
    lead: 'Easy to put on, neat all day.',
    keywords: [
      'button front abaya',
      'button abaya',
      'front button abaya',
      'abaya with buttons',
      'simple abaya design',
    ],
    match: style('button-front'),
    intro: (c) => [
      `A button front abaya closes down the front, so it is quick to put on. We have ${c.count} designs from ${formatPrice(c.minPrice)}.`,
      `${delivery(c)}`,
    ],
    faqs: (c) => [
      {
        question: 'Is a button front abaya good for work?',
        answer:
          'Yes. It looks neat and is easy to wear for a full day, and it works well for office and daily use.',
      },
      ...commonFaqs(c),
      { question: 'Can I exchange the size?', answer: exchange },
    ],
    related: ['office-wear-abaya', 'everyday-abaya', 'black-abaya', 'abaya-in-karachi'],
  },
]

export const getLanding = (slug: string): Landing | undefined => LANDINGS.find((l) => l.slug === slug)

const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))]

/** Facts about the live catalogue that landing pages quote. */
export function landingContext(landing: Landing, catalog: Catalog, settings: StoreSettings): LandingContext {
  const matches = catalog.products.filter(landing.match)
  const base = matches.length ? matches : catalog.products
  const prices = base.map((p) => p.price)
  const karachi = catalog.cities.find((c) => c.city.toLowerCase() === 'karachi')
  const days = (s: string) => `${s.replace(/\s*-\s*/, '–')} working days`
  return {
    name: settings.name,
    count: matches.length,
    minPrice: prices.length ? Math.min(...prices) : 0,
    maxPrice: prices.length ? Math.max(...prices) : 0,
    karachiDays: days(karachi?.deliveryDays ?? '2–3'),
    nationwideDays: days(settings.defaultDeliveryDays),
    deliveryFee: settings.pricing.deliveryFee,
    freeDelivery: settings.pricing.freeDeliveryThreshold,
    cityCount: catalog.cities.length,
    address: settings.address,
    matches,
    colorNames: uniq(base.flatMap((p) => p.colors.map((c) => c.name))),
    styleNames: uniq(base.map((p) => p.style)),
  }
}

/** A short, honest paragraph for a collection page, built from the products it really contains. */
export function collectionSeoText(title: string, products: Product[], settings: StoreSettings): string {
  if (!products.length) return ''
  const prices = products.map((p) => p.price)
  const colors = uniq(products.flatMap((p) => p.colors.map((c) => c.name))).length
  const styles = uniq(products.map((p) => p.style.toLowerCase())).slice(0, 4)
  return `${title} at ${settings.name}: ${products.length} abaya${products.length === 1 ? '' : 's'} from ${formatPrice(Math.min(...prices))} to ${formatPrice(Math.max(...prices))}, in ${colors} colour${colors === 1 ? '' : 's'}${styles.length ? ` and styles such as ${styles.join(', ')}` : ''}. Pay cash on delivery anywhere in Pakistan, and exchange within 7 days if the size is not right.`
}
