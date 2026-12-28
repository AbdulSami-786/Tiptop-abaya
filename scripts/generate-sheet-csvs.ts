/**
 * Builds one CSV per Google Sheet tab into data/google-sheets/ from the sample catalogue
 * in data/source/*.json. Run it once (npm run sheets:csv) or edit the CSVs by hand afterwards.
 *
 * The CSV file names match the tab names, so Google Sheets names each imported tab correctly
 * (File → Import → Upload → "Insert new sheet(s)").
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const src = (f: string) => JSON.parse(readFileSync(join(root, 'data/source', f), 'utf8'))
const outDir = join(root, 'data/google-sheets')
mkdirSync(outDir, { recursive: true })

type Cell = string | number | boolean | null | undefined

function csvCell(v: Cell): string {
  if (v === null || v === undefined) return ''
  const s = typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function writeCsv(tab: string, header: string[], rows: Cell[][]) {
  const lines = [header, ...rows].map((r) => r.map(csvCell).join(','))
  writeFileSync(join(outDir, `${tab}.csv`), lines.join('\n') + '\n', 'utf8')
  console.log(`  ${tab}.csv  (${rows.length} rows)`)
}

// ---------- helpers ----------
function colorCode(name: string): string {
  const words = name.trim().split(/\s+/)
  return words.length > 1
    ? words
        .map((w) => w[0])
        .join('')
        .toUpperCase()
    : name.slice(0, 3).toUpperCase()
}
/** Colour codes for one product, made unique (Dusty Blue / Deep Blue would both be "DB"). */
function colorCodes(names: string[]): Map<string, string> {
  const used = new Set<string>()
  const out = new Map<string, string>()
  for (const name of names) {
    let code = colorCode(name)
    for (let i = 2; used.has(code); i++) code = colorCode(name) + i
    used.add(code)
    out.set(name, code)
  }
  return out
}
// ---------- Products + Inventory ----------
interface SrcProduct {
  id: number
  handle: string
  title: string
  sku: string
  category: string
  style: string
  fabric: string
  colors: { name: string; hex: string }[]
  sizes: string[]
  price_pkr: number
  compare_at_price_pkr: number | null
  stock_status: string
  delivery_note: string
  badges: string[]
  description: string
  details: string[]
  care: string[]
  images: string[]
  /** Optional: a small number puts the product first in "New arrivals". Default is id x 10. */
  sort_order?: number
}
const products: SrcProduct[] = src('products.json').products

/** Every variant starts with this many in stock. These are PLACEHOLDERS: type the real counts into the Inventory tab. */
const PLACEHOLDER_STOCK = 6

const productRows = products.map((p) => [
  p.id,
  p.handle,
  p.title,
  p.sku,
  p.category,
  p.style,
  p.fabric,
  p.colors.map((c) => c.name).join(','),
  p.colors.map((c) => c.hex).join(','),
  p.sizes.join(','),
  p.price_pkr,
  p.compare_at_price_pkr ?? '',
  p.stock_status,
  p.delivery_note,
  p.badges.join(','),
  p.description,
  p.details.join('|'),
  p.care.join('|'),
  p.images.map((i) => '/' + i.replace(/^\//, '')).join('|'),
  p.badges.includes('Best Seller') || p.badges.includes('New'),
  true,
  p.sort_order ?? p.id * 10,
  '',
])
writeCsv(
  'Products',
  [
    'id',
    'handle',
    'title',
    'sku',
    'category',
    'style',
    'fabric',
    'colors',
    'color_hex',
    'sizes',
    'price',
    'compare_at_price',
    'stock_status',
    'delivery_note',
    'badges',
    'description',
    'details',
    'care',
    'images',
    'featured',
    'active',
    'sort_order',
    'model_note',
  ],
  productRows,
)

const inventoryRows: Cell[][] = []
for (const p of products) {
  const madeToOrder = p.stock_status === 'made_to_order'
  const codes = colorCodes(p.colors.map((c) => c.name))
  for (const c of p.colors) {
    for (const size of p.sizes) {
      const stock = madeToOrder ? 0 : PLACEHOLDER_STOCK
      inventoryRows.push([
        `${p.sku}-${codes.get(c.name)}-${size}`,
        p.handle,
        c.name,
        size,
        stock,
        madeToOrder,
      ])
    }
  }
}
writeCsv('Inventory', ['variant_sku', 'handle', 'color', 'size', 'stock', 'allow_backorder'], inventoryRows)

// ---------- Collections ----------
interface SrcCollection {
  handle: string
  title: string
  rule: string
}
const srcCollections: SrcCollection[] = src('collections.json')
const tile: Record<string, string> = {
  'everyday-office': 'everyday-office-800x1066.jpg',
  occasion: 'occasion-800x1066.jpg',
  'umrah-prayer': 'umrah-prayer-800x1066.jpg',
}
const descriptions: Record<string, string> = {
  'new-in': 'The latest arrivals from TipTop Abaya House.',
  everyday: 'Easy abayas for university, errands and family visits.',
  office: 'Polished, structured abayas for the working day.',
  'everyday-office': 'Comfortable, polished abayas that move from the morning commute to the evening out.',
  occasion: 'Embroidered and statement abayas for weddings, Eid and special evenings.',
  'umrah-prayer': 'Easy abayas and prayer sets made for Umrah, Hajj and daily prayer.',
}
function ruleToFilter(rule: string): [string, string] {
  if (rule.startsWith('compare_at_price')) return ['compare_at_price', '']
  const [field, ...rest] = rule.split('=')
  return [field.trim(), rest.join('=').trim()]
}
const homeTiles = ['everyday-office', 'occasion', 'umrah-prayer']
const order = ['new-in', 'everyday-office', 'everyday', 'office', 'occasion', 'umrah-prayer']
const collectionList = [
  ...srcCollections.map((c) => ({ handle: c.handle, title: c.title, filter: ruleToFilter(c.rule) })),
  {
    handle: 'everyday-office',
    title: 'Everyday & Office',
    filter: ['category', 'Everyday,Office'] as [string, string],
  },
]
writeCsv(
  'Collections',
  [
    'handle',
    'title',
    'description',
    'filter_field',
    'filter_value',
    'tile_image',
    'show_on_home',
    'sort_order',
  ],
  collectionList
    .sort((a, b) => order.indexOf(a.handle) - order.indexOf(b.handle))
    .map((c) => [
      c.handle,
      c.title,
      descriptions[c.handle] ?? '',
      c.filter[0],
      c.filter[1],
      tile[c.handle] ? `/banners/categories/${tile[c.handle]}` : '',
      homeTiles.includes(c.handle),
      (order.indexOf(c.handle) + 1) * 10,
    ]),
)

// ---------- Banners ----------
writeCsv(
  'Banners',
  [
    'id',
    'placement',
    'desktop_image',
    'mobile_image',
    'eyebrow',
    'heading',
    'subheading',
    'button_text',
    'button_link',
    'active',
    'sort_order',
    'overlay',
  ],
  [
    [
      'hero-1',
      'hero',
      '/banners/desktop/hero-1-1600x800.jpg',
      '/banners/mobile/hero-1-720x900.jpg',
      'New collection',
      'The new collection',
      'Premium abayas from TipTop Abaya House.',
      'Shop new in',
      '/collections/new-in',
      true,
      10,
      false,
    ],
    [
      'hero-2',
      'hero',
      '/banners/desktop/hero-2-1600x800.jpg',
      '/banners/mobile/hero-2-720x900.jpg',
      'Embroidered abayas',
      'Soft peach, hand-embroidered',
      'Floral detailing for every special occasion.',
      'Shop occasion wear',
      '/collections/occasion',
      true,
      20,
      false,
    ],
    [
      'hero-3',
      'hero',
      '/banners/desktop/hero-3-1600x800.jpg',
      '/banners/mobile/hero-3-720x900.jpg',
      'Everyday & office',
      'Made for every day',
      'Easy, polished abayas for the daily routine.',
      'Shop everyday & office',
      '/collections/everyday-office',
      true,
      30,
      false,
    ],
    [
      'promo-1',
      'promo',
      '',
      '',
      'Free delivery',
      'Free delivery on orders over Rs 5,000',
      'Cash on Delivery available anywhere in Pakistan.',
      'Shop all abayas',
      '/collections/all',
      true,
      10,
      false,
    ],
  ],
)

// ---------- Settings ----------
const instagramImages = [
  'abaya-006-royal-blue-1',
  'abaya-007-maroon-1',
  'abaya-033-gold-1',
  'abaya-029-emerald-1',
  'abaya-021-lilac-1',
  'abaya-015-emerald-1',
]
const settings: Cell[][] = [
  ['store_name', 'TipTop Abaya House', 'Shown in the header and in emails.'],
  ['store_tagline', 'Premium Quality', ''],
  ['store_email', '', 'Public contact e-mail shown in the footer (optional).'],
  [
    'order_notify_email',
    '',
    'New-order e-mails go here. Leave empty to use the Google account that owns the script.',
  ],
  [
    'whatsapp_number',
    '923116177782',
    'Optional. Your own number, only used by the TipTop menu "Open WhatsApp chat with customer" (digits, e.g. 923001234567).',
  ],
  ['phone_display', '+92 311 6177782', 'Phone number shown in the footer, e.g. 0300 1234567 (optional).'],
  ['business_hours', 'Mon–Sat, 11am – 8pm', 'Shown in the footer.'],
  ['delivery_fee', 200, 'Delivery charge per order in PKR.'],
  [
    'free_delivery_threshold',
    5000,
    'Orders at or above this subtotal (PKR) ship free. Use 0 to disable free delivery.',
  ],
  ['cod_fee', 0, 'Extra charge for Cash on Delivery in PKR (0 = none).'],
  ['hijab_addon_price', 499, 'Price of the optional matching hijab, per abaya, in PKR.'],
  [
    'announcement_1',
    'Free delivery on orders over Rs 5,000',
    'Announcement bar rotates through announcement_1 to 3. Leave blank to skip one.',
  ],
  ['announcement_2', 'Cash on Delivery available nationwide', ''],
  ['announcement_3', 'Free Delivery in Karachi', ''],
  [
    'store_address',
    'House # 1001, Block-8, Azizabad, F.B Area Near Moor Park, Karachi',
    'Shop address shown in the footer and in the search-engine data (optional).',
  ],
  [
    'instagram_url',
    'https://www.instagram.com/tiptopabayahouse.pk',
    'Your Instagram profile link. The Instagram section on the home page shows only when this is filled in.',
  ],
  [
    'facebook_url',
    'https://www.facebook.com/tiptopabaya',
    'Optional. Icon shows in the footer when filled in.',
  ],
  [
    'tiktok_url',
    'https://www.tiktok.com/search?q=Tiptop%20abaya%20house',
    'Optional. Icon shows in the footer when filled in. Replace with your profile link (https://www.tiktok.com/@yourname).',
  ],
  [
    'youtube_url',
    'https://www.youtube.com/@tiptopabayahouse',
    'Optional. Icon shows in the footer when filled in.',
  ],
  ...instagramImages.map(
    (img, i) =>
      [
        `instagram_${i + 1}_image`,
        `/products/images/${img}.jpg`,
        i === 0
          ? 'Home-page Instagram grid. Replace with your own photo links (Cloudinary / ImgBB) or /products/images/... paths.'
          : '',
      ] as Cell[],
  ),
  ...instagramImages.map(
    (_, i) =>
      [
        `instagram_${i + 1}_link`,
        '',
        i === 0 ? 'Link opened when the photo is tapped (a specific post). Falls back to instagram_url.' : '',
      ] as Cell[],
  ),
  [
    'bank_name',
    '',
    'Bank transfer details. Leave all four blank to hide the Bank transfer option at checkout.',
  ],
  ['bank_account_title', '', ''],
  ['bank_account_number', '', ''],
  ['bank_iban', '', ''],
  ['jazzcash_number', '', 'Leave blank to hide the JazzCash option at checkout.'],
  ['jazzcash_title', '', 'Account holder name.'],
  ['easypaisa_number', '', 'Leave blank to hide the Easypaisa option at checkout.'],
  ['easypaisa_title', '', 'Account holder name.'],
  ['courier_name', '', 'Courier used (shown on the Track page).'],
  [
    'courier_tracking_url',
    '',
    'Tracking link. Use {tracking} where the tracking number goes, e.g. https://courier.example/track?cn={tracking}',
  ],
  [
    'default_delivery_days',
    '4\u20136',
    'Delivery estimate (working days) for cities that are not in the Cities tab.',
  ],
  [
    'dispatch_days',
    '2\u20133',
    'Working days to dispatch a ready-to-ship order. Added to the city delivery time for the estimate.',
  ],
  ['made_to_order_days', '10\u201312', 'Working days (including delivery) for made-to-order items.'],
  ['allow_other_cities', true, 'TRUE = customers can order from a city not in the Cities tab ("Other").'],
  [
    'home_seo_text',
    'TipTop Abaya House is a Pakistani abaya brand offering premium everyday, office, occasion and Umrah abayas. Order online with Cash on Delivery anywhere in Pakistan, and get help from our chat before and after you order.',
    'Collapsible text at the bottom of the home page (good for search engines).',
  ],
]
writeCsv('Settings', ['key', 'value', 'note'], settings)

// ---------- Orders / Reviews / Newsletter (headers only) ----------
writeCsv(
  'Orders',
  [
    'order_id',
    'created_at',
    'status',
    'customer_name',
    'phone',
    'email',
    'city',
    'address',
    'notes',
    'items_json',
    'subtotal',
    'delivery_fee',
    'cod_fee',
    'discount',
    'total',
    'payment_method',
    'payment_ref',
    'source',
    'tracking_number',
    'admin_notes',
    'user_id',
    'advance_amount',
    'advance_method',
    'balance_due',
    'payment_status',
    'payment_screenshot',
  ],
  [],
)
writeCsv(
  'Reviews',
  [
    'id',
    'product_handle',
    'name',
    'city',
    'rating',
    'text',
    'photo_url',
    'verified',
    'approved',
    'created_at',
  ],
  [],
)
writeCsv('Newsletter', ['email', 'created_at', 'source'], [])
// Customer accounts (passwords are stored only as salted hashes) and the on-site chat
writeCsv(
  'Users',
  [
    'user_id',
    'email',
    'name',
    'phone',
    'password_hash',
    'salt',
    'city',
    'address',
    'created_at',
    'last_login',
    'status',
  ],
  [],
)
writeCsv('Chats', ['msg_id', 'user_id', 'name', 'email', 'sender', 'message', 'created_at', 'read'], [])

// ---------- Cities ----------
const cities: [string, string, string][] = [
  ['Karachi', 'Sindh', '2-3'],
  ['Hyderabad', 'Sindh', '3-4'],
  ['Sukkur', 'Sindh', '3-5'],
  ['Larkana', 'Sindh', '4-5'],
  ['Nawabshah', 'Sindh', '4-5'],
  ['Mirpur Khas', 'Sindh', '4-5'],
  ['Lahore', 'Punjab', '2-3'],
  ['Faisalabad', 'Punjab', '2-4'],
  ['Rawalpindi', 'Punjab', '2-3'],
  ['Multan', 'Punjab', '3-4'],
  ['Gujranwala', 'Punjab', '2-4'],
  ['Sialkot', 'Punjab', '2-4'],
  ['Sargodha', 'Punjab', '3-4'],
  ['Bahawalpur', 'Punjab', '3-5'],
  ['Sheikhupura', 'Punjab', '2-4'],
  ['Gujrat', 'Punjab', '2-4'],
  ['Jhelum', 'Punjab', '3-4'],
  ['Sahiwal', 'Punjab', '3-4'],
  ['Rahim Yar Khan', 'Punjab', '3-5'],
  ['Okara', 'Punjab', '3-4'],
  ['Kasur', 'Punjab', '2-4'],
  ['Mandi Bahauddin', 'Punjab', '3-4'],
  ['Dera Ghazi Khan', 'Punjab', '4-5'],
  ['Wah Cantt', 'Punjab', '3-4'],
  ['Islamabad', 'Islamabad Capital Territory', '2-3'],
  ['Peshawar', 'Khyber Pakhtunkhwa', '3-4'],
  ['Mardan', 'Khyber Pakhtunkhwa', '3-5'],
  ['Abbottabad', 'Khyber Pakhtunkhwa', '3-5'],
  ['Mingora (Swat)', 'Khyber Pakhtunkhwa', '4-6'],
  ['Kohat', 'Khyber Pakhtunkhwa', '4-5'],
  ['Bannu', 'Khyber Pakhtunkhwa', '4-6'],
  ['Dera Ismail Khan', 'Khyber Pakhtunkhwa', '4-6'],
  ['Mansehra', 'Khyber Pakhtunkhwa', '4-5'],
  ['Charsadda', 'Khyber Pakhtunkhwa', '3-5'],
  ['Nowshera', 'Khyber Pakhtunkhwa', '3-5'],
  ['Quetta', 'Balochistan', '4-6'],
  ['Gwadar', 'Balochistan', '6-8'],
  ['Turbat', 'Balochistan', '6-8'],
  ['Khuzdar', 'Balochistan', '5-7'],
  ['Chaman', 'Balochistan', '5-7'],
  ['Muzaffarabad', 'Azad Kashmir', '4-6'],
  ['Mirpur', 'Azad Kashmir', '3-5'],
  ['Kotli', 'Azad Kashmir', '4-6'],
  ['Rawalakot', 'Azad Kashmir', '5-7'],
  ['Gilgit', 'Gilgit-Baltistan', '5-7'],
  ['Skardu', 'Gilgit-Baltistan', '6-8'],
  ['Hunza', 'Gilgit-Baltistan', '6-8'],
]
// En dash (not "-") on purpose: Google Sheets turns "2-3" into the date 3 February when importing or typing.
const dash = (range: string) => range.replace('-', '\u2013')
writeCsv(
  'Cities',
  ['city', 'province', 'delivery_days', 'cod_available'],
  cities.map(([c, p, d]) => [c, p, dash(d), true]),
)

console.log(`\nDone. Files written to ${outDir}`)
