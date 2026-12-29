import { StrictMode, startTransition, useEffect, useState } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import '@fontsource/noto-nastaliq-urdu/400.css'
import './index.css'
import { App, loadPage } from './App'
import { fetchLiveCatalog, isApiConfigured } from './lib/api'
import type { Catalog } from './lib/types'
import { PAGES, resolveRoute, type PageName } from './routes'

/** The catalogue the ready-made HTML was built from. The first render must use the same one. */
async function builtCatalog(): Promise<Catalog> {
  if (import.meta.env.DEV) return (await import('./lib/snapshot')).snapshotCatalog.catalog
  const { href } = document.querySelector<HTMLLinkElement>('link[data-catalog]')!
  const load = async () => {
    const res = await fetch(href)
    if (!res.ok) throw new Error(`catalogue: ${res.status}`)
    return (await res.json()) as Catalog
  }
  return load().catch(load)
}

const content = (c: Catalog) => JSON.stringify({ ...c, generatedAt: '' })

/** Shows the built page at once, then today's prices and stock from the Sheet. */
function Live({ built }: { built: Catalog }) {
  const [catalog, setCatalog] = useState(built)
  useEffect(() => {
    if (!isApiConfigured) return
    let shown = content(built)
    let asked = 0
    const refresh = () => {
      if (document.hidden || Date.now() - asked < 10_000) return
      asked = Date.now()
      fetchLiveCatalog()
        .then((live) => {
          const next = content(live)
          if (live.products.length === 0 || next === shown) return
          shown = next
          startTransition(() => setCatalog(live))
        })
        .catch(() => {
          // the Sheet cannot be reached: the last copy stays, and the server checks every order anyway
        })
    }
    refresh()
    // someone who comes back to an open tab (from WhatsApp, Instagram …) also gets today's prices and stock
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [built])
  return <App catalog={catalog} />
}

// after a new deployment an open tab may ask for a file that no longer exists: load the new site, once
window.addEventListener('vite:preloadError', (event) => {
  const last = Number(sessionStorage.getItem('tt.reloaded') ?? 0)
  if (Date.now() - last < 60_000) return
  event.preventDefault()
  sessionStorage.setItem('tt.reloaded', String(Date.now()))
  window.location.reload()
})

async function start() {
  const root = document.getElementById('root')!
  const catalog = await builtCatalog()
  const path = window.location.pathname
  await loadPage(resolveRoute(path.length > 1 ? path.replace(/\/+$/, '') : path, catalog).page)
  const app = (
    <StrictMode>
      <BrowserRouter>
        <Live built={catalog} />
      </BrowserRouter>
    </StrictMode>
  )
  if (root.firstElementChild) hydrateRoot(root, app)
  else createRoot(root).render(app)

  // the other pages, once this one is done, so the next tap opens without waiting
  const next: PageName[] = ['product', 'collection', 'checkout', 'order', 'cart']
  const idle = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 2000))
  window.addEventListener('load', () => idle(() => next.forEach((name) => void PAGES[name]())), {
    once: true,
  })
  if (document.readyState === 'complete') idle(() => next.forEach((name) => void PAGES[name]()))
}

void start()
