# How to manage your store from Google Sheets

You do not need to touch any code to run the shop. Everything you change lives in **one Google Sheet**.
Open it any time from Google Drive. Changes show on the website within a **minute**.

> Do not rename the tabs or the column headings (the first row). The website looks for them by name.

---

## The tabs at a glance

| Tab             | What it is                                                                                       | How often you use it           |
| --------------- | ------------------------------------------------------------------------------------------------ | ------------------------------ |
| **Orders**      | Every order from the website, one row each. You update the status here.                          | Every day                      |
| **Inventory**   | How many pieces you have of each colour and size.                                                | Whenever stock changes         |
| **Products**    | The abayas: name, price, photos, description.                                                    | When you add or change a style |
| **Chats**       | Messages from customers on the website, and your replies.                                        | Every day                      |
| **Users**       | Customer accounts (name, email, phone, address). Passwords are stored scrambled, never readable. | Rarely                         |
| **Settings**    | Delivery fee, bank details, announcement bar.                                                    | Rarely                         |
| **Banners**     | The big pictures on the home page and the sale strip.                                            | For new campaigns              |
| **Collections** | The category menu and tiles (Everyday, Occasion, Umrah …).                                       | Rarely                         |
| **Reviews**     | Customer reviews waiting for your OK.                                                            | Weekly                         |
| **Cities**      | Delivery days per city and whether Cash on Delivery works there.                                 | Rarely                         |
| **Newsletter**  | Email addresses people signed up with.                                                           | When you send an offer         |

You will see a **TipTop** menu at the top of the Sheet. It has the buttons for orders (see below).

---

## Everyday jobs

### 1. A new order arrives

A new row appears in **Orders** with status **New** (yellow), and an email goes to the address in `Settings → order_notify_email`.

No order needs an advance payment. Only older orders can show `Advance Payment Pending Verification` in the `payment_status` column:
for those, check the `payment_screenshot` link and your Meezan Bank account, then collect only `balance_due` on delivery.

1. Click the order's row.
2. Phone the customer to confirm if needed (or **TipTop → Open WhatsApp chat with customer** if you prefer WhatsApp; that is only for you, the website itself has no WhatsApp).
3. **TipTop → Mark selected order Confirmed.**
4. When you hand the parcel to the courier: **TipTop → Mark selected order Dispatched…** and type the courier's **tracking number**.
5. When it arrives, change the **status** cell to **Delivered** using the dropdown.

The customer can follow these steps on your website under **Track your order** (she needs her order number and her phone number).

**Cancelled an order?** Click the row, then **TipTop → Cancel selected order and restock.** The pieces go back into your stock.

> Stock goes **down automatically** when an order comes in. You do not have to subtract it yourself.

### 2. Change a price or run a sale

**Products** tab:

- Change **price** to the new price.
- For a "sale" look, put the old price in **compare_at_price** (it must be **higher** than price). The site shows the old price crossed out and a "-20%" tag, and the product appears under **Sale**.
- To end the sale, clear **compare_at_price** again.
- **New Year Sale** row on the home page: it shows every product with `New Year Sale` in **badges**. Remove the badge from all of them and the row disappears. Set **price** back to the full price too.
- **Free scarf:** write `Scarf: free` in **details**. The website then says the scarf is free and does not offer the paid hijab for that abaya.

### 3. Update stock

**Inventory** tab: change the number in **stock** for the colour and size. `0` shows the size as sold out.

- **Made to order** piece (you stitch it after the order)? Tick **allow_backorder** on its rows. It can then be ordered even at stock 0.

### 4. Hide a product

**Products** tab: **untick `active`.** Tick it again to show it. (A blank box means hidden.)

### 5. Add a new abaya

You add **one row in Products** and **one row per colour × size in Inventory.**

**Step A: Products tab.** Copy an existing row and change it:

| Column             | What to type                                                                                                                                        | Example                                 |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `id`               | Next number                                                                                                                                         | `25`                                    |
| `handle`           | Web address of the product. Lowercase, dashes, **never change it later**                                                                            | `zahra-abaya`                           |
| `title`            | Name shown on the site                                                                                                                              | `Zahra Abaya`                           |
| `sku`              | Your product code                                                                                                                                   | `TT-ABY-025`                            |
| `category`         | One of: Everyday, Office, Occasion, Umrah & Prayer (a new category needs its own collection row to appear in the menu)                              | `Occasion`                              |
| `style` / `fabric` | Used for the filters                                                                                                                                | `flared` / `Crepe`                      |
| `colors`           | Colour names with commas                                                                                                                            | `Black,Burgundy`                        |
| `color_hex`        | A colour code for each colour, same order                                                                                                           | `#1a1a1a,#6b1f2a`                       |
| `sizes`            | Sizes with commas                                                                                                                                   | `52,54,56,58`                           |
| `price`            | Number only                                                                                                                                         | `6490`                                  |
| `compare_at_price` | Leave empty unless on sale                                                                                                                          |                                         |
| `stock_status`     | `ready_to_ship` or `made_to_order`                                                                                                                  | `ready_to_ship`                         |
| `delivery_note`    | A short line under the price                                                                                                                        | `Ships in 2–3 working days`             |
| `badges`           | Optional tags: `New`, `Best Seller`, `Sale`, `Winter`, `Umrah`                                                                                      | `New`                                   |
| `description`      | A few sentences                                                                                                                                     |                                         |
| `details` / `care` | Bullet points separated by `\|`                                                                                                                     | `Fabric: Crepe\|Length: see size guide` |
| `images`           | Photo links separated by `\|` (see "Photos" below)                                                                                                  |                                         |
| `featured`         | Tick to mark it as a favourite. It is used for "Best sellers" while no product has the `Best Seller` badge, and for "Complete the look" suggestions |                                         |
| `active`           | **Tick it** to show the product                                                                                                                     | ☑                                       |
| `sort_order`       | Smaller number = shown earlier                                                                                                                      | `250`                                   |

**Step B: Inventory tab.** Add a row for **every colour and size**:

| variant_sku         | handle        | color | size | stock | allow_backorder |
| ------------------- | ------------- | ----- | ---- | ----- | --------------- |
| `TT-ABY-025-BLA-52` | `zahra-abaya` | Black | 52   | 6     |                 |
| `TT-ABY-025-BLA-54` | `zahra-abaya` | Black | 54   | 4     |                 |

`variant_sku` must be **different on every row**. `handle`, `color` and `size` must match the Products row **exactly** (including capital letters).

> **Typing day ranges** such as 2–3 or 4–6 in Sheets: use the **long dash** `–`, not a hyphen `-`.
> A hyphen makes Google turn "2-3" into a date.

### 6. Photos

Each product needs photos. Two ways:

**Way 1: upload to the website folder** (best quality, needs a website update).
Name files `handle-colour-1.jpg`, `handle-colour-2.jpg` …, for example `zahra-abaya-black-1.jpg`, and put them in `public/products/images/`.
In `images` list them like `/products/images/zahra-abaya-black-1.jpg|/products/images/zahra-abaya-black-2.jpg`.
The part `-black-` in the file name is how the site shows the **right photos when a customer taps a colour**.
After adding photos, ask your developer to publish the website again (or push to GitHub, if you do that yourself).

**Way 2: use image links** from a free image host (Cloudinary or ImgBB). Paste the full `https://…` links in `images`, separated by `|`. No website update needed.
(Google Drive share links often do not display on websites, so avoid them.)

Use **3:4 portrait** photos (for example 1200 × 1600 px), at least 3 per colour.

### 7. Approve a review

**Reviews** tab: customers' reviews arrive with **approved** unticked. Read it, and **tick `approved`** to show it on the site. Leave it unticked to keep it hidden.

### 7b. Answer customer chats

Logged-in customers can message you with the chat button on the website. Their messages arrive in the **Chats** tab (with `read` unticked).

1. Open the **Chats** tab and click a row of that customer.
2. **TipTop → Reply to the selected website chat…**, type your answer, press OK.
3. The customer sees it in the chat on the website (it refreshes every few seconds while they have it open, and a red number shows on the chat button if they are away).

You can also add a row yourself: put the customer's `user_id` (copy it from their other messages), `sender` = `store`, and your text in `message`. Do not delete rows of a customer's conversation.

### 8. Announcement bar, delivery fee

**Settings** tab, change the **value** column (never the `key` column):

| key                                                            | What it does                                                                           |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `phone_display`                                                | The phone number shown in the footer and on the policy pages                           |
| `delivery_fee`                                                 | Delivery charge in Rs                                                                  |
| `free_delivery_threshold`                                      | Orders at or above this amount get free delivery. `0` turns free delivery off          |
| `cod_fee`                                                      | Extra charge for Cash on Delivery (`0` for none)                                       |
| `hijab_addon_price`                                            | Price of the optional matching hijab                                                   |
| `announcement_1`, `_2`, `_3`                                   | The rotating strip at the very top of the site                                         |
| `bank_*`, `jazzcash_*`, `easypaisa_*`                          | Fill these to offer that payment method at checkout. **Leave empty to hide it.**       |
| `order_notify_email`                                           | Where new-order emails go                                                              |
| `instagram_url`                                                | Fill it to show your Instagram pictures on the home page                               |
| `courier_name`, `courier_tracking_url`                         | Shown to customers once an order is dispatched. Use `{tracking}` where the number goes |
| `dispatch_days`, `default_delivery_days`, `made_to_order_days` | Used for the delivery estimate on product pages                                        |

### 9. Home page pictures

**Banners** tab: each row is one picture. `placement` is `hero` (the big slider) or `promo` (the strip). Set `active` to show or hide it, and `sort_order` to reorder.
A **promo** row with no pictures shows as a clean dark strip with the words you type (`eyebrow`, `heading`, `subheading`, button).

---

## If something looks wrong

| Problem                                                       | Fix                                                                                                                                              |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| I changed something and the website still shows the old thing | Wait a minute, or **TipTop → Refresh catalog cache**, then reload the website.                                                                   |
| A product is missing                                          | Is **`active` ticked** in Products, and does it have rows in **Inventory**?                                                                      |
| A size shows "sold out"                                       | Check **stock** for that exact colour and size in Inventory.                                                                                     |
| A colour's photos do not change                               | The photo file names need `-colourname-` in them (see "Photos").                                                                                 |
| An order row looks strange or the menu is missing             | Reload the Sheet page. If the **TipTop** menu is still missing, ask your developer to run the setup again.                                       |
| Customers cannot place orders                                 | Tell your developer.                                                                                                                             |
| A customer forgot their password                              | **TipTop → Reset a customer password…**, type their email, and send them the temporary password it shows. They can change it under _My account_. |

## Good habits

- **Do not delete rows** in Orders. Change the status instead.
- Keep a copy: **File → Make a copy** once a month.
- Only share the Sheet with people you trust. It contains your customers' phone numbers and addresses.
