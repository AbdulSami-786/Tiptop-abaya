import { StrictMode } from 'react'
import { renderToString } from 'react-dom/server'
import { StaticRouter } from 'react-router'
import { App, loadPage } from './App'
import { headTags } from './lib/seo/metadata'
import type { Catalog } from './lib/types'
import { PAGES, resolveRoute, type PageName } from './routes'

export { absoluteUrl } from './lib/env'
export { sitemapEntries, staticPaths } from './routes'

/** Used only while building (scripts/prerender.ts): turns every page into ready-made HTML. */
export const loadAllPages = () => Promise.all((Object.keys(PAGES) as PageName[]).map(loadPage))

const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function renderPage(path: string, catalog: Catalog) {
  const { head, page } = resolveRoute(path, catalog)
  const tags = headTags(head).map(
    ([tag, attrs]) =>
      `<${tag} ${Object.entries(attrs)
        .map(([k, v]) => `${k}="${escape(v)}"`)
        .join(' ')} data-page="">`,
  )
  return {
    page,
    head: [`<title>${escape(head.title)}</title>`, ...tags].join('\n    '),
    html: renderToString(
      <StrictMode>
        <StaticRouter location={path}>
          <App catalog={catalog} />
        </StaticRouter>
      </StrictMode>,
    ),
  }
}
