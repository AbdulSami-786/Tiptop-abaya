import type { MetadataRoute } from 'next'
import { absoluteUrl } from '@/lib/env'

/** /robots.txt: search engines may read everything except private or empty pages. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: [
          '/api/',
          '/cart',
          '/checkout',
          '/order/',
          '/account',
          '/login',
          '/signup',
          '/wishlist',
          '/search',
          '/track',
        ],
      },
    ],
    sitemap: absoluteUrl('/sitemap.xml'),
    host: absoluteUrl('/').replace(/\/$/, ''),
  }
}
