import 'server-only'
import { cache } from 'react'
import { isAppsScriptUrl } from '../../server/appsScriptRelay'
import { appsScriptUrl } from '../../server/config'
import { parseCatalog } from './catalog'
import { readSettings } from './settings'
import { snapshotCatalog } from './snapshot'
import type { Catalog } from './types'

/** How long the server keeps a copy of the Sheet before asking again (the Sheet itself also caches for 5 minutes). */
const CATALOG_REVALIDATE_SECONDS = 300 // pages must repeat this as a plain number: export const revalidate = 300

/**
 * The catalogue for server-rendered pages. Asks the Google Sheet (through the server-only APPS_SCRIPT_URL) and keeps
 * the answer for 5 minutes, so pages are rebuilt in the background when you change the Sheet. If the Sheet cannot be
 * reached, the copy saved at build time (`npm run snapshot`) is used so the site never goes blank.
 */
export const getCatalog = cache(async (): Promise<Catalog> => {
  const url = appsScriptUrl()
  if (isAppsScriptUrl(url)) {
    try {
      const res = await fetch(`${url.trim()}?action=catalog`, {
        next: { revalidate: CATALOG_REVALIDATE_SECONDS, tags: ['catalog'] },
        signal: AbortSignal.timeout(20_000),
      })
      if (res.ok) {
        const catalog = parseCatalog(await res.json())
        if (catalog.products.length > 0) return catalog
      }
    } catch (err) {
      console.error('[catalog] could not load the live catalogue, using the saved copy:', err)
    }
  }
  return snapshotCatalog.catalog
})

export const getSettings = cache(async () => readSettings((await getCatalog()).settings))
