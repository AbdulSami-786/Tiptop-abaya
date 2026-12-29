import { lazy, useEffect, useMemo, type ComponentType, type ReactNode } from 'react'
import { HydratedGate } from '@/components/HydratedGate'
import { JsonLd } from '@/components/JsonLd'
import { SiteLayout } from '@/components/layout/SiteLayout'
import { formatPrice } from '@/lib/format'
import { headTags, type Head } from '@/lib/seo/metadata'
import { storeLd, websiteLd } from '@/lib/seo/structuredData'
import type { Catalog } from '@/lib/types'
import { AppProviders } from '@/providers/AppProviders'
import { useStore } from '@/providers/storeContext'
import { BrowserOnly, ScrollToTop, usePathname } from '@/router'
import { PAGES, resolveRoute, type PageName } from '@/routes'

type PageComponent = ComponentType<Record<string, unknown>>
type Load = () => Promise<{ default: PageComponent }>

/** Pages whose code is already here are shown at once, without a loading state in between. */
const ready: Partial<Record<PageName, PageComponent>> = {}
const lazyPages = Object.fromEntries(
  Object.entries(PAGES).map(([name, load]) => [name, lazy(load as unknown as Load)]),
) as unknown as Record<PageName, PageComponent>

export async function loadPage(name: PageName): Promise<void> {
  ready[name] = (await (PAGES[name] as unknown as Load)()).default
}

/** Keeps the title, share preview and canonical link right while the visitor moves through the site. */
function useHead(head: Head) {
  useEffect(() => {
    document.title = head.title
    document.head.querySelectorAll('[data-page]').forEach((el) => el.remove())
    for (const [tag, attrs] of headTags(head)) {
      const el = document.createElement(tag)
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
      el.dataset.page = ''
      document.head.appendChild(el)
    }
  }, [head])
}

function CurrentPage() {
  const path = usePathname()
  const { catalog } = useStore()
  const route = useMemo(() => resolveRoute(path, catalog), [path, catalog])
  useHead(route.head)
  const Page = ready[route.page] ?? lazyPages[route.page]
  let page: ReactNode = <Page {...route.props} />
  if (route.waitFor === 'saved') page = <HydratedGate>{page}</HydratedGate>
  if (route.waitFor === 'query') page = <BrowserOnly>{page}</BrowserOnly>
  return (
    <>
      {route.jsonLd && <JsonLd data={route.jsonLd} />}
      {page}
    </>
  )
}

/** "Rs 2,000 - Rs 25,000" from the catalogue, or undefined when there are no products. */
function priceRange(prices: number[]): string | undefined {
  if (!prices.length) return undefined
  return `${formatPrice(Math.min(...prices))} - ${formatPrice(Math.max(...prices))}`
}

function StoreJsonLd() {
  const { catalog, settings: s } = useStore()
  const store = storeLd({
    name: s.name,
    description:
      'Abaya house in Karachi selling black, embroidered, open-front, butterfly and Umrah abayas online across Pakistan with cash on delivery.',
    address: s.address,
    phone: s.phoneDisplay,
    email: s.email,
    sameAs: Object.values(s.social).filter(Boolean),
    priceRange: priceRange(catalog.products.map((p) => p.price)),
  })
  return <JsonLd data={[store, websiteLd(s.name)]} />
}

/** The whole site. The browser and the build (entry-server.tsx) render exactly this, inside their own router. */
export function App({ catalog }: { catalog: Catalog }) {
  return (
    <AppProviders catalog={catalog}>
      <ScrollToTop />
      <StoreJsonLd />
      <SiteLayout>
        <CurrentPage />
      </SiteLayout>
    </AppProviders>
  )
}
