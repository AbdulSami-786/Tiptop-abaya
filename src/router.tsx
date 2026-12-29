import {
  useCallback,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type AnchorHTMLAttributes,
  type ReactNode,
} from 'react'
import { Link as RouterLink, useLocation, useNavigate, useNavigationType } from 'react-router'

/** Links and navigation for the whole site, on top of react-router. */

interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  href: string
}

/** A link inside the site changes the page without a reload; any other address is a normal link. */
export function Link({ href, ...rest }: LinkProps) {
  return href.startsWith('/') ? <RouterLink to={href} {...rest} /> : <a href={href} {...rest} />
}

/** The current path without a slash at the end. */
export function usePathname(): string {
  const { pathname } = useLocation()
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') || '/' : pathname
}

export function useSearchParams(): URLSearchParams {
  const { search } = useLocation()
  return useMemo(() => new URLSearchParams(search), [search])
}

export function useRouter() {
  const navigate = useNavigate()
  const push = useCallback((href: string) => void navigate(href), [navigate])
  const replace = useCallback(
    (href: string, options: { scroll?: boolean } = {}) =>
      void navigate(href, { replace: true, state: options.scroll === false ? { keepScroll: true } : null }),
    [navigate],
  )
  return useMemo(() => ({ push, replace }), [push, replace])
}

/** A followed link starts at the top of the page, also when only the ?query changes. */
export function ScrollToTop() {
  const { key, state } = useLocation()
  const type = useNavigationType()
  const keep = type === 'POP' || (state as { keepScroll?: boolean } | null)?.keepScroll === true
  useEffect(() => {
    if (!keep) window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [key, keep])
  return null
}

const never = () => () => {}

/**
 * For content that depends on the ?query. The ready-made HTML is the same for every query, so it holds the fallback;
 * the browser replaces it as soon as the page has started.
 */
export function BrowserOnly({ fallback = null, children }: { fallback?: ReactNode; children: ReactNode }) {
  const started = useSyncExternalStore(
    never,
    () => true,
    () => false,
  )
  return <>{started ? children : fallback}</>
}
