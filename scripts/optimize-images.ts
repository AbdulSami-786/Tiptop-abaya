/**
 * npm run images
 *
 * Creates responsive WebP copies next to every JPG/PNG under public/products and public/banners
 * (name-400.webp, name-800.webp …) and writes src/data/image-manifest.json so <Img> knows which exist.
 * The original JPGs stay as the fallback. Already-generated files are skipped, so re-runs are fast.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, relative } from 'node:path'
import sharp from 'sharp'

const root = process.cwd()
const publicDir = join(root, 'public')
const SCAN = ['products', 'banners']
const WIDTHS = [400, 800, 1200, 1600, 1920]
/**
 * The product photos are only ~576–896 px wide, but a phone (2–3x pixel density) or the product page on a desktop shows
 * them larger than that. The browser's own stretching is blurry, so we also make 1.5x and 2x versions here with a
 * Lanczos resize and a light sharpen, which looks much cleaner. Photos under this width get the extra sizes.
 */
const UPSCALE_BELOW = 1200
const UPSCALE_FACTORS = [1.5, 2]
const QUALITY = { products: 88, other: 85 }
const EXT = new Set(['.jpg', '.jpeg', '.png'])
// The logos are 1359px wide but shown at under 160px, so they only get small variants.
const LOGOS = [
  { file: 'brand/logo-black.png', widths: [160, 320, 480] },
  { file: 'brand/logo-white.png', widths: [160, 320, 480] },
]

function* walk(dir: string): Generator<string> {
  if (!existsSync(dir)) return
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) yield* walk(p)
    else if (EXT.has(extname(name).toLowerCase())) yield p
  }
}

interface Entry {
  width: number
  height: number
  widths: number[]
  /** Short fingerprint of the photo. Added to its URL (?v=) so a replaced photo is never served from a browser's old copy. */
  v: string
}

const fingerprint = (file: string) => createHash('md5').update(readFileSync(file)).digest('hex').slice(0, 8)

async function main() {
  const manifest: Record<string, Entry> = {}
  let made = 0
  let skipped = 0

  for (const folder of SCAN) {
    for (const file of walk(join(publicDir, folder))) {
      const meta = await sharp(file).metadata()
      const width = meta.width ?? 0
      const height = meta.height ?? 0
      if (!width || !height) continue
      const isProduct = relative(publicDir, file).split('\\').join('/').startsWith('products/')
      const upscaled =
        isProduct && width < UPSCALE_BELOW ? UPSCALE_FACTORS.map((f) => Math.round(width * f)) : []
      const widths = [...WIDTHS.filter((w) => w < width), width, ...upscaled]
      const base = file.slice(0, -extname(file).length)
      const srcTime = statSync(file).mtimeMs

      for (const w of widths) {
        const target = `${base}-${w}.webp`
        if (existsSync(target) && statSync(target).mtimeMs >= srcTime) {
          skipped++
          continue
        }
        mkdirSync(dirname(target), { recursive: true })
        let img = sharp(file).resize({ width: w, kernel: 'lanczos3', withoutEnlargement: w <= width })
        if (w > width) img = img.sharpen({ sigma: 0.8, m1: 0.6, m2: 1.4 })
        await img.webp({ quality: isProduct ? QUALITY.products : QUALITY.other, effort: 5 }).toFile(target)
        made++
      }
      manifest['/' + relative(publicDir, file).split('\\').join('/')] = {
        width,
        height,
        widths,
        v: fingerprint(file),
      }
    }
  }

  for (const logo of LOGOS) {
    const file = join(publicDir, logo.file)
    if (!existsSync(file)) continue
    const meta = await sharp(file).metadata()
    const base = file.slice(0, -extname(file).length)
    for (const w of logo.widths) {
      const target = `${base}-${w}.webp`
      if (existsSync(target) && statSync(target).mtimeMs >= statSync(file).mtimeMs) {
        skipped++
        continue
      }
      await sharp(file).resize({ width: w }).webp({ quality: 85, effort: 4 }).toFile(target)
      made++
    }
    manifest['/' + logo.file] = {
      width: meta.width ?? 0,
      height: meta.height ?? 0,
      widths: logo.widths,
      v: fingerprint(file),
    }
  }

  const outFile = join(root, 'src/data/image-manifest.json')
  mkdirSync(dirname(outFile), { recursive: true })
  writeFileSync(outFile, JSON.stringify(manifest, null, 1) + '\n')
  console.log(
    `images: ${Object.keys(manifest).length} sources, ${made} WebP files written, ${skipped} up to date`,
  )
}

main().catch((e) => {
  console.error('images failed:', e)
  process.exit(1)
})
