import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseCatalog } from '../../src/lib/catalog'

/**
 * The browser renders from the catalogue that was already validated here at build time, so the first page
 * does not have to run the (comparatively heavy) schema validation. `catalog.snapshot.json` stays as the raw copy.
 */
export function writeParsedSnapshot(root: string, raw: unknown): void {
  writeFileSync(join(root, 'src/data/catalog.parsed.json'), JSON.stringify(parseCatalog(raw)) + '\n')
}
