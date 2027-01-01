/**
 * npm run products:split
 *
 * One photo = one product. The first photo set was grouped as 40 designs with one photo per colour (and a few with
 * several photos of the same colour). The shop owner says every photo is a different design, so this turns each photo
 * into its own product with a single colour and a single image, and numbers them 001, 002 ...
 *
 * Reads data/source/products.by-design.json (the design list, saved on the first run) and writes
 * data/source/products.json. The real name, price, fabric, length and chest of each design come from
 * data/source/design-details.json (design id N matches the photos abaya-NNN-*.jpg). A design flagged
 * "group_photos" (for example the front and the back of the same abaya) stays ONE product with all its photos.
 * Products listed in data/source/removed-products.json are left out, but keep their number, so no other SKU changes.
 * After this run `npm run sheets:csv && npm run sheets:seed`.
 */
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const original = join(root, 'data/source/products.by-design.json')
const target = join(root, 'data/source/products.json')
if (!existsSync(original)) copyFileSync(target, original)

interface Color {
  name: string
  hex: string
}
interface Src {
  id: number
  handle: string
  title: string
  sku: string
  style: string
  fabric: string
  price_pkr: number
  colors: Color[]
  sizes: string[]
  badges: string[]
  description: string
  details: string[]
  images: string[]
  group_photos?: boolean
  [k: string]: unknown
}
interface DesignDetail {
  id: number
  name: string
  website_name: string
  price_pkr: number
  fabric: string
  length_in: number | null
  chest_in: number | null
  /** Set when the design is sold as a set, e.g. 4. The "Hijab: sold separately" line is then left out. */
  pieces?: number
  /** Extra selling point, e.g. handmade work. Shown in the description and the details. */
  work?: string
  /** The scarf comes free. The site then hides the paid "Add matching hijab" option (see includesFreeScarf). */
  free_scarf?: boolean
}
const detailById = new Map<number, DesignDetail>(
  (
    JSON.parse(readFileSync(join(root, 'data/source/design-details.json'), 'utf8')) as {
      designs: DesignDetail[]
    }
  ).designs.map((d) => [d.id, d]),
)
const file = JSON.parse(readFileSync(original, 'utf8')) as { products: Src[]; [k: string]: unknown }

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
const pad = (n: number) => String(n).padStart(3, '0')

const removed = new Map(
  (
    JSON.parse(readFileSync(join(root, 'data/source/removed-products.json'), 'utf8')) as {
      sku: string
      title: string
    }[]
  ).map((r) => [r.sku, r.title]),
)

const out: Src[] = []
let seq = 0
for (const design of file.products) {
  const detail = detailById.get(design.id)
  if (!detail) throw new Error(`No real details for design ${design.id} in design-details.json`)
  const { group_photos, ...base } = design
  // one product per photo, or one product with every photo when they show the same garment
  const groups = group_photos ? [design.images] : design.images.map((image) => [image])
  for (const images of groups) {
    // abaya-010-black-3.jpg  ->  colour slug "black"
    const m = /^abaya-\d+-(.+)-\d+\.jpg$/.exec(images[0].split('/').pop() ?? '')
    const color = design.colors.find((c) => slug(c.name) === m?.[1])
    if (!color) throw new Error(`No colour for ${images[0]} in design ${design.id}`)
    seq += 1
    const n = pad(seq)
    const title = `${detail.website_name} ${n}`
    const removedTitle = removed.get(`TT-ABY-${n}`)
    if (removedTitle !== undefined) {
      if (removedTitle !== title) throw new Error(`TT-ABY-${n} is "${title}", not "${removedTitle}"`)
      removed.delete(`TT-ABY-${n}`)
      continue
    }
    // The size is the standard length, e.g. "58": each abaya is one size, chosen by the shop owner.
    const size = String(detail.length_in ?? '')
    const measures = [
      detail.length_in ? `Length: ${detail.length_in}` : '',
      detail.chest_in ? `Chest: ${detail.chest_in}` : '',
    ].filter(Boolean)
    const sizeNote = detail.chest_in
      ? `length ${detail.length_in}, chest ${detail.chest_in}`
      : `length ${detail.length_in}`
    const extras = [
      detail.fabric && `${detail.fabric} fabric.`,
      detail.work && `${detail.work}.`,
      detail.pieces && `${detail.pieces}-piece set.`,
      detail.free_scarf && 'Scarf free with this abaya.',
    ]
      .filter(Boolean)
      .join(' ')
    out.push({
      ...base,
      id: seq,
      handle: `${slug(title)}`,
      title,
      sku: `TT-ABY-${n}`,
      fabric: detail.fabric,
      price_pkr: detail.price_pkr,
      colors: [color],
      sizes: size ? [size] : design.sizes,
      description: `${title} from TipTop Abaya House, in ${color.name}. ${extras} Available in size ${size} (${sizeNote}).`,
      details: [
        `Design: ${detail.name}`,
        `Style: ${design.style}`,
        ...(detail.work ? [`Work: ${detail.work}`] : []),
        ...(detail.fabric ? [`Fabric: ${detail.fabric}`] : []),
        `Colour: ${color.name}`,
        ...measures,
        detail.free_scarf
          ? 'Scarf: free'
          : detail.pieces
            ? `Set: ${detail.pieces} pieces`
            : 'Hijab: sold separately',
      ],
      images,
    })
  }
}

if (removed.size) throw new Error(`Removed products not found: ${[...removed.keys()].join(', ')}`)
const handles = new Set(out.map((p) => p.handle))
if (handles.size !== out.length) throw new Error('Duplicate handles')
writeFileSync(target, JSON.stringify({ ...file, products: out }, null, 2) + '\n', 'utf8')
console.log(`products: ${file.products.length} designs → ${out.length} single-photo products`)
