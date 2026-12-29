# Google Sheet + Apps Script setup

This is the whole "backend" of the store. The Google Sheet is your database and admin panel; the Apps Script is a small API
that the website talks to. Everything is free. Set aside about 30 minutes.

```
Website (React)  ⇄  Apps Script web app  ⇄  Google Sheet "TipTop Store"
```

---

## Part 1: Create the Sheet and its data

1. Go to <https://sheets.google.com> and click **Blank spreadsheet**. Name it **TipTop Store**.

> **Easiest way, no CSV files:** skip the rest of Part 1. Do **Part 2** first (paste the script), reload the Sheet, then click
> **TipTop → 1. Create all tabs (first time)**. It builds all nine tabs with the right headers and fills in the starter data
> (342 products, one per photo, collections, banners, settings, cities and one stock row per colour and size). Tabs that already have data are never
> touched, so it is safe to click again. Then edit everything right in the Sheet. When you add a new product or colour later,
> click **TipTop → 2. Add missing Inventory rows from Products…** and it creates the stock rows for you.
>
> The CSV way below does the same thing by hand, if you prefer it.

2. Import the nine CSV files from `data/google-sheets/`, one at a time:
   **File → Import → Upload** → drag the file in → set:
   - **Import location:** `Insert new sheet(s)` (not "Replace")
   - **Separator type:** `Comma` (or "Detect automatically")
   - **Convert text to numbers, dates, and formulas:** leave **ticked**
     → **Import data**.

   Each import creates a tab named after the file. Import all nine, so you end up with exactly these tabs
   (spelling and capital letters matter, the script looks tabs up by name):

   `Products` · `Inventory` · `Collections` · `Banners` · `Settings` · `Orders` · `Reviews` · `Newsletter` · `Cities`

3. Delete the empty default tab (**Sheet1**): right-click its name → **Delete**.

> **Do not rename tabs or column headers.** You can add extra columns on the right, and you can reorder columns, but keep the header names.

### Day ranges (2–3, 4–6): use the long dash

Google Sheets turns a typed `2-3` into the _date_ 3 February. The sample data uses a long dash (`2–3`), which Sheets leaves alone.
If you type a plain hyphen by mistake the script repairs it, but the cell will look like a date. To avoid that, type `2–3` (long dash)
or `2 to 3`.

---

## Part 2: Add the script

1. In the Sheet: **Extensions → Apps Script**.
2. Delete the sample `function myFunction() {}` and paste the whole of [`Code.gs`](./Code.gs). Save (💾).
3. Show the manifest: **Project Settings** (⚙️ on the left) → tick **Show "appsscript.json" manifest file in editor**.
   Open `appsscript.json` in the editor, replace its content with [`appsscript.json`](./appsscript.json), save.
4. Back in the Sheet, **reload the page**. A new **TipTop** menu appears. The first time you click anything in it,
   Google asks you to authorise the script:
   **Continue → choose your account → "Google hasn't verified this app" → Advanced → Go to TipTop Store (unsafe) → Allow.**
   (It says "unsafe" only because you wrote the app yourself and have not submitted it to Google for review.
   It only reads and writes your own Sheet and sends order e-mails from your account.)

### Make the Sheet pleasant to use (one click)

**TipTop → First-time setup: formatting & validation.** This:

- freezes the header row on every tab,
- turns `TRUE/FALSE` columns into checkboxes (a blank cell becomes ☐ for most columns, ☑ for `active` and `cod_available`),
- adds the **status dropdown** on `Orders` (New · Confirmed · Dispatched · Delivered · Cancelled · Returned),
- colours `Orders` rows: **New = yellow, Confirmed = pink, Dispatched = blue, Delivered = green, Cancelled = grey, Returned = red**,
- shows `Inventory` rows red when stock is **2 or less** (made-to-order rows are ignored).

<details>
<summary>Prefer to do it by hand? The same thing, step by step.</summary>

**Freeze header rows:** on each tab → **View → Freeze → 1 row**.

**Checkboxes:** select the column cells below the header (e.g. `active` in `Products`) → **Insert → Checkbox**.
Columns: Products `featured`, `active` · Inventory `allow_backorder` · Collections `show_on_home` · Banners `active`, `overlay` ·
Reviews `verified`, `approved` · Cities `cod_available`.

**Status dropdown (Orders):** select the whole `status` column below the header → **Data → Data validation → Add rule** →
Criteria **Dropdown** → add `New`, `Confirmed`, `Dispatched`, `Delivered`, `Cancelled`, `Returned` → **Done**.

**Order colours (Orders):** select all cells of the tab → **Format → Conditional formatting** → _Format cells if…_ **Custom formula is**
and add one rule per status (status is in column C):

| Formula             | Fill colour |
| ------------------- | ----------- |
| `=$C2="New"`        | yellow      |
| `=$C2="Dispatched"` | blue        |
| `=$C2="Delivered"`  | green       |
| `=$C2="Cancelled"`  | grey        |

**Low stock (Inventory):** select all cells → **Format → Conditional formatting** → Custom formula
`=AND($E2<>"",$E2<=2,NOT($F2=TRUE))` → red fill. (`E` = stock, `F` = allow_backorder.)

</details>

---

## Part 3: Deploy the API

1. In the Apps Script editor: **Deploy → New deployment**.
2. Click the ⚙️ next to "Select type" → **Web app**.
3. Fill in:
   - **Description:** `TipTop store API v1`
   - **Execute as:** **Me** (your account)
   - **Who has access:** **Anyone**
4. **Deploy** → authorise if asked → copy the **Web app URL** (it ends in `/exec`).
5. Test it: paste the URL into a browser tab and add `?action=catalog` at the end. You should see your products as JSON.
6. In the website project, copy `.env.example` to `.env` and set:

   ```
   APPS_SCRIPT_URL=https://script.google.com/macros/s/XXXXXXXX/exec
   NEXT_PUBLIC_API_URL=/api/store
   NEXT_PUBLIC_SITE_URL=https://www.your-domain.pk
   ```

> ### ⚠️ After EVERY change to `Code.gs` you must publish a new version
>
> Saving the script does **not** update the live web app. Go to **Deploy → Manage deployments → ✏️ (edit) →
> Version: _New version_ → Deploy.** The URL stays the same.
> Changing data in the Sheet needs no redeploy.

### Who can see what?

"Anyone" only means anyone can _call_ the API. The Sheet itself stays private to you. The API only returns the public catalogue
(active products, stock, approved reviews, public settings) and accepts validated orders. Orders, e-mail addresses, phone numbers and
admin notes are never returned, except that a customer can look up **their own** order by entering its number **and** the phone number used.

Keep real secrets (bot tokens, API keys) in **Project Settings → Script properties**, never in the `Settings` tab. Any `Settings` key
starting with `private_`, `secret_` or `token_` is also hidden from the website.

---

## Part 4: Day-to-day use

| I want to…                                                      | Do this                                                                                                                                                                                                                                       |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Add a product                                                   | Add a row in **Products** (unique `handle`, `sku`, `active` ticked) **and** one row per colour × size in **Inventory** (`variant_sku` must be unique, `handle` must match). Put photos in `public/products/images` or paste full image links. |
| Hide a product                                                  | Untick `active` in **Products**.                                                                                                                                                                                                              |
| Change a price                                                  | Edit `price` (and `compare_at_price` for a "sale" price) in **Products**.                                                                                                                                                                     |
| Update stock                                                    | Edit `stock` in **Inventory**. Orders reduce it automatically.                                                                                                                                                                                |
| Sell a made-to-order item                                       | In **Inventory** tick `allow_backorder` for its rows (stock can stay 0).                                                                                                                                                                      |
| Change the banner / announcement bar                            | **Banners** and **Settings** (`announcement_1` … `3`).                                                                                                                                                                                        |
| Change delivery fee, free-delivery amount, COD fee, hijab price | **Settings**.                                                                                                                                                                                                                                 |
| Show bank / JazzCash / Easypaisa at checkout                    | Fill in its details in **Settings**. Leave them empty to hide the option.                                                                                                                                                                     |
| Approve a review                                                | In **Reviews** tick `approved` (and `verified` if you matched it to an order).                                                                                                                                                                |
| Process an order                                                | **Orders** tab → click the order row → **TipTop → Mark selected order Confirmed**, then **Dispatched…** (it asks for the courier tracking number).                                                                                            |
| Check an advance payment (orders outside Karachi)               | **Orders** tab → open the `payment_screenshot` link and check your Meezan Bank account → click the row → **TipTop → Advance received: mark selected order Verified**. **Orders awaiting payment verification** lists all that are waiting.      |
| Contact the customer on WhatsApp (your own phone)               | Click the order row → **TipTop → Open WhatsApp chat with customer** (message is pre-filled).                                                                                                                                                  |
| Cancel an order                                                 | **TipTop → Cancel selected order and restock** (puts the items back in stock).                                                                                                                                                                |
| Force the website to refresh now                                | **TipTop → Refresh catalog cache**. (Edits also refresh it automatically.)                                                                                                                                                                    |

The website caches the catalogue for up to 5 minutes, so a change can take a few minutes to appear on a visitor's screen.

---

## Customer accounts and chat

The website has **Log in / Sign up**, **My account** (details, saved address, order history, change password) and a **chat** button that
logged-in customers use to message you. Two tabs hold this data. Both are created automatically the first time they are needed
(or by **TipTop → 1. Create all tabs**):

- **Users**: one row per customer. `password_hash` and `salt` are scrambled values, never the password. **Do not share this Sheet
  with anyone you do not trust** (it also contains your customers' names, emails and addresses).
- **Chats**: one row per message. `sender` is `customer` or `store`. `read` is ticked once the other side has seen it.

Menu items: **TipTop → Reply to the selected website chat…** (click any message row of that customer first) and
**TipTop → Reset a customer password…** (shows a temporary password to pass on to the customer).

The script also adds a `user_id` column to **Orders** by itself, so existing Sheets keep working. Guests can still order; their rows
just have no `user_id`.

## Which ad an order came from

When a customer arrives through a link with campaign values, the script saves them with the order. It adds these columns to
**Orders** by itself: `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `fbclid` and `landing_page`.
They are empty for customers who did not come from such a link in the last 30 days.

## Advance payment for orders outside Karachi

Karachi orders have free delivery and no advance. Every other city needs a Rs 500 advance by bank transfer (Meezan Bank), with a screenshot.
The script refuses an order outside Karachi without one. It adds these columns to **Orders** by itself: `advance_amount`,
`advance_method`, `balance_due`, `payment_status` and `payment_screenshot`. Screenshots are saved in a private Google Drive folder,
**TipTop Payment Screenshots**, named after the order number.

**Updating an existing store** (the script now also needs Google Drive access):

1. Paste the new `Code.gs` **and** the new `appsscript.json`, then save.
2. In the editor choose the function `authorizeDrive`, press ▶ Run and allow the new permission. Without this, orders outside Karachi fail.
3. Reload the Sheet and run **TipTop → Formatting & validation only** for the payment status dropdown and colours.
4. Publish it (next line), then deploy the website straight after.

The amount is in `ADVANCE_AMOUNT` (`Code.gs`) and `src/lib/advance.ts`, and the account details are in `src/lib/advance.ts`.

**After pasting a new Code.gs you must publish it:** Deploy → **Manage deployments** → pencil icon → Version: **New version** → Deploy.
The web-app URL stays the same.

## How orders are protected

- **Prices are never taken from the browser.** The script looks up each `variant_sku` in **Inventory**, takes the price from **Products**,
  and recomputes the subtotal, free-delivery rule, COD fee and hijab add-on from **Settings**.
- **Stock is checked under a lock** (`LockService`), so two customers cannot buy the last piece at the same moment.
  If any line is short, **nothing** is saved and the customer sees which size is sold out.
- **Spam protection:** hidden honeypot field, max **3 orders per phone number per 10 minutes**, requests over **20 KB** are refused,
  phone numbers must be valid Pakistani mobiles, quantities are limited to 1–5 per line and 10 lines per order.
- **Accounts:** passwords are hashed with a secret kept in the script's own properties (not in the Sheet), logins are signed and expire, wrong passwords are limited to 5 per 10 minutes, chat messages to 20 per 10 minutes.
- **Order numbers** look like `TT-241231-K7QM` and are checked for uniqueness.
- You get an **e-mail for every order** with a clean summary and a link to the row. It goes to `order_notify_email` in **Settings**
  (or the account that owns the script if empty). Google limits free accounts to about 100 e-mails a day, which is plenty for orders.

### Optional: instant Telegram or WhatsApp alerts

Open `Code.gs`, find `notifyExtra_`, and follow the comment there. In short: create a Telegram bot with @BotFather, store its token and your
chat id in **Script properties**, add the `script.external_request` scope to `appsscript.json`, uncomment the block, and publish a new version.

---

## Troubleshooting

| Symptom                                       | Fix                                                                                                                                                      |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Opening the URL asks you to sign in           | **Who has access** must be **Anyone**, not "Anyone with Google account". Edit the deployment.                                                            |
| `Authorization required` or no e-mails arrive | Run any TipTop menu item once, or in the editor choose a function and press ▶ Run, then accept the permissions again (new scopes need a fresh approval). |
| I changed `Code.gs` but nothing changed       | You did not publish a **new version** (see the warning above).                                                                                           |
| Website shows old products                    | Wait 5 minutes, or **TipTop → Refresh catalog cache**.                                                                                                   |
| A city shows "Feb 3" instead of "2–3"         | Sheets turned it into a date. Type `2–3` (long dash) or `2 to 3`; the script still understands the date.                                                 |
| Browser console shows a CORS error            | The deployment is not set to **Anyone**, or the URL in `.env` is the editor URL (must end in `/exec`).                                                   |
| An order says "Orders are not set up yet"     | The tab must be named exactly `Orders`.                                                                                                                  |

## Developing the script

`Code.gs` is covered by automated tests that run the real file against an in-memory copy of Google's services:

```bash
npm test
```

Edit `Code.gs`, run the tests, paste it into the editor, then publish a new version. With [clasp](https://github.com/google/clasp) you can also
`clasp push` from this folder instead of pasting.
