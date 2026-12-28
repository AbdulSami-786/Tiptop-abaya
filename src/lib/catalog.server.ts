import 'server-only'
import { cache } from 'react'
import { isAppsScriptUrl } from '../../server/appsScriptRelay'
import { appsScriptUrl } from '../../server/config'
import { parseCatalog } from './catalog'
import { readSettings } from './settings'
import { snapshotCatalog } from './snapshot'
import type { Catalog } from './types'

/** Used when CATALOG_REVALIDATE_SECONDS is not set, and always when the Sheet cannot be reached. */
const SHORT_REVALIDATE_SECONDS = 300

/**
 * How long the server keeps a copy of the Sheet before asking again. Next.js uses the lower of this and the page's own
 * `export const revalidate` (86400), so this setting decides.
 *
 * Default 5 minutes. Set CATALOG_REVALIDATE_SECONDS=86400 in Vercel ONLY after the Apps Script change check
 * (apps-script/SiteRevalidate.gs) is installed and pinging /api/revalidate, because from then on the site learns about
 * Sheet changes from that ping instead of from the timer. Removing the variable goes back to 5 minutes.
 */
export function catalogRevalidateSeconds(): number {
  const n = Number(process.env.CATALOG_REVALIDATE_SECONDS)
  return Number.isInteger(n) && n >= 60 && n <= 86400 ? n : SHORT_REVALIDATE_SECONDS
}

/**
 * The catalogue for server-rendered pages. Asks the Google Sheet (through the server-only APPS_SCRIPT_URL), tagged
 * 'catalog' so /api/revalidate can refresh it on demand. If the Sheet cannot be reached, the copy saved at build time
 * (`npm run snapshot`) is used so the site never goes blank.
 */
export const getCatalog = cache(async (): Promise<Catalog> => {
  const url = appsScriptUrl()
  if (!isAppsScriptUrl(url)) return snapshotCatalog.catalog
  try {
    const res = await fetch(`${url.trim()}?action=catalog`, {
      next: { revalidate: catalogRevalidateSeconds(), tags: ['catalog'] },
      signal: AbortSignal.timeout(20_000),
    })
    if (res.ok) {
      const catalog = parseCatalog(await res.json())
      if (catalog.products.length > 0) return catalog
    }
  } catch (err) {
    console.error('[catalog] could not load the live catalogue, using the saved copy:', err)
  }
  await retrySoon(url.trim())
  return snapshotCatalog.catalog
})

/**
 * A page built from the saved copy must not be kept for 24 hours. Next.js gives a page the lowest `revalidate` of the
 * fetches it makes, so this small 5-minute fetch makes the page try the Sheet again in 5 minutes (as before).
 */
async function retrySoon(base: string) {
  try {
    await fetch(`${base}?action=ping`, {
      next: { revalidate: SHORT_REVALIDATE_SECONDS },
      signal: AbortSignal.timeout(5_000),
    })
  } catch {
    // the interval is already lowered when the fetch starts, so a failure here changes nothing
  }
}

export const getSettings = cache(async () => readSettings((await getCatalog()).settings))
