/**
 * npm run content
 *
 * Reads the Markdown pages in /content and writes src/data/content.generated.json ({ "about": "...", ... }), so the
 * website (server and browser) can use them without reading files at run time. Runs before `dev` and `build`.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const dir = join(root, 'content')
const out: Record<string, string> = {}
for (const f of readdirSync(dir)
  .filter((n) => n.endsWith('.md'))
  .sort()) {
  out[f.replace(/\.md$/, '')] = readFileSync(join(dir, f), 'utf8')
}
mkdirSync(join(root, 'src/data'), { recursive: true })
writeFileSync(join(root, 'src/data/content.generated.json'), JSON.stringify(out, null, 2) + '\n')
console.log(`content: ${Object.keys(out).length} pages → src/data/content.generated.json`)
