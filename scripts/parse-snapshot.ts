/** npm run snapshot:parse: rebuilds src/data/catalog.parsed.json from src/data/catalog.snapshot.json (runs before dev and build). */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { writeParsedSnapshot } from './lib/parsedSnapshot'

const root = process.cwd()
writeParsedSnapshot(root, JSON.parse(readFileSync(join(root, 'src/data/catalog.snapshot.json'), 'utf8')))
console.log('parsed snapshot written: src/data/catalog.parsed.json')
