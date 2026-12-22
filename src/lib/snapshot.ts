import parsedJson from '@/data/catalog.parsed.json'
import type { Catalog } from './types'

/**
 * The catalogue captured at build time (`npm run snapshot`), already validated and normalised
 * (`npm run snapshot:parse`). The app renders from this first, then refreshes from the API, so the site
 * still works if the API is slow or down.
 */
export const snapshotCatalog: { catalog: Catalog } = { catalog: parsedJson as unknown as Catalog }

/** The raw (Sheet-shaped) copy, loaded only if it is ever needed. */
export const loadSnapshotRaw = async (): Promise<unknown> =>
  (await import('@/data/catalog.snapshot.json')).default
