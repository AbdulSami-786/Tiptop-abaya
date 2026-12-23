# TipTop SEO: code mein kya lagana hai

## 1. Redirects (sab se zaroori)
`seo-redirects.mjs` ko project root mein rakhein. `next.config` mein:

```js
import { seoRedirects } from "./seo-redirects.mjs";

// nextConfig object ke andar:
async redirects() {
  return [...seoRedirects];
},
```
Agar `redirects()` pehle se hai to `...seoRedirects` usi array mein add karein.
Deploy ke baad check: /products/roselle-abaya ab /collections/all pe jana chahiye.

## 2. llms.txt
`llms.txt` ko `public/llms.txt` mein rakhein.

## 3. Claude Code (ya apne editor AI) ko yeh prompt dein

```
TipTop project mein yeh SEO fixes karo:
1. Live site pe placeholders dikh rahe hain: /pages/about ("Add your founding story"),
   /pages/shipping ("+92 3XX XXXXXXX", "available / not available"),
   /pages/returns ("exchange only / final sale — edit", "[7]").
   Mujh se asli values poochho, khud se mat banao.
2. Raw HTML mein product/landing pages ka <main> sirf loading skeleton hai aur asli content
   hidden div mein aata hai. Jis loading.tsx ki wajah se ye ho raha hai usay public SEO pages
   (home, products, collections, landing pages) se hatao.
3. Product meta description mein "a embroidered" ko "an embroidered" karo (vowel check).
4. Product titles 60 characters ke andar rakho: "{name} – Rs {price} | TipTop Abaya".
5. Organization/ClothingStore schema mein sameAs (Instagram, Facebook) aur telephone add karo,
   asli values mujh se le kar.
```

## 4. Google (code se bahar, ranking ke liye zaroori)
1. Search Console: domain property add karein, Cloudflare DNS se verify karein,
   sitemap.xml submit karein, home aur landing pages pe "Request indexing".
2. Bing Webmaster Tools: Search Console se import (Bing kuch AI search ko feed karta hai).
3. Google Business Profile: agar dukaan ya pickup address hai to banayein
   ("abaya store" aur "abaya karachi" ke map results ke liye).
4. Instagram, Facebook, WhatsApp Business bio mein website link.
5. Customers se Google reviews mangwayein. Fake reviews bilkul nahi.
