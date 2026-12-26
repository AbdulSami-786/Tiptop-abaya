/**
 * npm run snapshot
 *
 * Writes src/data/catalog.snapshot.json, the catalogue the site renders from before the API answers.
 *  - With NEXT_PUBLIC_API_URL set (in .env or the environment): fetches the live catalogue from Apps Script.
 *  - Without it: builds the same structure from data/google-sheets/*.csv (handy for local development).
 *
 * Inactive products and unapproved reviews are removed here too, so the snapshot never contains them.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { csvToObjects } from './lib/csv'
import { parseCatalog } from '../src/lib/catalog'
import { appsScriptUrl } from '../server/config'
import { writeParsedSnapshot } from './lib/parsedSnapshot'

const root = process.cwd()
const out = join(root, 'src/data/catalog.snapshot.json')

for (const f of ['.env', '.env.local']) {
  try {
    process.loadEnvFile(join(root, f))
  } catch {
    /* file not present */
  }
}
// The real Apps Script address is the server-side APPS_SCRIPT_URL. A full https NEXT_PUBLIC_API_URL still works as before.
const direct = (process.env.NEXT_PUBLIC_API_URL ?? '').trim()
const apiUrl = appsScriptUrl().trim() || (/^https:\/\//.test(direct) ? direct : '')

type Row = Record<string, unknown>
const truthy = (v: unknown) =>
  ['true', '1', 'yes', 'y'].includes(
    String(v ?? '')
      .trim()
      .toLowerCase(),
  )
/** A blank checkbox cell counts as unticked (hidden), exactly like the Apps Script. */
const ticked = (v: unknown) => v === undefined || truthy(v)

function fromCsv(): Row {
  const dir = join(root, 'data/google-sheets')
  const tab = (name: string): Record<string, string>[] => {
    const file = join(dir, `${name}.csv`)
    return existsSync(file) ? csvToObjects(readFileSync(file, 'utf8')) : []
  }
  const settings: Record<string, string> = {}
  for (const r of tab('Settings')) if (r.key) settings[r.key] = r.value ?? ''
  return {
    ok: true,
    generated_at: new Date().toISOString(),
    products: tab('Products'),
    inventory: tab('Inventory'),
    collections: tab('Collections'),
    banners: tab('Banners'),
    reviews: tab('Reviews'),
    cities: tab('Cities'),
    settings,
  }
}

async function fromApi(): Promise<Row> {
  const url = `${apiUrl}${apiUrl.includes('?') ? '&' : '?'}action=catalog`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`API responded ${res.status}`)
  const data = (await res.json()) as Row
  if (data.ok === false) throw new Error(String(data.error ?? 'API returned an error'))
  return data
}

function publicOnly(raw: Row): Row {
  const rows = (k: string) => (Array.isArray(raw[k]) ? (raw[k] as Row[]) : [])
  return {
    ...raw,
    products: rows('products').filter((p) => ticked(p.active)),
    banners: rows('banners').filter((b) => ticked(b.active)),
    reviews: rows('reviews').filter((r) => ticked(r.approved)),
  }
}

async function main() {
  const source = apiUrl ? 'Apps Script API' : 'data/google-sheets/*.csv'
  console.log(`Building catalogue snapshot from ${source} …`)
  const raw = publicOnly(apiUrl ? await fromApi() : fromCsv())
  const catalog = parseCatalog(raw) // validates and warns about bad rows
  if (!catalog.products.length) throw new Error('No valid products found: not writing an empty snapshot.')
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, JSON.stringify(raw, null, 1) + '\n')
  console.log(
    `  ${catalog.products.length} products, ${catalog.collections.length} collections, ` +
      `${catalog.banners.length} banners, ${catalog.reviews.length} reviews, ${catalog.cities.length} cities`,
  )
  writeParsedSnapshot(root, raw)
  console.log(`  wrote ${out} (+ catalog.parsed.json)`)
}

main().catch((e) => {
  console.error('Snapshot failed:', e instanceof Error ? e.message : e)
  // Keep the build going with the existing snapshot rather than breaking a deploy because the API blinked.
  process.exit(existsSync(out) && apiUrl ? 0 : 1)
})
