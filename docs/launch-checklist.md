# Launch checklist: what you must fill in

Everything in the store works out of the box, but the **content is sample content**. Work through this list before you tell customers about the site.
Tick each box as you go.

---

## 1. Connect the Sheet (the shop cannot take orders until this is done)

- [ ] Create the Google Sheet and import the nine CSV files from `data/google-sheets/` ([apps-script/README.md](../apps-script/README.md), Part 1).
- [ ] Paste in `apps-script/Code.gs`, run **TipTop → First-time setup** (Part 2).
- [ ] Deploy as a **Web app** (Execute as _Me_, access _Anyone_) and copy the `/exec` URL (Part 3).
- [ ] Put the URL in `.env` / Vercel / Netlify as **`APPS_SCRIPT_URL`** (server-only, never with `NEXT_PUBLIC_`), and set **`NEXT_PUBLIC_API_URL`** to `/api/store`.
- [ ] Put your real address in **`NEXT_PUBLIC_SITE_URL`** (for example `https://www.yourstore.pk`).
- [ ] **Place one real test order** from your phone. Check that the order appears in **Orders**, that stock in **Inventory** went down, and that you got the email.
      Then cancel it with **TipTop → Cancel selected order and restock**.

## 2. Settings tab: your business details

| Setting                                                                           | Why it matters                                                                                                                                                                                                   | Done |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| `whatsapp_number`                                                                 | Optional. Only used by the admin menu _Open WhatsApp chat with customer_; the website no longer has any WhatsApp button                                                                                          | ☐    |
| `phone_display`                                                                   | Shown in the footer and on policy pages, e.g. `+92 300 1234567`                                                                                                                                                  | ☐    |
| `store_email` · `order_notify_email`                                              | Where new-order emails are sent                                                                                                                                                                                  | ☐    |
| `delivery_fee` · `free_delivery_threshold` · `cod_fee`                            | Sample values are Rs 200, Rs 5,000 and Rs 0. Change to your real charges                                                                                                                                         | ☐    |
| `hijab_addon_price`                                                               | Sample Rs 1,200. Set `0` to hide the add-on                                                                                                                                                                      | ☐    |
| `bank_*` · `jazzcash_*` · `easypaisa_*`                                           | **Empty on purpose.** Only Cash on Delivery shows at checkout until you fill these in                                                                                                                            | ☐    |
| `courier_name` · `courier_tracking_url`                                           | your courier's tracking page address with `{tracking}` where the number goes, e.g. `https://your-courier.example/track?id={tracking}` (check the real address on your courier's website). Shows on "Track order" | ☐    |
| `instagram_url`, `facebook_url`, `tiktok_url`                                     | The Instagram picture grid on the home page appears only when `instagram_url` is set (and the six `instagram_N_image` cells point to real pictures)                                                              | ☐    |
| `dispatch_days` · `default_delivery_days` · `made_to_order_days` · **Cities** tab | Drive the delivery estimate on product pages. Check them against your real courier times, and tick/untick `cod_available` per city                                                                               | ☐    |
| `announcement_1..3`                                                               | The strip at the top of every page                                                                                                                                                                               | ☐    |
| `home_seo_text`                                                                   | The "About" paragraph at the bottom of the home page                                                                                                                                                             | ☐    |

## 3. Products and photos

- [ ] The 336 products already use **your real photos, names, prices, fabrics, lengths and chest sizes** (from the WhatsApp group). Still drafts: **sizes (52–58), stock (6 per variant), categories and colour names**. Replace them in the **Products** and **Inventory** tabs (see [manage-your-store.md](manage-your-store.md)). Check each colour name against its photo, and confirm which lengths you really sell (the listed standard length is 54–58 in).
- [ ] Add fabric to each product (it is blank for now), and any badges such as `Best Seller` only when true.
- [ ] Check **prices, sizes, colours, fabric, care instructions** for every product.
- [ ] Check the **size guide** (`content/size-guide.md`): measurements in inches and the Urdu text.
- [ ] Review the **Banners** tab: the three hero banners have their words built into the pictures, so replace the pictures when you change the message. The **promo strip** says "Free delivery on orders over Rs 5,000" (matches the settings): edit it if your offer changes. Your three hero pictures are used as they are (the TipTop logo is part of the picture).
      _(The kit's promo picture advertised "Buy any 2 abayas, get 10% off". The store has no such discount, so that picture is not used. Do not advertise an offer you have not built into the prices.)_
- [ ] Review **Collections**: names, descriptions, which ones show as tiles on the home page.

## 4. Pages (`content/*.md`)

Anything in **[square brackets]** is a placeholder. Search the `content` folder for `[`:

- [ ] `about.md`: add your story.
- [ ] `returns-exchange.md`: decide the rules for made-to-order and sale items, the refund time, and how to request.
- [ ] `shipping.md`: confirm the delivery charge text, and whether you ship internationally.
- [ ] `privacy.md` and `terms.md`: these are **first drafts** that describe what this site really does. Fill in the brackets and have them **reviewed by someone qualified** before launch.
- [ ] `faq.md`: check every answer is true for your business.
- [ ] Where the Settings tab has a value (phone, delivery fee, free-delivery amount) the pages fill it in by themselves. Anything else you edit directly in the file.

## 5. Brand

- [ ] Logos in `public/brand/` (`logo-black.png`, `logo-white.png`), favicon and the share picture `og-share-1200x630.jpg` are the kit's. Replace them if you have final artwork.

## 6. Before you announce

- [ ] Open the live site on a phone and on a computer. Add an item, go through checkout, track the order.
- [ ] Check **Search**, a **filter**, the **size guide** and the **wishlist**.
- [ ] Run [PageSpeed Insights](https://pagespeed.web.dev) on your live address.
- [ ] Submit `https://your-domain/sitemap.xml` in **Google Search Console**.
- [ ] Share the Sheet only with people who need it. It holds customers' phone numbers and addresses.
- [ ] Make a copy of the Sheet (**File → Make a copy**) once a month.

## Good to know

- **Reviews are empty on purpose.** Nobody likes fake reviews. The "Loved by our customers" strip and the stars on products appear once you approve real reviews.
- **Link previews of single products.** When someone shares a _product_ link on WhatsApp/Facebook, the preview shows the store's general picture and title, not that product. See "Known limits" in the [README](../README.md).
- **If you change `Code.gs`,** redeploy as a **new version** (Deploy → Manage deployments → ✏️ → New version). Saving alone does not update the live site.
- [ ] After going live: add the site in **Google Search Console** (and Bing Webmaster Tools), then submit `https://your-domain/sitemap.xml`. If Google asks for an HTML tag, paste its code into `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION`.
- [ ] Create a free **Google Business Profile** for the Azizabad, Karachi address. It helps most for "abaya in Karachi" searches.
