# TipTop Abaya House: online store

A fast, mobile-first store for **TipTop Abaya House** (Pakistan, PKR, Cash on Delivery nationwide).

- **Front end:** **React 19 + Vite** (every page is written as ready-made HTML at build time, for SEO) + TypeScript + Tailwind CSS. No UI kit, a small set of dependencies.
- **Database and admin panel:** a **Google Sheet** (Products, Inventory, Orders, Settings …).
- **API:** a **Google Apps Script** web app bound to that Sheet ([apps-script/Code.gs](apps-script/Code.gs)).
- **Hosting:** Vercel. Pages are plain files; the browser loads today's prices and stock from the Sheet (kept for 10 seconds). No ISR is used.

> **Two guides for the shop owner (no coding needed)**
>
> - [docs/manage-your-store.md](docs/manage-your-store.md): add products, change prices and stock, handle orders, from Google Sheets.
> - [docs/launch-checklist.md](docs/launch-checklist.md): everything you must fill in before going live.

---

## 1. Run it on your computer

You need **Node.js 20.12 or newer** ([nodejs.org](https://nodejs.org)).

```bash
npm install
npx playwright install chromium   # one time, only needed for the end-to-end tests
npm run dev                        # http://localhost:3000
```

Without any configuration the store runs on the sample catalogue in `data/google-sheets/*.csv`, and **orders, tracking,
newsletter sign-ups and reviews are simulated** in development, so you can click through the whole shop without touching a
real Sheet. In a production build the simulation is switched off: until you connect the Sheet, checkout says
"Online ordering is not available yet".

| Command                  | What it does                                                                                                                                                                      |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`            | Development server with hot reload                                                                                                                                                |
| `npm run build`          | Production build into `dist/`: WebP images, scripts, one HTML file per page, `sitemap.xml` and `robots.txt`                                                                       |
| `npm start`              | Runs the production build (after `npm run build`) on http://localhost:3000                                                                                                        |
| `npm run typecheck`      | TypeScript check                                                                                                                                                                  |
| `npm run lint`           | ESLint                                                                                                                                                                            |
| `npm test`               | Unit tests (Vitest): prices and totals, filters, phone numbers, catalogue parsing, checkout validation, and the Apps Script itself                                                |
| `npm run e2e`            | Browser smoke tests (Playwright): home → product → add to cart → checkout                                                                                                         |
| `npm run products:split` | Turns the design list in `data/source/products.by-design.json` into one product per photo (`data/source/products.json`)                                                           |
| `npm run sheets:csv`     | Regenerates the sample CSVs in `data/google-sheets/` from `data/source/`                                                                                                          |
| `npm run sheets:seed`    | Copies those CSVs into the bottom of `apps-script/Code.gs`, so the Sheet menu can build every tab by itself (run after `sheets:csv`, then paste `Code.gs` into Apps Script again) |
| `npm run snapshot`       | Saves the catalogue (from your Sheet if `APPS_SCRIPT_URL` is set, else from the CSVs) into `src/data/`                                                                            |
| `npm run format`         | Prettier                                                                                                                                                                          |

## 2. Connect your Google Sheet (about 20 minutes)

Follow **[apps-script/README.md](apps-script/README.md)** step by step. In short:

1. Create a Google Sheet and import the nine CSV files from `data/google-sheets/` as tabs.
2. Paste [apps-script/Code.gs](apps-script/Code.gs) into **Extensions → Apps Script**, run the one-time setup from the **TipTop** menu.
3. **Deploy → New deployment → Web app** (Execute as: _Me_, Who has access: _Anyone_). Copy the `/exec` URL.
4. Put that URL in [server/config.ts](server/config.ts) (`DEFAULT_APPS_SCRIPT_URL`). No `.env` file is needed; the `NEXT_PUBLIC_API_URL` default is already `/api/store`.

**The Google address stays on the server.** The browser only calls the website's own `/api/store`; a tiny server function
([api/store.ts](api/store.ts), which uses [server/store.ts](server/store.ts); it runs the same way on Vercel and with `npm run dev`) forwards it to Google using the address in `server/config.ts`, which only server code imports (an `APPS_SCRIPT_URL` environment variable, if set, overrides it). It forwards only the known
actions (catalogue, track, order, newsletter, review, accounts, chat), limits the size, and never passes a Google error page to the visitor.
The browser bundle contains no Google address. Note that `server/config.ts` is committed, so keep the repository private.
Prices are never trusted from the browser: the script re-reads every price and the stock from the Sheet when an order arrives.

> If you change `Code.gs` later, use **Deploy → Manage deployments → ✏️ → Version: New version → Deploy**.
> Saving the file alone does **not** update the live web app.

## 3. Deploy to Vercel

1. Push this folder to a GitHub repository.
2. On [vercel.com](https://vercel.com): **Add New → Project →** pick the repository. Vercel reads [vercel.json](vercel.json)
   (framework Vite, output folder `dist`). Nothing else to configure.
3. Under **Settings → Environment Variables** add (for Production):
   - Nothing is needed for the Apps Script address: it is written in `server/config.ts`.
   - `NEXT_PUBLIC_SITE_URL` = your final address, for example `https://www.tiptopabaya.pk` (no trailing slash). **Needed for correct SEO links.**
   - Optional: `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION` and `NEXT_PUBLIC_BING_SITE_VERIFICATION` (the codes Google Search Console and Bing Webmaster Tools give you)
4. **Deploy.** Then add your domain under **Settings → Domains**.
5. Submit `https://your-domain/sitemap.xml` in Google Search Console.

**How catalogue updates reach the site.** Visitors get the newest catalogue from the Sheet within a minute, usually in seconds
(the page first shows the copy saved at build time, then refreshes it). Google results and WhatsApp previews read the
ready-made HTML, so there a changed price or a new product shows up after the next deploy. Photos you add to `public/products/images/` and
text changes in `content/*.md` need a new deploy (push to GitHub). To refresh the saved copy automatically, create a
**Deploy Hook** in Vercel and call it whenever you want (for example from a Google Sheets menu item or a weekly schedule).
Photos given as full links (Cloudinary, ImgBB …) do not need a deploy.

## 4. Folder tree

```
.
├── api/                    store.ts: the only server function on Vercel (/api/store)
├── apps-script/            Google Apps Script API (Code.gs), manifest and setup guide
├── content/                Markdown pages: about, FAQ, shipping, returns, size guide, privacy, terms
├── data/
│   ├── google-sheets/      Sample CSVs for the Sheet tabs (import these, or use the TipTop menu)
│   └── source/             Product and collection source data, plus the original banner artwork
├── docs/                   Guides for the shop owner (manage-your-store, launch-checklist)
├── e2e/                    Playwright browser tests
├── public/                 Static files: brand/, banners/, products/images/ (JPG sources; WebP made at build)
├── scripts/                Build helpers: prerender (HTML pages, sitemap), content, images, snapshot, Sheet CSVs, Code.gs seed, product split
├── server/                 Server code behind /api/store: forwarder to Google (hides the Apps Script URL), Meta Conversions API
├── src/
│   ├── routes.ts           Which address shows which page, with its title and structured data
│   ├── App.tsx · main.tsx  The site, and its start in the browser (entry-server.tsx: during the build)
│   ├── components/         layout/ (header, footer, menus, chat button) and ui/ (Button, Badge, Drawer …)
│   ├── features/           home · collection · product · reviews · cart · checkout · track · wishlist · account · chat · landing · pages
│   ├── hooks/              useModal (focus trap, Esc, scroll lock), useQueryParams
│   ├── lib/                pricing, filters, phone, delivery, catalogue parsing, API client, seo/ (metadata, structured data, keyword pages)
│   ├── providers/          AppProviders, StoreProvider and the store context
│   ├── store/              Zustand stores: cart, wishlist, auth, recently viewed, last order, UI
│   └── data/               Catalogue snapshot (raw + pre-validated), image manifest, generated page text
├── tests/                  Vitest unit tests (+ a fake Google environment that runs the real Code.gs)
├── tailwind.config.ts      Brand design tokens (ivory, ink, gold …)
├── index.html · vite.config.ts
├── vercel.json             Redirects, headers and rewrites
└── .env.example
```

## 5. Routes

`/` home · `/collections/:handle` (`all`, `new-in`, `sale` …) · `/products/:handle` · `/search?q=` · `/cart` · `/checkout` ·
`/order/:orderId` · `/track` · `/wishlist` · `/login` · `/signup` · `/account` · `/pages/:slug` (about, faq, shipping, returns, size-guide, privacy, terms) · keyword pages such as `/abaya-in-karachi` · 404.

Collection filters live in the address bar (`?size=54&color=Black&fabric=Nida&min=3000&max=8000&sort=price-asc`), so any filtered list can be shared.

## 6. How it is built to stay safe and fast

- **Never trust the browser.** The cart sends only SKUs and quantities. `Code.gs` recomputes prices, delivery, COD fee and
  stock under a lock, so two people cannot buy the last piece. This is covered by tests that run the real script against a fake Sheet.
- **Spam protection.** A hidden honeypot field on the order, review and newsletter forms, a per-phone order limit, request size limit and rate-limited order tracking.
  Tracking needs the order number **and** the phone number.
- **Accounts and chat.** Customers can sign up, log in, keep their delivery details and see their orders, and chat with the store.
  Passwords are never stored: `Code.gs` keeps only a salted, repeatedly-hashed value, the login is a signed token that expires
  after 30 days and stops working when the password changes, wrong passwords are rate-limited, and "My orders" and the chat are
  matched by account id only (never by e-mail or phone). The token is sent in the request body, never in a URL. Guests can still order.
  Replies are typed in the **Chats** tab (or **TipTop → Reply to the selected website chat…**). Without an API URL, `npm run dev` and
  the end-to-end tests use a browser-only simulation (`src/lib/mockAuth.ts`, never included in a production build).
- **Fast first screen.** Pages are code-split; the cart, search and menu load on first use; fonts and the hero picture are preloaded;
  images are responsive WebP; the catalogue is validated at build time rather than in the visitor's browser.
- **Accessible.** Keyboard operable, visible focus, skip link, labelled forms with inline errors, focus-trapped dialogs, reduced-motion respected.
- **SEO.** Per-page titles, descriptions and canonical links, Product, BreadcrumbList, FAQPage, Organization and WebSite structured data,
  `sitemap.xml` and `robots.txt` (cart, checkout, wishlist, search and order pages are `noindex`, and `robots.txt` also keeps crawlers out of them and out of `/track`).

## 7. Test results (measured on this build)

| Check                                                  | Result                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run typecheck` · `npm run lint` · `npm run build` | all pass                                                                                                                                                                                                                                                                                   |
| `npm test`                                             | 167 tests pass (they were also checked by deliberately breaking the code, which made them fail)                                                                                                                                                                                            |
| `npm run e2e`                                          | 16 pass (desktop 1280px and Pixel 5 mobile)                                                                                                                                                                                                                                                |
| Page layout at 360 / 768 / 1440 px                     | no horizontal scrolling and no console errors on home, collection, product, cart, checkout, wishlist, FAQ, size guide, about, track, search and 404                                                                                                                                        |
| Lighthouse mobile: Accessibility                       | **100** on home, collection, product, FAQ, cart, checkout                                                                                                                                                                                                                                  |
| Lighthouse mobile: SEO                                 | **100** on public pages (cart and checkout score 66 on purpose: they are `noindex`)                                                                                                                                                                                                        |
| Lighthouse mobile: Best practices                      | **100**                                                                                                                                                                                                                                                                                    |
| Layout shift (CLS)                                     | **0** on every page tested                                                                                                                                                                                                                                                                 |
| Lighthouse mobile: Performance                         | **Varies between about 60 and 96 from run to run on the developer's busy laptop** (best runs 87–96; the median of five was 68–75) because the simulated phone competes with other programs. Run [PageSpeed Insights](https://pagespeed.web.dev) on your live URL for a trustworthy number. |

## 8. Known limits (please read)

- **Search engines.** Every page is pre-rendered HTML with its own title, description, canonical link, share preview (WhatsApp / Facebook) and structured data (Product, Breadcrumb, FAQ, a local clothing store in Karachi). Keyword pages such as `/abaya-in-karachi`, `/best-abaya-in-pakistan` and `/black-abaya` are defined in `src/lib/seo/landings.ts`; edit that file to change their text. Nobody can promise a Google ranking: submit the sitemap, keep the Sheet's products and photos complete, and allow a few weeks.
- **`Code.gs` has been tested against an in-memory imitation of Google Sheets, not against Google itself.** Follow the
  verification steps in [apps-script/README.md](apps-script/README.md) (place one test order, check stock goes down) before launch.
- **Real photos, names, prices, fabrics and sizes; draft stock and colour names.** The store ships with your 342 products (every photo is its own product, except one abaya shown front and back) and your three hero banners. Each product's **name, price, fabric, length and chest are your real figures** from the WhatsApp group (`data/source/design-details.json`, updated 23 Dec 2026; a product is named after its website name plus a number, e.g. "Classic Abaya 001", and its WhatsApp design name is shown as "Design: Belt Cut Dana"). **Each abaya has one size, its standard length (54, 56 or 58).** **Stock (6 per variant), colour names and categories are still drafts**: colour names were matched to the photos by eye and may need small corrections. Edit them in the Sheet (or in `data/source/products.json`, then `npm run sheets:csv` and `npm run snapshot`). To add new designs: put the photos in `public/products/images` as `abaya-NNN-colour-1.jpg`, add the design to `data/source/products.by-design.json` and `design-details.json`, then run `npm run products:split`, `sheets:csv`, `sheets:seed`, `images` and `snapshot`. Delivery days and the text in `content/*.md` (things in `[square brackets]`) are also samples. See the checklist.
- **Reviews start empty** on purpose. No fake reviews are shown; the section appears once you approve real ones.
