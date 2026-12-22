/**
 * npm run products:split
 *
 * One photo = one product. The first photo set was grouped as 40 designs with one photo per colour (and a few with
 * several photos of the same colour). The shop owner says every photo is a different design, so this turns each photo
 * into its own product with a single colour and a single image, and numbers them 001, 002 ...
 *
 * Reads data/source/products.by-design.json (the original 40-design list, saved on the first run) and writes
 * data/source/products.json. After this run `npm run sheets:csv && npm run sheets:seed`.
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
  colors: Color[]
  sizes: string[]
  badges: string[]
  description: string
  details: string[]
  images: string[]
  [k: string]: unknown
}
const file = JSON.parse(readFileSync(original, 'utf8')) as { products: Src[]; [k: string]: unknown }

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
const pad = (n: number) => String(n).padStart(3, '0')

const out: Src[] = []
let seq = 0
for (const design of file.products) {
  const prefix = design.title.replace(/\s+\d+$/, '')
  for (const image of design.images) {
    // abaya-010-black-3.jpg  ->  colour slug "black"
    const m = /^abaya-\d+-(.+)-\d+\.jpg$/.exec(image.split('/').pop() ?? '')
    const color = design.colors.find((c) => slug(c.name) === m?.[1])
    if (!color) throw new Error(`No colour for ${image} in ${design.handle}`)
    seq += 1
    const n = pad(seq)
    // "Black Abaya" must not be the name of a white abaya: the colour word is replaced by the photo's real colour
    const name = prefix.replace(/\bBlack\b/, color.name)
    const title = `${name} ${n}`
    out.push({
      ...design,
      id: seq,
      handle: `${slug(name)}-${n}`,
      title,
      sku: `TT-ABY-${n}`,
      colors: [color],
      description: `${title} from TipTop Abaya House, in ${color.name}. Choose your length by size and see the size guide for measurements.`,
      details: design.details.map((d) => (d.startsWith('Colours:') ? `Colour: ${color.name}` : d)),
      images: [image],
    })
  }
}

const handles = new Set(out.map((p) => p.handle))
if (handles.size !== out.length) throw new Error('Duplicate handles')
writeFileSync(target, JSON.stringify({ ...file, products: out }, null, 2) + '\n', 'utf8')
console.log(`products: ${file.products.length} designs → ${out.length} single-photo products`)
