/**
 * npm run product:js
 *
 * Writes product.js in the project root: every product (name, price, colour, size, images, stock) in one plain
 * JavaScript file, built from the catalogue snapshot (src/data/catalog.parsed.json).
 * Run `npm run snapshot` first if you want the file to reflect the live Google Sheet instead of the CSVs.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const parsed = JSON.parse(readFileSync(join(root, 'src/data/catalog.parsed.json'), 'utf8')) as {
  products: unknown[]
}

const date = new Date().toISOString().slice(0, 10)
const file = [
  `// TipTop Abaya House product catalog (${parsed.products.length} products), generated ${date} by "npm run product:js".`,
  '// Image files live in public/products/images/',
  '',
  `export const products = ${JSON.stringify(parsed.products, null, 2)};`,
  '',
  'export default products;',
  '',
].join('\n')

writeFileSync(join(root, 'product.js'), file)
console.log(`product.js written: ${parsed.products.length} products`)
