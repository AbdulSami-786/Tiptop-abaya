/**
 * Parses/normalises the catalogue returned by the Apps Script API (or built from the CSV snapshot).
 *
 * Every Sheet row is coerced into a clean object and then validated with zod. A bad row logs a
 * console warning and is skipped; it never crashes the page.
 */
import { z } from 'zod'
import { toBool, toList, toNum, toStr } from './coerce'
import type {
  Banner,
  Catalog,
  City,
  Collection,
  ProductDetails,
  Review,
  Settings,
  StoreCatalog,
  Variant,
} from './types'

type Row = Record<string, unknown>

export { toBool, toList, toNum, toStr }

// ---------- zod schemas (validate the normalised shape) ----------
const nonEmpty = z.string().min(1)

const variantSchema = z.object({
  sku: nonEmpty,
  color: z.string(),
  size: z.string(),
  stock: z.number().min(0),
  allowBackorder: z.boolean(),
})

const productSchema = z.object({
  id: z.number(),
  handle: nonEmpty,
  title: nonEmpty,
  sku: nonEmpty,
  category: z.string(),
  style: z.string(),
  fabric: z.string(),
  colors: z.array(z.object({ name: nonEmpty, hex: nonEmpty })),
  sizes: z.array(nonEmpty),
  price: z.number().positive(),
  compareAtPrice: z.number().positive().nullable(),
  stockStatus: z.enum(['ready_to_ship', 'made_to_order']),
  deliveryNote: z.string(),
  badges: z.array(z.string()),
  description: z.string(),
  details: z.array(z.string()),
  care: z.array(z.string()),
  images: z.array(nonEmpty),
  featured: z.boolean(),
  sortOrder: z.number(),
  modelNote: z.string(),
  variants: z.array(variantSchema),
})

const collectionSchema = z.object({
  handle: nonEmpty,
  title: nonEmpty,
  description: z.string(),
  filterField: z.string(),
  filterValue: z.string(),
  tileImage: z.string(),
  showOnHome: z.boolean(),
  sortOrder: z.number(),
})

const bannerSchema = z.object({
  id: nonEmpty,
  placement: z.enum(['hero', 'promo']),
  desktopImage: z.string(), // a promo may be text only
  mobileImage: z.string(),
  eyebrow: z.string(),
  heading: z.string(),
  subheading: z.string(),
  buttonText: z.string(),
  buttonLink: z.string(),
  overlay: z.boolean(),
  sortOrder: z.number(),
})

const reviewSchema = z.object({
  id: nonEmpty,
  productHandle: nonEmpty,
  name: nonEmpty,
  city: z.string(),
  rating: z.number().min(1).max(5),
  text: z.string(),
  photoUrl: z.string(),
  verified: z.boolean(),
  createdAt: z.string(),
})

const citySchema = z.object({
  city: nonEmpty,
  province: z.string(),
  deliveryDays: z.string(),
  codAvailable: z.boolean(),
})

// ---------- row mappers ----------
function warn(tab: string, index: number, err: z.ZodError) {
  const detail = err.issues.map((i) => `${i.path.join('.') || '(row)'}: ${i.message}`).join('; ')
  console.warn(`[catalog] ${tab} row ${index + 2} skipped: ${detail}`)
}

function mapVariant(r: Row): Variant {
  return {
    sku: toStr(r.variant_sku ?? r.sku),
    color: toStr(r.color),
    size: toStr(r.size),
    stock: Math.max(0, toNum(r.stock) ?? 0),
    allowBackorder: toBool(r.allow_backorder ?? r.allowBackorder),
  }
}

function mapProduct(r: Row, inventory: Map<string, Variant[]>): unknown {
  const names = toList(r.colors)
  const hexes = toList(r.color_hex)
  const handle = toStr(r.handle)
  const price = toNum(r.price)
  const compare = toNum(r.compare_at_price)
  const status = toStr(r.stock_status)
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
  const inlineVariants = Array.isArray(r.variants) ? (r.variants as Row[]).map(mapVariant) : null
  return {
    id: toNum(r.id) ?? 0,
    handle,
    title: toStr(r.title),
    sku: toStr(r.sku),
    category: toStr(r.category),
    style: toStr(r.style),
    fabric: toStr(r.fabric),
    colors: names.map((name, i) => ({ name, hex: hexes[i] || '#cccccc' })),
    sizes: toList(r.sizes),
    price: price ?? 0,
    compareAtPrice: compare !== undefined && price !== undefined && compare > price ? compare : null,
    stockStatus: status === 'made_to_order' ? 'made_to_order' : 'ready_to_ship',
    deliveryNote: toStr(r.delivery_note),
    badges: toList(r.badges),
    description: toStr(r.description),
    details: toList(r.details, '|'),
    care: toList(r.care, '|'),
    images: toList(r.images, '|'),
    featured: toBool(r.featured),
    sortOrder: toNum(r.sort_order) ?? 0,
    modelNote: toStr(r.model_note),
    variants: inlineVariants ?? inventory.get(handle) ?? [],
  }
}

function mapSettings(raw: unknown): Settings {
  const out: Settings = {}
  if (Array.isArray(raw)) {
    for (const row of raw as Row[]) {
      const key = toStr(row.key)
      if (key) out[key] = toStr(row.value)
    }
  } else if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw as Row)) out[k] = toStr(v)
  }
  return out
}

/** Row has no `active` column (already filtered by the API) or its checkbox is ticked. */
const visible = (r: Row): boolean => r.active === undefined || toBool(r.active)

function parseRows<T>(
  tab: string,
  rows: unknown,
  map: (r: Row) => unknown,
  schema: z.ZodType<T>,
  keep: (r: Row) => boolean = () => true,
): T[] {
  if (!Array.isArray(rows)) return []
  const out: T[] = []
  rows.forEach((row, i) => {
    if (!row || typeof row !== 'object') return
    if (!keep(row as Row)) return
    const res = schema.safeParse(map(row as Row))
    if (res.success) out.push(res.data)
    else warn(tab, i, res.error)
  })
  return out
}

/** Accepts the API response (`products` already carry `variants`) or raw tabs (`inventory` joined here). */
/** Leaves out the long texts that only the product page shows (over a third of the catalogue's size). */
export function toStoreCatalog(catalog: Catalog): StoreCatalog {
  return {
    ...catalog,
    products: catalog.products.map((p) => {
      const { description, details, care, modelNote, ...rest } = p
      void [description, details, care, modelNote]
      return rest
    }),
  }
}

export function parseCatalog(raw: unknown): Catalog {
  if (!raw || typeof raw !== 'object') throw new Error('Catalogue response is not an object')
  const d = raw as Row

  const inventory = new Map<string, Variant[]>()
  if (Array.isArray(d.inventory)) {
    for (const row of d.inventory as Row[]) {
      const handle = toStr(row.handle)
      const v = variantSchema.safeParse(mapVariant(row))
      if (!handle || !v.success) continue
      inventory.set(handle, [...(inventory.get(handle) ?? []), v.data])
    }
  }

  const products: ProductDetails[] = parseRows(
    'Products',
    d.products,
    (r) => mapProduct(r, inventory),
    productSchema,
    visible, // column absent (API output) = visible; blank/FALSE checkbox = hidden
  ).sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)

  const collections: Collection[] = parseRows(
    'Collections',
    d.collections,
    (r) => ({
      handle: toStr(r.handle),
      title: toStr(r.title),
      description: toStr(r.description),
      filterField: toStr(r.filter_field).toLowerCase(),
      filterValue: toStr(r.filter_value),
      tileImage: toStr(r.tile_image),
      showOnHome: toBool(r.show_on_home),
      sortOrder: toNum(r.sort_order) ?? 0,
    }),
    collectionSchema,
  ).sort((a, b) => a.sortOrder - b.sortOrder)

  const banners: Banner[] = parseRows(
    'Banners',
    d.banners,
    (r) => ({
      id: toStr(r.id),
      placement: toStr(r.placement).toLowerCase(),
      desktopImage: toStr(r.desktop_image),
      mobileImage: toStr(r.mobile_image),
      eyebrow: toStr(r.eyebrow),
      heading: toStr(r.heading),
      subheading: toStr(r.subheading),
      buttonText: toStr(r.button_text),
      buttonLink: toStr(r.button_link),
      overlay: toBool(r.overlay),
      sortOrder: toNum(r.sort_order) ?? 0,
    }),
    bannerSchema,
    visible,
  ).sort((a, b) => a.sortOrder - b.sortOrder)

  const reviews: Review[] = parseRows(
    'Reviews',
    d.reviews,
    (r) => ({
      id: toStr(r.id),
      productHandle: toStr(r.product_handle),
      name: toStr(r.name),
      city: toStr(r.city),
      rating: toNum(r.rating) ?? 0,
      text: toStr(r.text),
      photoUrl: toStr(r.photo_url),
      verified: toBool(r.verified),
      createdAt: toStr(r.created_at),
    }),
    reviewSchema,
    (r) => r.approved === undefined || toBool(r.approved),
  )

  const cities: City[] = parseRows(
    'Cities',
    d.cities,
    (r) => ({
      city: toStr(r.city),
      province: toStr(r.province),
      deliveryDays: toStr(r.delivery_days),
      codAvailable: toBool(r.cod_available, true),
    }),
    citySchema,
  )

  return {
    products,
    collections,
    banners,
    reviews,
    cities,
    settings: mapSettings(d.settings),
    generatedAt: toStr(d.generated_at ?? d.generatedAt) || new Date().toISOString(),
  }
}
