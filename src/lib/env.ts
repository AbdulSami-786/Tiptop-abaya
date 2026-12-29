/**
 * Public configuration. vite.config.ts puts the values of a fixed list of NEXT_PUBLIC_ variables into the browser code. It
 * must see them written out in full (process.env.NEXT_PUBLIC_X), which is why they are not read through a helper.
 * The real Google Apps Script address is NOT here: it is the server-only APPS_SCRIPT_URL (see server/appsScriptRelay.ts).
 */

/** '/api/store' = the site's own relay to the Sheet. Empty = development simulation with the sample catalogue. */
export const API_URL: string = (process.env.NEXT_PUBLIC_API_URL ?? '/api/store').trim()

const raw = (process.env.NEXT_PUBLIC_SITE_URL ?? '').trim()
const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : ''

/** Final public address, no trailing slash. Used for canonical links, the sitemap and social previews. */
export const SITE_URL: string = (raw || vercel || 'http://localhost:3000').replace(/\/$/, '')

export const IS_DEV: boolean = process.env.NODE_ENV === 'development'

export function absoluteUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path
  return `${SITE_URL}${path.startsWith('/') ? path : `/${path}`}`
}
