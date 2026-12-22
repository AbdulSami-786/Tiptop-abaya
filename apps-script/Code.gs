/**
 * TipTop Abaya House: store API on Google Apps Script.
 *
 * Bound to the "TipTop Store" Google Sheet. Deploy as a Web app:
 *   Execute as: Me   |   Who has access: Anyone
 * See apps-script/README.md for the step-by-step guide.
 *
 *   GET  ?action=catalog                  → products, inventory, collections, banners, settings, reviews, cities
 *   GET  ?action=track&order_id=&phone=   → order status + tracking number (needs the order id AND the phone)
 *   POST {action:'order', ...}            → validates, recalculates every price from the Sheet, writes the order
 *   POST {action:'newsletter', ...}       → appends to Newsletter
 *   POST {action:'review', ...}           → appends to Reviews (approved = FALSE until you tick it)
 *
 * SECURITY: prices, delivery fees and totals are ALWAYS recomputed here from the Sheet.
 * Anything the browser sends about money is ignored.
 */

// ============================================================ configuration

var TAB = {
  PRODUCTS: 'Products',
  INVENTORY: 'Inventory',
  COLLECTIONS: 'Collections',
  BANNERS: 'Banners',
  SETTINGS: 'Settings',
  ORDERS: 'Orders',
  REVIEWS: 'Reviews',
  NEWSLETTER: 'Newsletter',
  CITIES: 'Cities',
  USERS: 'Users',
  CHATS: 'Chats',
}

var ORDER_STATUSES = ['New', 'Confirmed', 'Dispatched', 'Delivered', 'Cancelled', 'Returned']
var PAYMENT_METHODS = ['cod', 'bank', 'jazzcash', 'easypaisa']

var LIMITS = {
  MAX_BODY_CHARS: 20000, // reject bigger POST bodies
  MAX_LINES: 10,
  MAX_QTY: 5,
  ORDERS_PER_WINDOW: 3, // per phone number
  ORDER_WINDOW_SEC: 600, // 10 minutes
  TRACK_PER_WINDOW: 10,
  CACHE_TTL_SEC: 300, // catalogue cache: 5 minutes
  CACHE_CHUNK_CHARS: 30000, // CacheService values must stay under 100 KB
}

var CATALOG_CACHE_KEY = 'tt_catalog_v1'
var DEFAULT_TIMEZONE = 'Asia/Karachi'

// Sheet columns that are checkboxes, and what a blank cell should become ("first-time setup" fills them in).
var BOOLEAN_COLUMNS = {
  Products: { featured: false, active: true },
  Inventory: { allow_backorder: false },
  Collections: { show_on_home: false },
  Banners: { active: true, overlay: false },
  Reviews: { verified: false, approved: false },
  Cities: { cod_available: true },
  Chats: { read: false },
}

// Settings keys that must never reach the public catalogue (use Script Properties for real secrets).
var PRIVATE_SETTING_PREFIXES = ['private_', 'secret_', 'token_']

// ============================================================ entry points

function doGet(e) {
  try {
    var p = (e && e.parameter) || {}
    var action = toStr_(p.action).toLowerCase() || 'catalog'
    if (action === 'catalog') return textOut_(getCatalogJson_())
    if (action === 'track') return jsonOut_(handleTrack_(p))
    if (action === 'ping') return jsonOut_({ ok: true, time: new Date().toISOString() })
    return jsonOut_(fail_('Unknown action.', 'bad_request'))
  } catch (err) {
    logError_(err)
    return jsonOut_(fail_('Something went wrong on our side. Please try again.', 'server_error'))
  }
}

function doPost(e) {
  try {
    var raw = e && e.postData && e.postData.contents ? String(e.postData.contents) : ''
    if (!raw) return jsonOut_(fail_('Empty request.', 'bad_request'))
    if (raw.length > LIMITS.MAX_BODY_CHARS) return jsonOut_(fail_('Request too large.', 'too_large'))
    var body
    try {
      body = JSON.parse(raw)
    } catch (parseError) {
      return jsonOut_(fail_('Invalid request.', 'bad_request'))
    }
    if (!body || typeof body !== 'object') return jsonOut_(fail_('Invalid request.', 'bad_request'))

    var action = toStr_(body.action).toLowerCase()
    if (action === 'order') return jsonOut_(handleOrder_(body))
    if (action === 'newsletter') return jsonOut_(handleNewsletter_(body))
    if (action === 'review') return jsonOut_(handleReview_(body))
    if (action === 'signup') return jsonOut_(handleSignup_(body))
    if (action === 'login') return jsonOut_(handleLogin_(body))
    if (action === 'me') return jsonOut_(handleMe_(body))
    if (action === 'update_profile') return jsonOut_(handleUpdateProfile_(body))
    if (action === 'change_password') return jsonOut_(handleChangePassword_(body))
    if (action === 'my_orders') return jsonOut_(handleMyOrders_(body))
    if (action === 'chat_list') return jsonOut_(handleChatList_(body))
    if (action === 'chat_send') return jsonOut_(handleChatSend_(body))
    if (action === 'chat_unread') return jsonOut_(handleChatUnread_(body))
    return jsonOut_(fail_('Unknown action.', 'bad_request'))
  } catch (err) {
    logError_(err)
    return jsonOut_(fail_('Something went wrong on our side. Please try again.', 'server_error'))
  }
}

/** Simple trigger: changes to catalogue tabs show up on the website straight away. */
function onEdit(e) {
  try {
    var name = e && e.range ? e.range.getSheet().getName() : ''
    if (
      [
        TAB.PRODUCTS,
        TAB.INVENTORY,
        TAB.COLLECTIONS,
        TAB.BANNERS,
        TAB.SETTINGS,
        TAB.REVIEWS,
        TAB.CITIES,
      ].indexOf(name) !== -1
    ) {
      clearCatalogCache_()
    }
  } catch (err) {
    // never block an edit
  }
}

// ============================================================ small helpers

function toStr_(v) {
  if (v === null || v === undefined) return ''
  if (isDate_(v)) return Utilities.formatDate(v, getTimezone_(), "yyyy-MM-dd'T'HH:mm:ss")
  return String(v).trim()
}

function isDate_(v) {
  return Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime())
}

function toNum_(v) {
  if (typeof v === 'number') return isFinite(v) ? v : null
  var s = toStr_(v).replace(/[,\s]/g, '')
  if (!s) return null
  var n = Number(s)
  return isFinite(n) ? n : null
}

function toBool_(v, dflt) {
  if (typeof v === 'boolean') return v
  var s = toStr_(v).toLowerCase()
  if (!s) return !!dflt
  return ['true', '1', 'yes', 'y', 'checked'].indexOf(s) !== -1
}

function toList_(v, sep) {
  var s = toStr_(v)
  if (!s) return []
  return s
    .split(sep || ',')
    .map(function (x) {
      return x.trim()
    })
    .filter(Boolean)
}

var cachedTimezone_ = null
function getTimezone_() {
  if (cachedTimezone_) return cachedTimezone_
  try {
    cachedTimezone_ = getSpreadsheet_().getSpreadsheetTimeZone() || DEFAULT_TIMEZONE
  } catch (err) {
    cachedTimezone_ = DEFAULT_TIMEZONE
  }
  return cachedTimezone_
}

function esc_(v) {
  return String(v === null || v === undefined ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function money_(n) {
  return 'Rs ' + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

function jsonOut_(obj) {
  return textOut_(JSON.stringify(obj))
}

function textOut_(str) {
  return ContentService.createTextOutput(str).setMimeType(ContentService.MimeType.JSON)
}

function fail_(message, code, extra) {
  var out = { ok: false, error: message, code: code || 'error' }
  if (extra) for (var k in extra) out[k] = extra[k]
  return out
}

function logError_(err) {
  console.error(err && err.stack ? err.stack : String(err))
}

/** Pakistani mobile → "923XXXXXXXXX", or null. Accepts 03XXXXXXXXX, +923XXXXXXXXX, 923XXXXXXXXX. */
function normalizePhone_(input) {
  var s = toStr_(input).replace(/[\s\-().]/g, '')
  if (!/^(?:\+?92|0)3\d{9}$/.test(s)) return null
  s = s.replace(/^\+/, '')
  return s.indexOf('92') === 0 ? s : '92' + s.slice(1)
}

function isEmail_(s) {
  return s.length <= 100 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)
}

// ============================================================ sheet access

function getSpreadsheet_() {
  var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID')
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet()
}

/**
 * Reads a whole tab with ONE call. Returns { sheet, headers, index, rows } where each row is an
 * object keyed by header, plus _row (its 1-based row number in the Sheet). Blank rows are skipped.
 */
function readTab_(name) {
  var sheet = getSpreadsheet_().getSheetByName(name)
  var empty = { sheet: sheet, headers: [], index: {}, rows: [] }
  if (!sheet) return empty
  var values = sheet.getDataRange().getValues()
  if (!values.length) return empty

  var headers = values[0].map(function (h) {
    return String(h).trim()
  })
  var index = {}
  headers.forEach(function (h, i) {
    if (h) index[h] = i + 1
  })

  var rows = []
  for (var r = 1; r < values.length; r++) {
    var line = values[r]
    var row = { _row: r + 1 }
    var blank = true
    for (var c = 0; c < headers.length; c++) {
      if (!headers[c]) continue
      var v = line[c]
      if (v !== '' && v !== null && v !== undefined) blank = false
      row[headers[c]] = v
    }
    if (!blank) rows.push(row)
  }
  return { sheet: sheet, headers: headers, index: index, rows: rows }
}

/** Checkbox semantics: a column that does not exist = ticked; a blank cell = unticked (it looks unticked). */
function ticked_(row, column) {
  if (!Object.prototype.hasOwnProperty.call(row, column)) return true
  return toBool_(row[column], false)
}

function readSettings_() {
  var tab = readTab_(TAB.SETTINGS)
  var out = {}
  tab.rows.forEach(function (r) {
    var key = toStr_(r.key)
    if (key) out[key] = r.value
  })
  return out
}

function isPrivateSetting_(key) {
  return PRIVATE_SETTING_PREFIXES.some(function (p) {
    return key.indexOf(p) === 0
  })
}

/**
 * Day ranges such as "2–3". Google Sheets turns a typed "2-3" into the DATE 3 February; if that
 * happened we read the date back as month-day (the range is order-independent, so "3-2" works too).
 */
function rangeText_(v) {
  if (isDate_(v)) return v.getMonth() + 1 + '-' + v.getDate()
  return toStr_(v)
}

function parseDayRange_(text) {
  var m = /^\s*(\d+)(?:\s*(?:-|\u2013|\u2014|to)\s*(\d+))?\s*$/.exec(rangeText_(text))
  if (!m) return null
  var a = Number(m[1])
  var b = m[2] ? Number(m[2]) : a
  return a <= b ? [a, b] : [b, a]
}

function formatRange_(range) {
  return (range[0] === range[1] ? range[0] : range[0] + '\u2013' + range[1]) + ' working days'
}

// ============================================================ catalogue

function getCatalogJson_() {
  var cached = cacheGetBig_(CATALOG_CACHE_KEY)
  if (cached) return cached
  var json = JSON.stringify(buildCatalog_())
  try {
    cachePutBig_(CATALOG_CACHE_KEY, json, LIMITS.CACHE_TTL_SEC)
  } catch (err) {
    logError_(err) // serving without cache is fine
  }
  return json
}

function clearCatalogCache_() {
  cacheClearBig_(CATALOG_CACHE_KEY)
}

function buildCatalog_() {
  var productsTab = readTab_(TAB.PRODUCTS)
  var inventoryTab = readTab_(TAB.INVENTORY)

  var variantsByHandle = {}
  inventoryTab.rows.forEach(function (r) {
    var handle = toStr_(r.handle)
    if (!handle) return
    ;(variantsByHandle[handle] = variantsByHandle[handle] || []).push({
      variant_sku: toStr_(r.variant_sku),
      color: toStr_(r.color),
      size: toStr_(r.size),
      stock: Math.max(0, toNum_(r.stock) || 0),
      allow_backorder: toBool_(r.allow_backorder, false),
    })
  })

  var products = productsTab.rows
    .filter(function (r) {
      return toStr_(r.handle) && ticked_(r, 'active')
    })
    .map(function (r) {
      var handle = toStr_(r.handle)
      return {
        id: toNum_(r.id),
        handle: handle,
        title: toStr_(r.title),
        sku: toStr_(r.sku),
        category: toStr_(r.category),
        style: toStr_(r.style),
        fabric: toStr_(r.fabric),
        colors: toList_(r.colors),
        color_hex: toList_(r.color_hex),
        sizes: toList_(r.sizes),
        price: toNum_(r.price),
        compare_at_price: toNum_(r.compare_at_price),
        stock_status: toStr_(r.stock_status),
        delivery_note: toStr_(r.delivery_note),
        badges: toList_(r.badges),
        description: toStr_(r.description),
        details: toList_(r.details, '|'),
        care: toList_(r.care, '|'),
        images: toList_(r.images, '|'),
        featured: toBool_(r.featured, false),
        sort_order: toNum_(r.sort_order) || 0,
        model_note: toStr_(r.model_note),
        variants: variantsByHandle[handle] || [],
      }
    })

  var collections = readTab_(TAB.COLLECTIONS)
    .rows.filter(function (r) {
      return toStr_(r.handle)
    })
    .map(function (r) {
      return {
        handle: toStr_(r.handle),
        title: toStr_(r.title),
        description: toStr_(r.description),
        filter_field: toStr_(r.filter_field),
        filter_value: toStr_(r.filter_value),
        tile_image: toStr_(r.tile_image),
        show_on_home: toBool_(r.show_on_home, false),
        sort_order: toNum_(r.sort_order) || 0,
      }
    })

  var banners = readTab_(TAB.BANNERS)
    .rows.filter(function (r) {
      return toStr_(r.id) && ticked_(r, 'active')
    })
    .map(function (r) {
      return {
        id: toStr_(r.id),
        placement: toStr_(r.placement).toLowerCase(),
        desktop_image: toStr_(r.desktop_image),
        mobile_image: toStr_(r.mobile_image),
        eyebrow: toStr_(r.eyebrow),
        heading: toStr_(r.heading),
        subheading: toStr_(r.subheading),
        button_text: toStr_(r.button_text),
        button_link: toStr_(r.button_link),
        overlay: toBool_(r.overlay, false),
        sort_order: toNum_(r.sort_order) || 0,
      }
    })

  var settingsRaw = readSettings_()
  var settings = {}
  Object.keys(settingsRaw).forEach(function (k) {
    if (!isPrivateSetting_(k)) settings[k] = toStr_(settingsRaw[k])
  })

  // Only approved reviews leave the Sheet. Nothing else (no e-mail, phone or admin notes) is exposed.
  var reviews = readTab_(TAB.REVIEWS)
    .rows.filter(function (r) {
      return toStr_(r.id) && toBool_(r.approved, false)
    })
    .map(function (r) {
      return {
        id: toStr_(r.id),
        product_handle: toStr_(r.product_handle),
        name: toStr_(r.name),
        city: toStr_(r.city),
        rating: toNum_(r.rating),
        text: toStr_(r.text),
        photo_url: toStr_(r.photo_url),
        verified: toBool_(r.verified, false),
        created_at: toStr_(r.created_at),
      }
    })

  var cities = readTab_(TAB.CITIES)
    .rows.filter(function (r) {
      return toStr_(r.city)
    })
    .map(function (r) {
      return {
        city: toStr_(r.city),
        province: toStr_(r.province),
        delivery_days: rangeText_(r.delivery_days),
        cod_available: toBool_(r.cod_available, true),
      }
    })

  return {
    ok: true,
    generated_at: new Date().toISOString(),
    products: products,
    collections: collections,
    banners: banners,
    settings: settings,
    reviews: reviews,
    cities: cities,
  }
}

// ---- cache that survives the 100 KB-per-value limit by splitting into chunks

function cachePutBig_(key, str, ttl) {
  var size = LIMITS.CACHE_CHUNK_CHARS
  var map = {}
  var n = Math.ceil(str.length / size)
  for (var i = 0; i < n; i++) map[key + '_' + i] = str.substr(i * size, size)
  map[key + '_n'] = String(n)
  CacheService.getScriptCache().putAll(map, ttl)
}

function cacheGetBig_(key) {
  var cache = CacheService.getScriptCache()
  var n = Number(cache.get(key + '_n'))
  if (!n) return null
  var keys = []
  for (var i = 0; i < n; i++) keys.push(key + '_' + i)
  var got = cache.getAll(keys)
  var out = ''
  for (var j = 0; j < n; j++) {
    var part = got[key + '_' + j]
    if (part === null || part === undefined) return null // a chunk expired: rebuild
    out += part
  }
  return out
}

function cacheClearBig_(key) {
  var cache = CacheService.getScriptCache()
  var n = Number(cache.get(key + '_n')) || 0
  var keys = [key + '_n']
  for (var i = 0; i < Math.max(n, 1); i++) keys.push(key + '_' + i)
  cache.removeAll(keys)
}

// ---- simple per-key rate limiting (CacheService)

function rateCount_(bucket, id) {
  return Number(CacheService.getScriptCache().get('rl_' + bucket + '_' + id)) || 0
}

function rateBump_(bucket, id, windowSec) {
  var cache = CacheService.getScriptCache()
  var key = 'rl_' + bucket + '_' + id
  cache.put(key, String((Number(cache.get(key)) || 0) + 1), windowSec)
}

// ============================================================ orders

function handleOrder_(body) {
  // Honeypot: a real visitor never sees this field. Pretend success so bots learn nothing.
  if (toStr_(body.website)) {
    return {
      ok: true,
      order_id: 'TT-000000-XXXX',
      total: 0,
      subtotal: 0,
      delivery_fee: 0,
      cod_fee: 0,
      items: [],
      eta: '',
    }
  }

  var parsed = validateOrderInput_(body)
  if (!parsed.ok) return parsed
  var input = parsed.value
  // a valid login token links the order to the customer's account (an invalid one is simply ignored: guest order)
  var buyer = body.token ? authUser_(body.token) : null
  input.userId = buyer ? toStr_(buyer.user.user_id) : ''

  if (rateCount_('order', input.phone) >= LIMITS.ORDERS_PER_WINDOW) {
    return fail_(
      'We have already received several orders from this number. Please wait a few minutes, or message us in the website chat.',
      'rate_limited',
    )
  }

  var lock = LockService.getScriptLock()
  try {
    lock.waitLock(20000)
  } catch (err) {
    return fail_('We are very busy right now. Please try again in a moment.', 'busy')
  }

  var placed
  try {
    placed = placeOrderLocked_(input)
  } finally {
    lock.releaseLock()
  }
  if (!placed.ok) return placed

  rateBump_('order', input.phone, LIMITS.ORDER_WINDOW_SEC)
  clearCatalogCache_() // stock changed
  try {
    notifyNewOrder_(placed.order, placed.rowUrl)
  } catch (err) {
    logError_(err) // the order is saved; a failed e-mail must not fail the customer
  }
  return placed.response
}

/** Checks the request shape. Prices in the request are never read. */
function validateOrderInput_(body) {
  var c = body.customer || {}
  var name = toStr_(c.name)
  if (name.length < 2 || name.length > 60)
    return fail_('Please enter your full name (2 to 60 characters).', 'validation', { field: 'name' })

  var phone = normalizePhone_(c.phone)
  if (!phone)
    return fail_('Please enter a valid Pakistani mobile number, for example 0300 1234567.', 'validation', {
      field: 'phone',
    })

  var email = toStr_(c.email)
  if (email && !isEmail_(email))
    return fail_('That email address does not look right.', 'validation', { field: 'email' })

  var city = toStr_(c.city)
  if (!city || city.length > 60) return fail_('Please choose your city.', 'validation', { field: 'city' })

  var address = toStr_(c.address)
  if (address.length < 10 || address.length > 300)
    return fail_('Please enter your full address (at least 10 characters).', 'validation', {
      field: 'address',
    })

  var landmark = toStr_(c.landmark)
  var notes = toStr_(c.notes)
  if (landmark.length > 100 || notes.length > 300)
    return fail_('Landmark or notes are too long.', 'validation')

  var method = toStr_(body.payment_method).toLowerCase() || 'cod'
  if (PAYMENT_METHODS.indexOf(method) === -1)
    return fail_('Please choose a payment method.', 'validation', { field: 'payment_method' })
  var paymentRef = toStr_(body.payment_ref)
  if (method !== 'cod' && paymentRef.length < 4) {
    return fail_('Please enter the transaction ID of your payment.', 'validation', { field: 'payment_ref' })
  }
  if (paymentRef.length > 60)
    return fail_('The transaction ID is too long.', 'validation', { field: 'payment_ref' })

  var items = body.items
  if (!Array.isArray(items) || items.length < 1 || items.length > LIMITS.MAX_LINES) {
    return fail_('Your cart must have between 1 and ' + LIMITS.MAX_LINES + ' items.', 'validation')
  }
  var lines = []
  for (var i = 0; i < items.length; i++) {
    var it = items[i] || {}
    var sku = toStr_(it.variant_sku)
    var qty = Number(it.qty)
    if (!sku || sku.length > 60) return fail_('One of the items is invalid.', 'validation')
    if (!(qty >= 1 && qty <= LIMITS.MAX_QTY) || Math.floor(qty) !== qty) {
      return fail_('Quantity must be between 1 and ' + LIMITS.MAX_QTY + ' for each item.', 'validation')
    }
    lines.push({ sku: sku, qty: qty, hijab: toBool_(it.hijab, false) })
  }

  return {
    ok: true,
    value: {
      name: name,
      phone: phone,
      email: email,
      city: city,
      address: address,
      landmark: landmark,
      notes: notes,
      method: method,
      paymentRef: paymentRef,
      items: lines,
      source: toStr_(body.source) || 'web',
    },
  }
}

function findCity_(rows, name) {
  var key = name.toLowerCase()
  for (var i = 0; i < rows.length; i++) {
    if (toStr_(rows[i].city).toLowerCase() === key) return rows[i]
  }
  return null
}

/** Runs INSIDE the script lock: reads fresh data, recomputes everything, decrements stock, writes the order. */
function placeOrderLocked_(input) {
  var settings = readSettings_()
  var inventory = readTab_(TAB.INVENTORY)
  var productsTab = readTab_(TAB.PRODUCTS)
  var cities = readTab_(TAB.CITIES)
  ensureColumn_(TAB.ORDERS, 'user_id') // older Sheets get the new column automatically
  var orders = readTab_(TAB.ORDERS)
  if (!orders.sheet) return fail_('Orders are not set up yet. Please try again later.', 'server_error')

  var variantBySku = {}
  inventory.rows.forEach(function (r) {
    variantBySku[toStr_(r.variant_sku)] = r
  })
  var productByHandle = {}
  productsTab.rows.forEach(function (r) {
    if (ticked_(r, 'active')) productByHandle[toStr_(r.handle)] = r
  })

  var addon = toNum_(settings.hijab_addon_price) || 0
  var lines = []
  var lineErrors = []
  var needBySku = {}

  // 1) every line must exist, be active and have a price in the Sheet
  input.items.forEach(function (it) {
    var variant = variantBySku[it.sku]
    var product = variant ? productByHandle[toStr_(variant.handle)] : null
    if (!variant || !product) {
      lineErrors.push({ variant_sku: it.sku, message: 'This item is no longer available.' })
      return
    }
    var price = toNum_(product.price)
    if (!(price > 0)) {
      lineErrors.push({ variant_sku: it.sku, message: 'This item is not available to order right now.' })
      return
    }
    var unit = price + (it.hijab ? addon : 0)
    needBySku[it.sku] = (needBySku[it.sku] || 0) + it.qty
    lines.push({
      sku: it.sku,
      handle: toStr_(product.handle),
      title: toStr_(product.title),
      color: toStr_(variant.color),
      size: toStr_(variant.size),
      qty: it.qty,
      hijab: it.hijab,
      unit_price: unit,
      line_total: unit * it.qty,
      made_to_order: toStr_(product.stock_status).toLowerCase() === 'made_to_order',
    })
  })

  // 2) stock (all-or-nothing: nothing is decremented unless every line passes)
  Object.keys(needBySku).forEach(function (sku) {
    var v = variantBySku[sku]
    var stock = Math.max(0, toNum_(v.stock) || 0)
    if (!toBool_(v.allow_backorder, false) && stock < needBySku[sku]) {
      lineErrors.push({
        variant_sku: sku,
        available: stock,
        message:
          stock > 0
            ? 'Only ' + stock + ' left in size ' + toStr_(v.size) + ' (' + toStr_(v.color) + ').'
            : 'Size ' + toStr_(v.size) + ' in ' + toStr_(v.color) + ' is sold out.',
      })
    }
  })
  if (lineErrors.length)
    return fail_('Some items in your cart need attention.', 'line_errors', { line_errors: lineErrors })

  // 3) city, cash-on-delivery availability
  var cityRow = findCity_(cities.rows, input.city)
  if (!cityRow && !toBool_(settings.allow_other_cities, true)) {
    return fail_('Please choose your city from the list.', 'validation', { field: 'city' })
  }
  if (input.method === 'cod' && cityRow && !toBool_(cityRow.cod_available, true)) {
    return fail_(
      'Cash on Delivery is not available in ' +
        toStr_(cityRow.city) +
        '. Please choose another payment method.',
      'cod_unavailable',
    )
  }

  // 4) totals, always from the Sheet
  var subtotal = lines.reduce(function (s, l) {
    return s + l.line_total
  }, 0)
  var threshold = toNum_(settings.free_delivery_threshold) || 0
  var deliveryFee = threshold > 0 && subtotal >= threshold ? 0 : toNum_(settings.delivery_fee) || 0
  var codFee = input.method === 'cod' ? toNum_(settings.cod_fee) || 0 : 0
  var discount = 0
  var total = subtotal + deliveryFee + codFee - discount

  // 5) estimated delivery
  var eta
  if (
    lines.some(function (l) {
      return l.made_to_order
    })
  ) {
    eta = formatRange_(parseDayRange_(settings.made_to_order_days) || [10, 12])
  } else {
    var dispatch = parseDayRange_(settings.dispatch_days) || [2, 3]
    var transit = parseDayRange_(cityRow ? cityRow.delivery_days : settings.default_delivery_days) || [4, 6]
    eta = formatRange_([dispatch[0] + transit[0], dispatch[1] + transit[1]])
  }

  // 6) decrement stock
  var stockCol = inventory.index.stock
  Object.keys(needBySku).forEach(function (sku) {
    var v = variantBySku[sku]
    var stock = Math.max(0, toNum_(v.stock) || 0)
    inventory.sheet.getRange(v._row, stockCol).setValue(Math.max(0, stock - needBySku[sku]))
  })

  // 7) write the order
  var existingIds = {}
  orders.rows.forEach(function (r) {
    existingIds[toStr_(r.order_id)] = true
  })
  var orderId = makeOrderId_(existingIds)
  var createdAt = new Date()
  var fullAddress = input.landmark ? input.address + ' (Near: ' + input.landmark + ')' : input.address

  var cleanLines = lines.map(function (l) {
    return {
      sku: l.sku,
      handle: l.handle,
      title: l.title,
      color: l.color,
      size: l.size,
      qty: l.qty,
      hijab: l.hijab,
      unit_price: l.unit_price,
      line_total: l.line_total,
    }
  })

  var values = {
    order_id: orderId,
    created_at: createdAt,
    status: 'New',
    customer_name: input.name,
    phone: input.phone,
    email: input.email,
    city: cityRow ? toStr_(cityRow.city) : input.city,
    address: fullAddress,
    notes: input.notes,
    items_json: JSON.stringify(cleanLines),
    subtotal: subtotal,
    delivery_fee: deliveryFee,
    cod_fee: codFee,
    discount: discount,
    total: total,
    payment_method: input.method,
    payment_ref: input.paymentRef,
    source: input.source,
    tracking_number: '',
    admin_notes: '',
    user_id: input.userId || '',
  }
  var rowValues = orders.headers.map(function (h) {
    return Object.prototype.hasOwnProperty.call(values, h) ? values[h] : ''
  })
  orders.sheet.appendRow(rowValues)
  var rowNumber = orders.sheet.getLastRow()
  var ss = getSpreadsheet_()

  var order = {
    order_id: orderId,
    created_at: createdAt,
    name: input.name,
    phone: input.phone,
    email: input.email,
    city: values.city,
    address: fullAddress,
    notes: input.notes,
    lines: cleanLines,
    subtotal: subtotal,
    delivery_fee: deliveryFee,
    cod_fee: codFee,
    total: total,
    method: input.method,
    payment_ref: input.paymentRef,
    eta: eta,
    storeName: toStr_(settings.store_name) || 'TipTop Abaya House',
    notifyTo: toStr_(settings.order_notify_email),
  }

  return {
    ok: true,
    order: order,
    rowUrl: ss.getUrl() + '#gid=' + orders.sheet.getSheetId() + '&range=A' + rowNumber,
    response: {
      ok: true,
      order_id: orderId,
      created_at: createdAt.toISOString(),
      subtotal: subtotal,
      delivery_fee: deliveryFee,
      cod_fee: codFee,
      total: total,
      eta: eta,
      payment_method: input.method,
      customer_name: input.name,
      phone: input.phone,
      city: values.city,
      items: cleanLines,
    },
  }
}

/** TT-YYMMDD-XXXX, random, unique among existing orders. */
function makeOrderId_(existing) {
  var alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // no 0/O/1/I
  var stamp = Utilities.formatDate(new Date(), getTimezone_(), 'yyMMdd')
  for (var attempt = 0; attempt < 50; attempt++) {
    var suffix = ''
    for (var i = 0; i < 4; i++) suffix += alphabet.charAt(Math.floor(Math.random() * alphabet.length))
    var id = 'TT-' + stamp + '-' + suffix
    if (!existing[id]) return id
  }
  throw new Error('Could not generate a unique order id')
}

// ---- e-mail notification (and the optional Telegram / WhatsApp hook)

function notifyNewOrder_(o, rowUrl) {
  var to = o.notifyTo || Session.getEffectiveUser().getEmail()
  if (!to) return

  var rows = o.lines
    .map(function (l) {
      return (
        '<tr><td style="padding:6px 10px;border-bottom:1px solid #eee">' +
        esc_(l.title) +
        (l.hijab ? ' <em>(+ matching hijab)</em>' : '') +
        '<br><span style="color:#777">' +
        esc_(l.color) +
        ' · size ' +
        esc_(l.size) +
        ' · ' +
        esc_(l.sku) +
        '</span></td>' +
        '<td style="padding:6px 10px;border-bottom:1px solid #eee;text-align:center">' +
        l.qty +
        '</td>' +
        '<td style="padding:6px 10px;border-bottom:1px solid #eee;text-align:right">' +
        money_(l.line_total) +
        '</td></tr>'
      )
    })
    .join('')

  var html =
    '<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;color:#111">' +
    '<h2 style="margin:0 0 4px">New order ' +
    esc_(o.order_id) +
    '</h2>' +
    '<p style="margin:0 0 16px;color:#777">' +
    esc_(o.storeName) +
    ' · ' +
    esc_(o.method === 'cod' ? 'Cash on Delivery' : o.method) +
    (o.payment_ref ? ' · Txn ' + esc_(o.payment_ref) : '') +
    '</p>' +
    '<table style="width:100%;border-collapse:collapse;font-size:14px"><tr style="background:#f5f1ea"><th style="text-align:left;padding:6px 10px">Item</th><th style="padding:6px 10px">Qty</th><th style="text-align:right;padding:6px 10px">Total</th></tr>' +
    rows +
    '</table>' +
    '<p style="text-align:right;font-size:14px;line-height:1.7">Subtotal ' +
    money_(o.subtotal) +
    '<br>Delivery ' +
    (o.delivery_fee ? money_(o.delivery_fee) : 'Free') +
    (o.cod_fee ? '<br>COD fee ' + money_(o.cod_fee) : '') +
    '<br><strong style="font-size:16px">Total ' +
    money_(o.total) +
    '</strong></p>' +
    '<p style="font-size:14px;line-height:1.6;background:#faf7f2;padding:12px"><strong>' +
    esc_(o.name) +
    '</strong><br>' +
    esc_(o.phone) +
    (o.email ? ' · ' + esc_(o.email) : '') +
    '<br>' +
    esc_(o.address) +
    ', ' +
    esc_(o.city) +
    (o.notes ? '<br><em>Notes: ' + esc_(o.notes) + '</em>' : '') +
    '</p>' +
    '<p style="font-size:13px;color:#777">Estimated delivery: ' +
    esc_(o.eta) +
    '</p>' +
    '<p><a href="' +
    esc_(rowUrl) +
    '" style="display:inline-block;background:#111;color:#faf7f2;padding:10px 18px;text-decoration:none;font-size:13px">Open in Google Sheets</a></p>' +
    '</div>'

  MailApp.sendEmail({
    to: to,
    subject: '[' + o.storeName + '] New order ' + o.order_id + ' · ' + money_(o.total) + ' · ' + o.city,
    htmlBody: html,
    name: o.storeName,
  })

  notifyExtra_(o)
}

/**
 * TODO (optional): instant Telegram or WhatsApp alerts.
 *
 * Telegram: create a bot with @BotFather, send it a message, then store the token and your chat id in
 *   Project Settings → Script properties as TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID (never in the Sheet).
 *   Add the scope "https://www.googleapis.com/auth/script.external_request" to appsscript.json, then uncomment:
 *
 *   var props = PropertiesService.getScriptProperties();
 *   var token = props.getProperty('TELEGRAM_BOT_TOKEN'), chat = props.getProperty('TELEGRAM_CHAT_ID');
 *   if (token && chat) {
 *     UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
 *       method: 'post', contentType: 'application/json', muteHttpExceptions: true,
 *       payload: JSON.stringify({ chat_id: chat, text: 'New order ' + o.order_id + ' · ' + money_(o.total) + ' · ' + o.name + ' · ' + o.city })
 *     });
 *   }
 *
 * WhatsApp Cloud API: same idea with UrlFetchApp.fetch('https://graph.facebook.com/v19.0/<PHONE_ID>/messages', ...)
 *   and the access token kept in Script properties.
 */
function notifyExtra_(o) {
  // eslint-disable-line no-unused-vars
  // intentionally empty until you enable one of the hooks above
}

// ============================================================ order tracking

function handleTrack_(p) {
  var orderId = toStr_(p.order_id).toUpperCase()
  var phone = normalizePhone_(p.phone)
  var notFound = fail_(
    'We could not find an order with those details. Please check the order number and phone number.',
    'not_found',
  )
  if (!orderId || !phone) return notFound

  if (rateCount_('track', phone) >= LIMITS.TRACK_PER_WINDOW) {
    return fail_('Too many attempts. Please wait a few minutes and try again.', 'rate_limited')
  }
  rateBump_('track', phone, LIMITS.ORDER_WINDOW_SEC)

  var orders = readTab_(TAB.ORDERS)
  for (var i = 0; i < orders.rows.length; i++) {
    var r = orders.rows[i]
    // order id AND phone must both match, so an order number alone reveals nothing
    if (toStr_(r.order_id).toUpperCase() !== orderId || normalizePhone_(r.phone) !== phone) continue
    var items = []
    try {
      items = JSON.parse(toStr_(r.items_json)).map(function (l) {
        return { title: l.title, color: l.color, size: l.size, qty: l.qty }
      })
    } catch (err) {
      items = []
    }
    return {
      ok: true,
      order_id: toStr_(r.order_id),
      status: toStr_(r.status) || 'New',
      created_at: toStr_(r.created_at),
      tracking_number: toStr_(r.tracking_number),
      city: toStr_(r.city),
      total: toNum_(r.total),
      items: items,
    }
  }
  return notFound
}

// ============================================================ newsletter & reviews

function handleNewsletter_(body) {
  if (toStr_(body.website)) return { ok: true } // honeypot
  var email = toStr_(body.email).toLowerCase()
  if (!isEmail_(email)) return fail_('Please enter a valid email address.', 'validation')

  var cache = CacheService.getScriptCache()
  var key = 'rl_news_' + Utilities.base64Encode(email).slice(0, 60)
  if (cache.get(key)) return { ok: true } // same address again within a minute
  cache.put(key, '1', 60)

  var tab = readTab_(TAB.NEWSLETTER)
  if (!tab.sheet) return fail_('Sign-ups are not set up yet.', 'server_error')
  var already = tab.rows.some(function (r) {
    return toStr_(r.email).toLowerCase() === email
  })
  if (!already) {
    var values = { email: email, created_at: new Date(), source: toStr_(body.source).slice(0, 40) || 'web' }
    tab.sheet.appendRow(
      tab.headers.map(function (h) {
        return Object.prototype.hasOwnProperty.call(values, h) ? values[h] : ''
      }),
    )
  }
  return { ok: true } // never reveal whether the address was already subscribed
}

function handleReview_(body) {
  if (toStr_(body.website)) return { ok: true } // honeypot

  var handle = toStr_(body.product_handle)
  var name = toStr_(body.name)
  var city = toStr_(body.city)
  var rating = Number(body.rating)
  var text = toStr_(body.text)
  var photo = toStr_(body.photo_url)

  if (name.length < 2 || name.length > 60)
    return fail_('Please enter your name.', 'validation', { field: 'name' })
  if (city.length > 60) return fail_('City is too long.', 'validation', { field: 'city' })
  if (!(rating >= 1 && rating <= 5) || Math.floor(rating) !== rating)
    return fail_('Please choose a star rating.', 'validation', { field: 'rating' })
  if (text.length < 10 || text.length > 1000)
    return fail_('Please write between 10 and 1000 characters.', 'validation', { field: 'text' })
  if (photo && (!/^https:\/\/\S+$/.test(photo) || photo.length > 300))
    return fail_('The photo link must be a secure https link.', 'validation', { field: 'photo_url' })

  var productsTab = readTab_(TAB.PRODUCTS)
  var exists = productsTab.rows.some(function (r) {
    return toStr_(r.handle) === handle && ticked_(r, 'active')
  })
  if (!handle || !exists) return fail_('We could not find that product.', 'validation')

  var cache = CacheService.getScriptCache()
  var key = 'rl_review_' + Utilities.base64Encode(handle + '|' + name.toLowerCase()).slice(0, 60)
  if (cache.get(key))
    return fail_('Thank you, we already have your review. It will appear once approved.', 'rate_limited')
  cache.put(key, '1', 300)

  var tab = readTab_(TAB.REVIEWS)
  if (!tab.sheet) return fail_('Reviews are not set up yet.', 'server_error')
  var values = {
    id:
      'R' +
      new Date().getTime().toString(36).toUpperCase() +
      Math.floor(Math.random() * 1296)
        .toString(36)
        .toUpperCase(),
    product_handle: handle,
    name: name,
    city: city,
    rating: rating,
    text: text,
    photo_url: photo,
    verified: false, // tick this yourself after matching the buyer to an order
    approved: false, // nothing is shown on the website until you tick this
    created_at: new Date(),
  }
  tab.sheet.appendRow(
    tab.headers.map(function (h) {
      return Object.prototype.hasOwnProperty.call(values, h) ? values[h] : ''
    }),
  )
  return { ok: true }
}

// ============================================================ "TipTop" menu inside the Sheet

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('TipTop')
    .addItem('Refresh catalog cache', 'menuRefreshCache')
    .addSeparator()
    .addItem('Mark selected order Confirmed', 'menuMarkConfirmed')
    .addItem('Mark selected order Dispatched…', 'menuMarkDispatched')
    .addItem('Cancel selected order and restock', 'menuCancelAndRestock')
    .addItem('Open WhatsApp chat with customer', 'menuOpenWhatsApp')
    .addSeparator()
    .addItem('Reply to the selected website chat…', 'menuReplyChat')
    .addItem('Reset a customer password…', 'menuResetPassword')
    .addSeparator()
    .addItem('1. Create all tabs (first time)', 'menuCreateTabs')
    .addItem('2. Add missing Inventory rows from Products…', 'menuBuildInventory')
    .addSeparator()
    .addItem('Formatting & validation only', 'menuSetupSheet')
    .addToUi()
}

function menuRefreshCache() {
  clearCatalogCache_()
  SpreadsheetApp.getUi().alert('Done. The website will load your latest changes on its next visit.')
}

/** The Orders row the cursor is on (alerts and returns null if the user is somewhere else). */
function selectedOrder_() {
  var ui = SpreadsheetApp.getUi()
  var sheet = SpreadsheetApp.getActiveSheet()
  if (sheet.getName() !== TAB.ORDERS) {
    ui.alert('Click on an order row in the "Orders" tab first.')
    return null
  }
  var row = sheet.getActiveRange().getRow()
  if (row < 2) {
    ui.alert('Click on an order row (not the header) first.')
    return null
  }
  var headers = sheet
    .getRange(1, 1, 1, sheet.getLastColumn())
    .getValues()[0]
    .map(function (h) {
      return String(h).trim()
    })
  var data = sheet.getRange(row, 1, 1, headers.length).getValues()[0]
  var obj = {}
  headers.forEach(function (h, i) {
    obj[h] = data[i]
  })
  if (!toStr_(obj.order_id)) {
    ui.alert('That row has no order in it.')
    return null
  }
  return { sheet: sheet, row: row, headers: headers, data: obj }
}

function setCell_(sel, header, value) {
  var col = sel.headers.indexOf(header) + 1
  if (col > 0) sel.sheet.getRange(sel.row, col).setValue(value)
}

function menuMarkConfirmed() {
  var sel = selectedOrder_()
  if (!sel) return
  setCell_(sel, 'status', 'Confirmed')
}

function menuMarkDispatched() {
  var sel = selectedOrder_()
  if (!sel) return
  var ui = SpreadsheetApp.getUi()
  var res = ui.prompt(
    'Dispatch order ' + sel.data.order_id,
    'Courier tracking number (CN):',
    ui.ButtonSet.OK_CANCEL,
  )
  if (res.getSelectedButton() !== ui.Button.OK) return
  setCell_(sel, 'status', 'Dispatched')
  setCell_(sel, 'tracking_number', res.getResponseText().trim())
}

/** Cancels the order and puts the stock back (skips made-to-order variants, which have no shelf stock). */
function menuCancelAndRestock() {
  var sel = selectedOrder_()
  if (!sel) return
  var ui = SpreadsheetApp.getUi()
  if (toStr_(sel.data.status) === 'Cancelled') {
    ui.alert('This order is already cancelled.')
    return
  }
  var ok = ui.alert(
    'Cancel order ' + sel.data.order_id + ' and return its items to stock?',
    ui.ButtonSet.YES_NO,
  )
  if (ok !== ui.Button.YES) return

  var lock = LockService.getScriptLock()
  lock.waitLock(20000)
  try {
    var lines = []
    try {
      lines = JSON.parse(toStr_(sel.data.items_json))
    } catch (err) {
      lines = []
    }
    var inventory = readTab_(TAB.INVENTORY)
    var bySku = {}
    inventory.rows.forEach(function (r) {
      bySku[toStr_(r.variant_sku)] = r
    })
    lines.forEach(function (l) {
      var v = bySku[l.sku]
      if (!v || toBool_(v.allow_backorder, false)) return
      inventory.sheet
        .getRange(v._row, inventory.index.stock)
        .setValue((toNum_(v.stock) || 0) + Number(l.qty || 0))
    })
    setCell_(sel, 'status', 'Cancelled')
  } finally {
    lock.releaseLock()
  }
  clearCatalogCache_()
}

function menuOpenWhatsApp() {
  var sel = selectedOrder_()
  if (!sel) return
  var phone = normalizePhone_(sel.data.phone) || toStr_(sel.data.phone).replace(/\D/g, '')
  var store = toStr_(readSettings_().store_name) || 'TipTop Abaya House'
  var items = ''
  try {
    items = JSON.parse(toStr_(sel.data.items_json))
      .map(function (l) {
        return l.qty + ' x ' + l.title + ' (' + l.color + ', size ' + l.size + ')'
      })
      .join(', ')
  } catch (err) {
    items = ''
  }

  var message =
    'Assalam o Alaikum ' +
    toStr_(sel.data.customer_name) +
    ', this is ' +
    store +
    '.\n' +
    'We received your order ' +
    sel.data.order_id +
    (items ? ' for ' + items : '') +
    ' (total ' +
    money_(toNum_(sel.data.total) || 0) +
    ').\n' +
    'Delivery address: ' +
    toStr_(sel.data.address) +
    ', ' +
    toStr_(sel.data.city) +
    '.\n' +
    'Please reply YES to confirm your order. Thank you!'
  var link = 'https://wa.me/' + phone + '?text=' + encodeURIComponent(message)

  var html = HtmlService.createHtmlOutput(
    '<p style="font-family:Arial;font-size:14px">Chat with <strong>' +
      esc_(sel.data.customer_name) +
      '</strong> about order ' +
      esc_(sel.data.order_id) +
      ':</p>' +
      '<p><a href="' +
      esc_(link) +
      '" target="_blank" style="font-family:Arial;background:#25D366;color:#fff;padding:10px 16px;text-decoration:none;display:inline-block">Open WhatsApp</a></p>',
  )
    .setWidth(380)
    .setHeight(130)
  SpreadsheetApp.getUi().showModalDialog(html, 'WhatsApp')
}

// ============================================================ first-time setup (formatting & validation)

function menuSetupSheet() {
  var ui = SpreadsheetApp.getUi()
  var ok = ui.alert(
    'First-time setup',
    'This freezes header rows, adds the status dropdown and checkboxes, and colours the Orders and Inventory tabs. Your data is not deleted. Continue?',
    ui.ButtonSet.YES_NO,
  )
  if (ok !== ui.Button.YES) return
  var report = setupSheet_()
  ui.alert('Setup finished.\n\n' + report.join('\n'))
}

function colLetter_(n) {
  var s = ''
  while (n > 0) {
    var m = (n - 1) % 26
    s = String.fromCharCode(65 + m) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

function setupSheet_() {
  var ss = getSpreadsheet_()
  var report = []
  Object.keys(TAB).forEach(function (k) {
    var sheet = ss.getSheetByName(TAB[k])
    if (!sheet) {
      report.push('Missing tab: ' + TAB[k] + ' (use TipTop > 1. Create all tabs)')
      return
    }
    sheet.setFrozenRows(1)
    var lastCol = Math.max(sheet.getLastColumn(), 1)
    sheet.getRange(1, 1, 1, lastCol).setFontWeight('bold').setBackground('#f1ece4')
    report.push('Formatted: ' + TAB[k])
  })

  // checkboxes (blank cells in rows that have data are filled first so what you see is what the website reads)
  Object.keys(BOOLEAN_COLUMNS).forEach(function (tabName) {
    var tab = readTab_(tabName)
    if (!tab.sheet) return
    Object.keys(BOOLEAN_COLUMNS[tabName]).forEach(function (col) {
      var c = tab.index[col]
      if (!c) return
      var blankValue = BOOLEAN_COLUMNS[tabName][col]
      var lastRow = tab.sheet.getLastRow()
      if (lastRow >= 2) {
        var range = tab.sheet.getRange(2, c, lastRow - 1, 1)
        var firstCol = tab.sheet.getRange(2, 1, lastRow - 1, 1).getValues()
        var vals = range.getValues().map(function (row, i) {
          var v = row[0]
          if (typeof v === 'boolean') return [v]
          if (toStr_(v) === '') return [firstCol[i][0] === '' ? '' : blankValue]
          return [toBool_(v, blankValue)]
        })
        range.setValues(vals)
      }
      var rows = Math.max(tab.sheet.getMaxRows() - 1, 1)
      tab.sheet
        .getRange(2, c, rows, 1)
        .setDataValidation(SpreadsheetApp.newDataValidation().requireCheckbox().build())
    })
  })

  // Orders: status dropdown + colours
  var orders = readTab_(TAB.ORDERS)
  if (orders.sheet && orders.index.status) {
    var sc = orders.index.status
    var maxRows = Math.max(orders.sheet.getMaxRows() - 1, 1)
    orders.sheet
      .getRange(2, sc, maxRows, 1)
      .setDataValidation(
        SpreadsheetApp.newDataValidation()
          .requireValueInList(ORDER_STATUSES, true)
          .setAllowInvalid(false)
          .build(),
      )
    var area = orders.sheet.getRange(2, 1, maxRows, orders.sheet.getLastColumn())
    var L = colLetter_(sc)
    var rule = function (status, color) {
      return SpreadsheetApp.newConditionalFormatRule()
        .whenFormulaSatisfied('=$' + L + '2="' + status + '"')
        .setBackground(color)
        .setRanges([area])
        .build()
    }
    orders.sheet.setConditionalFormatRules([
      rule('New', '#fff2cc'), // yellow
      rule('Confirmed', '#ead1dc'),
      rule('Dispatched', '#cfe2f3'), // blue
      rule('Delivered', '#d9ead3'), // green
      rule('Cancelled', '#e0e0e0'), // grey
      rule('Returned', '#f4cccc'),
    ])
    if (orders.index.phone) orders.sheet.getRange(2, orders.index.phone, maxRows, 1).setNumberFormat('@')
    if (orders.index.created_at)
      orders.sheet.getRange(2, orders.index.created_at, maxRows, 1).setNumberFormat('yyyy-mm-dd hh:mm')
    report.push('Orders: status dropdown and colours applied')
  }

  // Inventory: low stock (<= 2, and not a made-to-order variant) in red
  var inv = readTab_(TAB.INVENTORY)
  if (inv.sheet && inv.index.stock) {
    var rowsInv = Math.max(inv.sheet.getMaxRows() - 1, 1)
    var areaInv = inv.sheet.getRange(2, 1, rowsInv, inv.sheet.getLastColumn())
    var sL = colLetter_(inv.index.stock)
    var bL = inv.index.allow_backorder ? colLetter_(inv.index.allow_backorder) : null
    var formula = bL
      ? '=AND($' + sL + '2<>"",$' + sL + '2<=2,NOT($' + bL + '2=TRUE))'
      : '=AND($' + sL + '2<>"",$' + sL + '2<=2)'
    inv.sheet.setConditionalFormatRules([
      SpreadsheetApp.newConditionalFormatRule()
        .whenFormulaSatisfied(formula)
        .setBackground('#f4cccc')
        .setRanges([areaInv])
        .build(),
    ])
    report.push('Inventory: stock of 2 or less shows red')
  }

  // Cities: keep day ranges as text so Sheets never turns "2-3" into a date
  var cities = readTab_(TAB.CITIES)
  if (cities.sheet && cities.index.delivery_days) {
    cities.sheet
      .getRange(2, cities.index.delivery_days, Math.max(cities.sheet.getMaxRows() - 1, 1), 1)
      .setNumberFormat('@')
  }

  clearCatalogCache_()
  return report
}

// ============================================================ build the whole Sheet from the menu (no CSV import needed)

/** "DB" for Dusty Blue, "BLA" for Black. Made unique per product, so two colours never share a SKU. */
function colorCodes_(names) {
  var used = {}
  var out = {}
  names.forEach(function (name) {
    var words = String(name).trim().split(/\s+/)
    var base =
      words.length > 1
        ? words
            .map(function (w) {
              return w.charAt(0)
            })
            .join('')
            .toUpperCase()
        : String(name).slice(0, 3).toUpperCase()
    var code = base
    for (var i = 2; used[code]; i++) code = base + i
    used[code] = true
    out[name] = code
  })
  return out
}

/** Writes one tab from the embedded starter data: headers, rows, and "keep as text" for the day-range columns. */
function writeSeedTab_(sheet, name) {
  var seed = SEED_[name]
  var width = seed.headers.length
  sheet.getRange(1, 1, 1, width).setValues([seed.headers])
  if (!seed.rows.length) return
  var textCols = { Cities: ['delivery_days'], Settings: [] }
  ;(textCols[name] || []).forEach(function (h) {
    var c = seed.headers.indexOf(h) + 1
    if (c) sheet.getRange(2, c, seed.rows.length, 1).setNumberFormat('@')
  })
  sheet.getRange(2, 1, seed.rows.length, width).setValues(
    seed.rows.map(function (r) {
      return seed.headers.map(function (h, i) {
        return r[i] === undefined ? '' : r[i]
      })
    }),
  )
}

/**
 * One Inventory row for every colour x size of every product that does not have one yet. Never changes or deletes
 * existing rows. Made-to-order products get stock 0 with back-orders allowed. Returns how many rows were added.
 */
function addMissingInventory_(defaultStock) {
  var products = readTab_(TAB.PRODUCTS)
  var inv = readTab_(TAB.INVENTORY)
  if (!inv.sheet) return 0
  var haveSku = {}
  var haveCombo = {}
  inv.rows.forEach(function (r) {
    haveSku[toStr_(r.variant_sku)] = true
    haveCombo[toStr_(r.handle) + '|' + toStr_(r.color).toLowerCase() + '|' + toStr_(r.size)] = true
  })

  var add = []
  products.rows.forEach(function (p) {
    var handle = toStr_(p.handle)
    var sku = toStr_(p.sku)
    if (!handle || !sku) return
    var colors = toList_(p.colors)
    var sizes = toList_(p.sizes)
    var codes = colorCodes_(colors)
    var madeToOrder = toStr_(p.stock_status).toLowerCase() === 'made_to_order'
    colors.forEach(function (color) {
      sizes.forEach(function (size) {
        var variantSku = sku + '-' + codes[color] + '-' + size
        if (haveSku[variantSku] || haveCombo[handle + '|' + color.toLowerCase() + '|' + size]) return
        haveSku[variantSku] = true
        var values = {
          variant_sku: variantSku,
          handle: handle,
          color: color,
          size: size,
          stock: madeToOrder ? 0 : defaultStock,
          allow_backorder: madeToOrder,
        }
        add.push(
          inv.headers.map(function (h) {
            return Object.prototype.hasOwnProperty.call(values, h) ? values[h] : ''
          }),
        )
      })
    })
  })
  if (add.length) {
    inv.sheet.getRange(inv.sheet.getLastRow() + 1, 1, add.length, inv.headers.length).setValues(add)
    clearCatalogCache_()
  }
  return add.length
}

// Settings that "1. Create all tabs" fills in when their cell is still empty (the shop's own public links and address).
var FILL_IF_BLANK_SETTINGS = ['store_address', 'instagram_url', 'facebook_url', 'tiktok_url', 'youtube_url']

/**
 * For a Settings tab that already exists: adds any setting row that is missing (new versions of the website
 * read new keys) and fills the shop's social links and address when they are still empty. Never changes a value you typed.
 * Returns the keys that were added or filled.
 */
function syncSettings_() {
  var tab = readTab_(TAB.SETTINGS)
  if (!tab.sheet || !tab.index.key || !tab.index.value) return []
  var seed = SEED_.Settings
  var kCol = seed.headers.indexOf('key')
  var vCol = seed.headers.indexOf('value')
  var nCol = seed.headers.indexOf('note')
  var byKey = {}
  tab.rows.forEach(function (r) {
    byKey[toStr_(r.key)] = r
  })

  var changed = []
  var add = []
  seed.rows.forEach(function (s) {
    var key = String(s[kCol])
    var row = byKey[key]
    if (!row) {
      var values = { key: key, value: s[vCol], note: nCol >= 0 ? s[nCol] : '' }
      add.push(
        tab.headers.map(function (h) {
          return Object.prototype.hasOwnProperty.call(values, h) ? values[h] : ''
        }),
      )
      changed.push(key)
    } else if (
      FILL_IF_BLANK_SETTINGS.indexOf(key) !== -1 &&
      toStr_(row.value) === '' &&
      toStr_(s[vCol]) !== ''
    ) {
      tab.sheet.getRange(row._row, tab.index.value).setValue(s[vCol])
      changed.push(key)
    }
  })
  if (add.length)
    tab.sheet.getRange(tab.sheet.getLastRow() + 1, 1, add.length, tab.headers.length).setValues(add)
  if (changed.length) clearCatalogCache_()
  return changed
}

/** Creates every missing tab with its headers and the starter data. Tabs that already hold data are left alone. */
function createTabs_() {
  var ss = getSpreadsheet_()
  var created = []
  var kept = []
  Object.keys(TAB).forEach(function (k) {
    var name = TAB[k]
    var sheet = ss.getSheetByName(name)
    var hasData =
      sheet &&
      sheet.getLastRow() > 0 &&
      sheet.getLastColumn() > 0 &&
      String(sheet.getRange(1, 1).getValue()).trim() !== ''
    if (hasData) {
      kept.push(name)
      return
    }
    if (!sheet) sheet = ss.insertSheet(name)
    writeSeedTab_(sheet, name)
    created.push(name)
  })

  var inventoryRows = created.indexOf(TAB.INVENTORY) !== -1 ? addMissingInventory_(6) : 0

  // the empty default tab is no longer needed
  var blank = ss.getSheetByName('Sheet1') || ss.getSheetByName('Sheet 1')
  if (blank && created.length && ss.getSheets().length > 1) {
    var v = blank.getDataRange().getValues()
    var isEmpty = !v.length || (v.length === 1 && v[0].length <= 1 && toStr_(v[0][0]) === '')
    if (isEmpty) ss.deleteSheet(blank)
  }
  var settingsSynced = kept.indexOf(TAB.SETTINGS) !== -1 ? syncSettings_() : []
  var report = setupSheet_()
  return {
    created: created,
    kept: kept,
    inventoryRows: inventoryRows,
    settingsSynced: settingsSynced,
    report: report,
  }
}

function menuCreateTabs() {
  var ui = SpreadsheetApp.getUi()
  var res = createTabs_()
  var lines = []
  lines.push(res.created.length ? 'Created: ' + res.created.join(', ') : 'No new tabs were needed.')
  if (res.kept.length) lines.push('Left as they are (they already have data): ' + res.kept.join(', '))
  if (res.settingsSynced.length) lines.push('Settings updated: ' + res.settingsSynced.join(', '))
  if (res.inventoryRows)
    lines.push(
      'Inventory: ' +
        res.inventoryRows +
        ' rows added, 6 in stock each. Change the numbers to your real stock.',
    )
  lines.push(
    '',
    'Next: change the products, prices and stock right here in the Sheet. The Settings tab has your store details to replace.',
  )
  ui.alert('TipTop Store is ready.\n\n' + lines.join('\n'))
}

function menuBuildInventory() {
  var ui = SpreadsheetApp.getUi()
  var res = ui.prompt(
    'Add missing Inventory rows',
    'Stock to give each NEW colour/size row (a number, 0 or more):',
    ui.ButtonSet.OK_CANCEL,
  )
  if (res.getSelectedButton() !== ui.Button.OK) return
  var stock = Number(res.getResponseText())
  if (!isFinite(stock) || stock < 0 || Math.floor(stock) !== stock) {
    ui.alert('Please type a whole number such as 5.')
    return
  }
  var lock = LockService.getScriptLock()
  lock.waitLock(20000)
  var added
  try {
    added = addMissingInventory_(stock)
  } finally {
    lock.releaseLock()
  }
  ui.alert(
    added
      ? added + ' Inventory rows added.'
      : 'Nothing to add: every colour and size already has an Inventory row.',
  )
}

// ============================================================ accounts (sign up, log in, profile) and chat

var AUTH = {
  HASH_ROUNDS: 200, // password hashing rounds (Apps Script has no bcrypt, so HMAC-SHA256 is repeated)
  TOKEN_DAYS: 30, // how long a login lasts
  MIN_PASSWORD: 8,
  LOGIN_PER_WINDOW: 5, // wrong passwords per e-mail per 10 minutes
  SIGNUP_PER_WINDOW: 5,
  SIGNUPS_PER_HOUR: 40, // all visitors together
  CHAT_PER_WINDOW: 20, // chat messages per customer per 10 minutes
  CHAT_MAX_CHARS: 1000,
  CHAT_KEEP: 200, // newest messages sent back to the website
}

/** Secret used to sign logins and to salt password hashes. Created once, kept in Script properties, never in the Sheet. */
function authSecret_() {
  var props = PropertiesService.getScriptProperties()
  var secret = props.getProperty('AUTH_SECRET')
  if (!secret) {
    secret = Utilities.getUuid() + Utilities.getUuid()
    props.setProperty('AUTH_SECRET', secret)
  }
  return secret
}

function bytesToHex_(bytes) {
  return bytes
    .map(function (b) {
      var h = (b < 0 ? b + 256 : b).toString(16)
      return h.length === 1 ? '0' + h : h
    })
    .join('')
}

function hmacHex_(key, message) {
  return bytesToHex_(Utilities.computeHmacSha256Signature(message, key))
}

function hashPassword_(password, salt) {
  var key = authSecret_() + ':' + salt
  var h = hmacHex_(key, password)
  for (var i = 1; i < AUTH.HASH_ROUNDS; i++) h = hmacHex_(key, h + ':' + password)
  return h
}

function safeEqual_(a, b) {
  a = String(a)
  b = String(b)
  if (a.length !== b.length) return false
  var diff = 0
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

function newSalt_() {
  return Utilities.getUuid().replace(/-/g, '')
}

function newId_(prefix) {
  return (
    prefix +
    new Date().getTime().toString(36).toUpperCase() +
    Math.floor(Math.random() * 1679616)
      .toString(36)
      .toUpperCase()
  )
}

/** A login is "userId.expiry.passwordTag.signature". Changing the password changes the tag, which logs out every old session. */
function makeToken_(user) {
  var expires = Math.floor(new Date().getTime() / 1000) + AUTH.TOKEN_DAYS * 86400
  var payload = toStr_(user.user_id) + '.' + expires + '.' + toStr_(user.password_hash).slice(0, 8)
  return payload + '.' + hmacHex_(authSecret_(), payload).slice(0, 40)
}

/** Creates a tab (with its headers) the first time it is needed, so older Sheets keep working after an update. */
function tabWithHeaders_(name) {
  var ss = getSpreadsheet_()
  if (!ss.getSheetByName(name)) {
    var sheet = ss.insertSheet(name)
    writeSeedTab_(sheet, name)
  }
  return readTab_(name)
}

/** Adds a column at the right end of a tab if it is missing (for example Orders.user_id). */
function ensureColumn_(tabName, header) {
  var sheet = getSpreadsheet_().getSheetByName(tabName)
  if (!sheet) return
  var width = sheet.getLastColumn()
  var head = width
    ? sheet
        .getRange(1, 1, 1, width)
        .getValues()[0]
        .map(function (h) {
          return String(h).trim()
        })
    : []
  if (head.indexOf(header) === -1) sheet.getRange(1, head.length + 1).setValue(header)
}

function authFail_() {
  return fail_('Please log in again.', 'auth')
}

/** { user, tab } for a valid login token, otherwise null. */
function authUser_(token) {
  var parts = toStr_(token).split('.')
  if (parts.length !== 4) return null
  var payload = parts.slice(0, 3).join('.')
  if (!safeEqual_(hmacHex_(authSecret_(), payload).slice(0, 40), parts[3])) return null
  if (Number(parts[1]) < Math.floor(new Date().getTime() / 1000)) return null
  var tab = tabWithHeaders_(TAB.USERS)
  for (var i = 0; i < tab.rows.length; i++) {
    var u = tab.rows[i]
    if (toStr_(u.user_id) !== parts[0]) continue
    if (toStr_(u.status).toLowerCase() === 'disabled') return null
    if (toStr_(u.password_hash).slice(0, 8) !== parts[2]) return null
    return { user: u, tab: tab }
  }
  return null
}

function publicUser_(u) {
  return {
    id: toStr_(u.user_id),
    name: toStr_(u.name),
    email: toStr_(u.email),
    phone: toStr_(u.phone),
    city: toStr_(u.city),
    address: toStr_(u.address),
  }
}

function setUserCells_(auth, values) {
  Object.keys(values).forEach(function (h) {
    var col = auth.tab.index[h]
    if (col) auth.tab.sheet.getRange(auth.user._row, col).setValue(values[h])
  })
}

function checkPassword_(password) {
  if (password.length < AUTH.MIN_PASSWORD)
    return 'Your password needs at least ' + AUTH.MIN_PASSWORD + ' characters.'
  if (password.length > 100) return 'That password is too long.'
  return ''
}

function handleSignup_(body) {
  if (toStr_(body.website)) return fail_('Could not create the account.', 'validation') // honeypot
  var name = toStr_(body.name)
  var email = toStr_(body.email).toLowerCase()
  var password = String(body.password === undefined || body.password === null ? '' : body.password)
  var rawPhone = toStr_(body.phone)
  var phone = rawPhone ? normalizePhone_(rawPhone) : ''

  if (name.length < 2 || name.length > 60)
    return fail_('Please enter your name.', 'validation', { field: 'name' })
  if (!isEmail_(email)) return fail_('Please enter a valid email address.', 'validation', { field: 'email' })
  if (rawPhone && !phone)
    return fail_('Please enter a valid Pakistani mobile number, for example 0300 1234567.', 'validation', {
      field: 'phone',
    })
  var pwProblem = checkPassword_(password)
  if (pwProblem) return fail_(pwProblem, 'validation', { field: 'password' })

  if (
    rateCount_('signup', email) >= AUTH.SIGNUP_PER_WINDOW ||
    rateCount_('signup', 'all') >= AUTH.SIGNUPS_PER_HOUR
  ) {
    return fail_('Too many attempts. Please wait a few minutes and try again.', 'rate_limited')
  }
  rateBump_('signup', email, LIMITS.ORDER_WINDOW_SEC)
  rateBump_('signup', 'all', 3600)

  var lock = LockService.getScriptLock()
  try {
    lock.waitLock(20000)
  } catch (err) {
    return fail_('We are very busy right now. Please try again in a moment.', 'busy')
  }
  var row
  try {
    var tab = tabWithHeaders_(TAB.USERS)
    var exists = tab.rows.some(function (r) {
      return toStr_(r.email).toLowerCase() === email
    })
    if (exists)
      return fail_('An account with this email already exists. Please log in.', 'exists', { field: 'email' })
    var salt = newSalt_()
    var now = new Date()
    row = {
      user_id: newId_('U'),
      email: email,
      name: name,
      phone: phone,
      password_hash: hashPassword_(password, salt),
      salt: salt,
      city: '',
      address: '',
      created_at: now,
      last_login: now,
      status: 'active',
    }
    tab.sheet.appendRow(
      tab.headers.map(function (h) {
        return Object.prototype.hasOwnProperty.call(row, h) ? row[h] : ''
      }),
    )
  } finally {
    lock.releaseLock()
  }
  return { ok: true, token: makeToken_(row), user: publicUser_(row) }
}

function handleLogin_(body) {
  var email = toStr_(body.email).toLowerCase()
  var password = String(body.password === undefined || body.password === null ? '' : body.password)
  var wrong = fail_('Incorrect email or password.', 'bad_login')
  if (!isEmail_(email) || !password || password.length > 100) return wrong
  if (rateCount_('login', email) >= AUTH.LOGIN_PER_WINDOW) {
    return fail_('Too many attempts. Please wait a few minutes and try again.', 'rate_limited')
  }

  var tab = tabWithHeaders_(TAB.USERS)
  var user = null
  for (var i = 0; i < tab.rows.length; i++) {
    if (toStr_(tab.rows[i].email).toLowerCase() === email) {
      user = tab.rows[i]
      break
    }
  }
  // hash even when the account does not exist, so the answer takes the same time
  var candidate = hashPassword_(password, user ? toStr_(user.salt) : 'no-such-account')
  var ok =
    !!user &&
    toStr_(user.status).toLowerCase() !== 'disabled' &&
    safeEqual_(candidate, toStr_(user.password_hash))
  if (!ok) {
    rateBump_('login', email, LIMITS.ORDER_WINDOW_SEC)
    return wrong
  }
  var auth = { user: user, tab: tab }
  setUserCells_(auth, { last_login: new Date() })
  return { ok: true, token: makeToken_(user), user: publicUser_(user) }
}

function handleMe_(body) {
  var auth = authUser_(body.token)
  if (!auth) return authFail_()
  return { ok: true, user: publicUser_(auth.user) }
}

function handleUpdateProfile_(body) {
  var auth = authUser_(body.token)
  if (!auth) return authFail_()
  var name = toStr_(body.name)
  var rawPhone = toStr_(body.phone)
  var phone = rawPhone ? normalizePhone_(rawPhone) : ''
  var city = toStr_(body.city)
  var address = toStr_(body.address)
  if (name.length < 2 || name.length > 60)
    return fail_('Please enter your name.', 'validation', { field: 'name' })
  if (rawPhone && !phone)
    return fail_('Please enter a valid Pakistani mobile number, for example 0300 1234567.', 'validation', {
      field: 'phone',
    })
  if (city.length > 60) return fail_('City is too long.', 'validation', { field: 'city' })
  if (address.length > 300) return fail_('Address is too long.', 'validation', { field: 'address' })
  setUserCells_(auth, { name: name, phone: phone, city: city, address: address })
  auth.user.name = name
  auth.user.phone = phone
  auth.user.city = city
  auth.user.address = address
  return { ok: true, user: publicUser_(auth.user) }
}

function handleChangePassword_(body) {
  var auth = authUser_(body.token)
  if (!auth) return authFail_()
  var current = String(
    body.current_password === undefined || body.current_password === null ? '' : body.current_password,
  )
  var next = String(body.new_password === undefined || body.new_password === null ? '' : body.new_password)
  var key = toStr_(auth.user.user_id)
  if (rateCount_('login', key) >= AUTH.LOGIN_PER_WINDOW) {
    return fail_('Too many attempts. Please wait a few minutes and try again.', 'rate_limited')
  }
  if (!safeEqual_(hashPassword_(current, toStr_(auth.user.salt)), toStr_(auth.user.password_hash))) {
    rateBump_('login', key, LIMITS.ORDER_WINDOW_SEC)
    return fail_('Your current password is not correct.', 'validation', { field: 'current_password' })
  }
  var problem = checkPassword_(next)
  if (problem) return fail_(problem, 'validation', { field: 'new_password' })
  var salt = newSalt_()
  var hash = hashPassword_(next, salt)
  setUserCells_(auth, { password_hash: hash, salt: salt })
  auth.user.password_hash = hash
  return { ok: true, token: makeToken_(auth.user) }
}

function handleMyOrders_(body) {
  var auth = authUser_(body.token)
  if (!auth) return authFail_()
  var uid = toStr_(auth.user.user_id)
  var orders = readTab_(TAB.ORDERS)
    .rows.filter(function (r) {
      return toStr_(r.user_id) === uid
    })
    .reverse()
    .slice(0, 50)
    .map(function (r) {
      var items = []
      try {
        items = JSON.parse(toStr_(r.items_json)).map(function (l) {
          return { title: l.title, color: l.color, size: l.size, qty: l.qty, handle: l.handle }
        })
      } catch (err) {
        items = []
      }
      return {
        order_id: toStr_(r.order_id),
        created_at: toStr_(r.created_at),
        status: toStr_(r.status) || 'New',
        tracking_number: toStr_(r.tracking_number),
        city: toStr_(r.city),
        total: toNum_(r.total),
        payment_method: toStr_(r.payment_method),
        items: items,
      }
    })
  return { ok: true, orders: orders }
}

// ---- chat between a logged-in customer and the store (replies are typed in the Chats tab, or with the TipTop menu)

function handleChatList_(body) {
  var auth = authUser_(body.token)
  if (!auth) return authFail_()
  var uid = toStr_(auth.user.user_id)
  var chats = tabWithHeaders_(TAB.CHATS)
  var mine = chats.rows.filter(function (r) {
    return toStr_(r.user_id) === uid
  })
  var readCol = chats.index.read
  mine.forEach(function (r) {
    if (toStr_(r.sender) === 'store' && !toBool_(r.read, false) && readCol) {
      chats.sheet.getRange(r._row, readCol).setValue(true)
    }
  })
  var messages = mine.slice(-AUTH.CHAT_KEEP).map(function (r) {
    return {
      id: toStr_(r.msg_id),
      sender: toStr_(r.sender) === 'store' ? 'store' : 'customer',
      text: toStr_(r.message),
      created_at: toStr_(r.created_at),
    }
  })
  return { ok: true, messages: messages }
}

function handleChatSend_(body) {
  var auth = authUser_(body.token)
  if (!auth) return authFail_()
  var uid = toStr_(auth.user.user_id)
  var text = toStr_(body.text)
  if (!text) return fail_('Please type a message.', 'validation')
  if (text.length > AUTH.CHAT_MAX_CHARS)
    return fail_('That message is too long (up to ' + AUTH.CHAT_MAX_CHARS + ' characters).', 'validation')
  if (rateCount_('chat', uid) >= AUTH.CHAT_PER_WINDOW) {
    return fail_('You are sending messages very quickly. Please wait a moment.', 'rate_limited')
  }
  rateBump_('chat', uid, LIMITS.ORDER_WINDOW_SEC)

  var lock = LockService.getScriptLock()
  try {
    lock.waitLock(20000)
  } catch (err) {
    return fail_('We are very busy right now. Please try again in a moment.', 'busy')
  }
  var row
  try {
    var chats = tabWithHeaders_(TAB.CHATS)
    row = {
      msg_id: newId_('M'),
      user_id: uid,
      name: toStr_(auth.user.name),
      email: toStr_(auth.user.email),
      sender: 'customer',
      message: text,
      created_at: new Date(),
      read: false, // becomes TRUE when you reply from the menu
    }
    chats.sheet.appendRow(
      chats.headers.map(function (h) {
        return Object.prototype.hasOwnProperty.call(row, h) ? row[h] : ''
      }),
    )
  } finally {
    lock.releaseLock()
  }
  return {
    ok: true,
    message: { id: row.msg_id, sender: 'customer', text: text, created_at: toStr_(row.created_at) },
  }
}

function handleChatUnread_(body) {
  var auth = authUser_(body.token)
  if (!auth) return authFail_()
  var uid = toStr_(auth.user.user_id)
  var count = tabWithHeaders_(TAB.CHATS).rows.filter(function (r) {
    return toStr_(r.user_id) === uid && toStr_(r.sender) === 'store' && !toBool_(r.read, false)
  }).length
  return { ok: true, unread: count }
}

/** Replies to the customer whose chat row is selected in the Chats tab, and marks their messages as answered. */
function menuReplyChat() {
  var ui = SpreadsheetApp.getUi()
  var sheet = SpreadsheetApp.getActiveSheet()
  if (sheet.getName() !== TAB.CHATS) {
    ui.alert('Click on a message row in the "Chats" tab first.')
    return
  }
  var row = sheet.getActiveRange().getRow()
  if (row < 2) {
    ui.alert('Click on a message row (not the header) first.')
    return
  }
  var chats = readTab_(TAB.CHATS)
  var picked = null
  chats.rows.forEach(function (r) {
    if (r._row === row) picked = r
  })
  if (!picked || !toStr_(picked.user_id)) {
    ui.alert('That row has no message in it.')
    return
  }
  var res = ui.prompt('Reply to ' + toStr_(picked.name), 'Your message:', ui.ButtonSet.OK_CANCEL)
  if (res.getSelectedButton() !== ui.Button.OK) return
  var text = res.getResponseText().trim()
  if (!text) return
  var uid = toStr_(picked.user_id)
  var values = {
    msg_id: newId_('M'),
    user_id: uid,
    name: toStr_(picked.name),
    email: toStr_(picked.email),
    sender: 'store',
    message: text.slice(0, AUTH.CHAT_MAX_CHARS),
    created_at: new Date(),
    read: false,
  }
  var lock = LockService.getScriptLock()
  lock.waitLock(20000)
  try {
    chats.rows.forEach(function (r) {
      if (
        toStr_(r.user_id) === uid &&
        toStr_(r.sender) === 'customer' &&
        !toBool_(r.read, false) &&
        chats.index.read
      ) {
        chats.sheet.getRange(r._row, chats.index.read).setValue(true)
      }
    })
    chats.sheet.appendRow(
      chats.headers.map(function (h) {
        return Object.prototype.hasOwnProperty.call(values, h) ? values[h] : ''
      }),
    )
  } finally {
    lock.releaseLock()
  }
}

/** For "I forgot my password": sets a temporary password for a customer and shows it to you, to pass on. */
function menuResetPassword() {
  var ui = SpreadsheetApp.getUi()
  var res = ui.prompt('Reset a customer password', "The customer's e-mail address:", ui.ButtonSet.OK_CANCEL)
  if (res.getSelectedButton() !== ui.Button.OK) return
  var email = res.getResponseText().trim().toLowerCase()
  var tab = tabWithHeaders_(TAB.USERS)
  var user = null
  tab.rows.forEach(function (r) {
    if (toStr_(r.email).toLowerCase() === email) user = r
  })
  if (!user) {
    ui.alert('No customer account has that e-mail address.')
    return
  }
  var alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  var temp = ''
  for (var i = 0; i < 10; i++) temp += alphabet.charAt(Math.floor(Math.random() * alphabet.length))
  var salt = newSalt_()
  setUserCells_({ user: user, tab: tab }, { password_hash: hashPassword_(temp, salt), salt: salt })
  ui.alert(
    'Temporary password for ' +
      email +
      ':\n\n' +
      temp +
      '\n\nSend it to the customer. They can change it in My account > Security.',
  )
}

// ============================================================ starter data (generated)
// <<SEED-START>>
// Generated by "npm run sheets:seed" from data/google-sheets/*.csv. Do not edit by hand.
var SEED_ = {
  Products: {
    headers: [
      'id',
      'handle',
      'title',
      'sku',
      'category',
      'style',
      'fabric',
      'colors',
      'color_hex',
      'sizes',
      'price',
      'compare_at_price',
      'stock_status',
      'delivery_note',
      'badges',
      'description',
      'details',
      'care',
      'images',
      'featured',
      'active',
      'sort_order',
      'model_note',
    ],
    rows: [
      [
        1,
        'classic-abaya-001',
        'Classic Abaya 001',
        'TT-ABY-001',
        'Everyday',
        'Classic',
        '',
        'White,Maroon,Mocha,Black,Aubergine,Plum',
        '#f3f1ec,#47121f,#8a6a5a,#1a1a1a,#3d1f3a,#4b2546',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Classic Abaya 001 from TipTop Abaya House, available in 6 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Classic|Colours: 6 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-001-white-1.jpg|/products/images/abaya-001-maroon-1.jpg|/products/images/abaya-001-mocha-1.jpg|/products/images/abaya-001-black-1.jpg|/products/images/abaya-001-aubergine-1.jpg|/products/images/abaya-001-plum-1.jpg',
        false,
        true,
        10,
        '',
      ],
      [
        2,
        'button-front-abaya-002',
        'Button-Front Abaya 002',
        'TT-ABY-002',
        'Office',
        'Button-front',
        '',
        'Sage,Peach,Plum,Aubergine,Powder Blue,Burgundy,Maroon',
        '#9db39a,#f0b595,#4b2546,#3d1f3a,#b9cfe3,#6c1527,#47121f',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Button-Front Abaya 002 from TipTop Abaya House, available in 7 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Button-front|Colours: 7 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-002-sage-1.jpg|/products/images/abaya-002-peach-1.jpg|/products/images/abaya-002-plum-1.jpg|/products/images/abaya-002-aubergine-1.jpg|/products/images/abaya-002-powder-blue-1.jpg|/products/images/abaya-002-burgundy-1.jpg|/products/images/abaya-002-maroon-1.jpg',
        false,
        true,
        20,
        '',
      ],
      [
        3,
        'floral-embroidered-abaya-003',
        'Floral Embroidered Abaya 003',
        'TT-ABY-003',
        'Occasion',
        'Embroidered',
        '',
        'Dusty Pink,Black,Plum,Olive,Burgundy,Chocolate,Mauve,Dusty Blue',
        '#c3949a,#1a1a1a,#4b2546,#6c6a30,#6c1527,#3d2a24,#94708d,#7a93b4',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Floral Embroidered Abaya 003 from TipTop Abaya House, available in 8 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Embroidered|Colours: 8 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-003-dusty-pink-1.jpg|/products/images/abaya-003-black-1.jpg|/products/images/abaya-003-plum-1.jpg|/products/images/abaya-003-olive-1.jpg|/products/images/abaya-003-burgundy-1.jpg|/products/images/abaya-003-chocolate-1.jpg|/products/images/abaya-003-mauve-1.jpg|/products/images/abaya-003-dusty-blue-1.jpg',
        false,
        true,
        30,
        '',
      ],
      [
        4,
        'open-front-abaya-004',
        'Open-Front Abaya 004',
        'TT-ABY-004',
        'Office',
        'Open-front',
        '',
        'Plum,Navy,Indigo,Brown,Charcoal,Sky Blue,Sage',
        '#4b2546,#1c2748,#3b3a8a,#6b4a3a,#3b3b40,#86b4e0,#9db39a',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Open-Front Abaya 004 from TipTop Abaya House, available in 7 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Open-front|Colours: 7 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-004-plum-1.jpg|/products/images/abaya-004-navy-1.jpg|/products/images/abaya-004-indigo-1.jpg|/products/images/abaya-004-brown-1.jpg|/products/images/abaya-004-charcoal-1.jpg|/products/images/abaya-004-sky-blue-1.jpg|/products/images/abaya-004-sage-1.jpg',
        false,
        true,
        40,
        '',
      ],
      [
        5,
        'textured-abaya-005',
        'Textured Abaya 005',
        'TT-ABY-005',
        'Everyday',
        'Textured',
        '',
        'Peach,Ivory,Blush,Black,Royal Blue,Mustard,Purple,Maroon,Sage,Mint',
        '#f0b595,#e8dfcd,#e6c3bf,#1a1a1a,#2a4db0,#c8962b,#6e3b8e,#47121f,#9db39a,#b8d8cb',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Textured Abaya 005 from TipTop Abaya House, available in 10 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Textured|Colours: 10 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-005-peach-1.jpg|/products/images/abaya-005-ivory-1.jpg|/products/images/abaya-005-blush-1.jpg|/products/images/abaya-005-black-1.jpg|/products/images/abaya-005-royal-blue-1.jpg|/products/images/abaya-005-mustard-1.jpg|/products/images/abaya-005-purple-1.jpg|/products/images/abaya-005-maroon-1.jpg|/products/images/abaya-005-sage-1.jpg|/products/images/abaya-005-mint-1.jpg',
        false,
        true,
        50,
        '',
      ],
      [
        6,
        'flared-abaya-006',
        'Flared Abaya 006',
        'TT-ABY-006',
        'Everyday',
        'Flared',
        '',
        'Rose,White,Royal Blue,Mocha,Rust,Lime,Salmon,Chocolate,Black,Mustard,Ivory,Teal',
        '#d98b9d,#f3f1ec,#2a4db0,#8a6a5a,#a14b2d,#9bc93a,#e8846f,#3d2a24,#1a1a1a,#c8962b,#e8dfcd,#1f7b80',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Flared Abaya 006 from TipTop Abaya House, available in 12 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Flared|Colours: 12 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-006-rose-1.jpg|/products/images/abaya-006-white-1.jpg|/products/images/abaya-006-royal-blue-1.jpg|/products/images/abaya-006-mocha-1.jpg|/products/images/abaya-006-royal-blue-2.jpg|/products/images/abaya-006-rust-1.jpg|/products/images/abaya-006-lime-1.jpg|/products/images/abaya-006-salmon-1.jpg|/products/images/abaya-006-chocolate-1.jpg|/products/images/abaya-006-black-1.jpg|/products/images/abaya-006-mustard-1.jpg|/products/images/abaya-006-ivory-1.jpg|/products/images/abaya-006-teal-1.jpg',
        false,
        true,
        60,
        '',
      ],
      [
        7,
        'beaded-sleeve-abaya-007',
        'Beaded Sleeve Abaya 007',
        'TT-ABY-007',
        'Occasion',
        'Embroidered',
        '',
        'Black,Mint,Camel,Maroon,White,Mauve,Plum,Powder Blue,Silver',
        '#1a1a1a,#b8d8cb,#a9784a,#47121f,#f3f1ec,#94708d,#4b2546,#b9cfe3,#b3b6bd',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Beaded Sleeve Abaya 007 from TipTop Abaya House, available in 9 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Embroidered|Colours: 9 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-007-black-1.jpg|/products/images/abaya-007-mint-1.jpg|/products/images/abaya-007-camel-1.jpg|/products/images/abaya-007-maroon-1.jpg|/products/images/abaya-007-white-1.jpg|/products/images/abaya-007-mauve-1.jpg|/products/images/abaya-007-plum-1.jpg|/products/images/abaya-007-powder-blue-1.jpg|/products/images/abaya-007-silver-1.jpg',
        false,
        true,
        70,
        '',
      ],
      [
        8,
        'embroidered-sleeve-abaya-008',
        'Embroidered Sleeve Abaya 008',
        'TT-ABY-008',
        'Occasion',
        'Embroidered',
        '',
        'Powder Blue,Maroon,Black,Mauve',
        '#b9cfe3,#47121f,#1a1a1a,#94708d',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Sleeve Abaya 008 from TipTop Abaya House, available in 4 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Embroidered|Colours: 4 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-008-powder-blue-1.jpg|/products/images/abaya-008-maroon-1.jpg|/products/images/abaya-008-black-1.jpg|/products/images/abaya-008-powder-blue-2.jpg|/products/images/abaya-008-mauve-1.jpg',
        false,
        true,
        80,
        '',
      ],
      [
        9,
        'relaxed-abaya-009',
        'Relaxed Abaya 009',
        'TT-ABY-009',
        'Everyday',
        'Classic',
        '',
        'Purple,Royal Blue,Dusty Pink,Caramel,Khaki,Olive,Sage,Teal,Chocolate,Moss,Dusty Blue',
        '#6e3b8e,#2a4db0,#c3949a,#b8732d,#a39463,#6c6a30,#9db39a,#1f7b80,#3d2a24,#55693a,#7a93b4',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Relaxed Abaya 009 from TipTop Abaya House, available in 11 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Classic|Colours: 11 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-009-purple-1.jpg|/products/images/abaya-009-royal-blue-1.jpg|/products/images/abaya-009-dusty-pink-1.jpg|/products/images/abaya-009-caramel-1.jpg|/products/images/abaya-009-khaki-1.jpg|/products/images/abaya-009-olive-1.jpg|/products/images/abaya-009-sage-1.jpg|/products/images/abaya-009-teal-1.jpg|/products/images/abaya-009-chocolate-1.jpg|/products/images/abaya-009-moss-1.jpg|/products/images/abaya-009-dusty-blue-1.jpg',
        false,
        true,
        90,
        '',
      ],
      [
        10,
        'piped-open-front-abaya-010',
        'Piped Open-Front Abaya 010',
        'TT-ABY-010',
        'Office',
        'Open-front',
        '',
        'Black',
        '#1a1a1a',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Piped Open-Front Abaya 010 from TipTop Abaya House, available in 1 colour. Choose your colour and length, and see the size guide for measurements.',
        'Style: Open-front|Colours: 1 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-010-black-1.jpg|/products/images/abaya-010-black-2.jpg|/products/images/abaya-010-black-3.jpg|/products/images/abaya-010-black-4.jpg|/products/images/abaya-010-black-5.jpg',
        false,
        true,
        100,
        '',
      ],
      [
        11,
        'soft-drape-abaya-011',
        'Soft Drape Abaya 011',
        'TT-ABY-011',
        'Everyday',
        'Classic',
        '',
        'Peach,Blush,Maroon,Rose',
        '#f0b595,#e6c3bf,#47121f,#d98b9d',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Soft Drape Abaya 011 from TipTop Abaya House, available in 4 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Classic|Colours: 4 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-011-peach-1.jpg|/products/images/abaya-011-blush-1.jpg|/products/images/abaya-011-maroon-1.jpg|/products/images/abaya-011-rose-1.jpg',
        false,
        true,
        110,
        '',
      ],
      [
        12,
        'zip-neck-abaya-012',
        'Zip-Neck Abaya 012',
        'TT-ABY-012',
        'Office',
        'Classic',
        '',
        'Black,Dusty Blue,Aubergine,Forest,Sage,Mocha',
        '#1a1a1a,#7a93b4,#3d1f3a,#233f30,#9db39a,#8a6a5a',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Zip-Neck Abaya 012 from TipTop Abaya House, available in 6 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Classic|Colours: 6 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-012-black-1.jpg|/products/images/abaya-012-dusty-blue-1.jpg|/products/images/abaya-012-aubergine-1.jpg|/products/images/abaya-012-forest-1.jpg|/products/images/abaya-012-sage-1.jpg|/products/images/abaya-012-mocha-1.jpg',
        false,
        true,
        120,
        '',
      ],
      [
        13,
        'butterfly-abaya-013',
        'Butterfly Abaya 013',
        'TT-ABY-013',
        'Everyday',
        'Butterfly',
        '',
        'Mocha,Black,Slate,Mauve,Maroon',
        '#8a6a5a,#1a1a1a,#5f6f8c,#94708d,#47121f',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Butterfly Abaya 013 from TipTop Abaya House, available in 5 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Butterfly|Colours: 5 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-013-mocha-1.jpg|/products/images/abaya-013-black-1.jpg|/products/images/abaya-013-slate-1.jpg|/products/images/abaya-013-slate-2.jpg|/products/images/abaya-013-mauve-1.jpg|/products/images/abaya-013-maroon-1.jpg',
        false,
        true,
        130,
        '',
      ],
      [
        14,
        'embroidered-cuff-abaya-014',
        'Embroidered Cuff Abaya 014',
        'TT-ABY-014',
        'Occasion',
        'Embroidered',
        '',
        'Black,Peach,Lime,Plum,Maroon,Dusty Blue,White,Rust,Mint,Dusty Pink',
        '#1a1a1a,#f0b595,#9bc93a,#4b2546,#47121f,#7a93b4,#f3f1ec,#a14b2d,#b8d8cb,#c3949a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 014 from TipTop Abaya House, available in 10 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Embroidered|Colours: 10 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-014-black-1.jpg|/products/images/abaya-014-peach-1.jpg|/products/images/abaya-014-lime-1.jpg|/products/images/abaya-014-plum-1.jpg|/products/images/abaya-014-maroon-1.jpg|/products/images/abaya-014-dusty-blue-1.jpg|/products/images/abaya-014-white-1.jpg|/products/images/abaya-014-white-2.jpg|/products/images/abaya-014-rust-1.jpg|/products/images/abaya-014-mint-1.jpg|/products/images/abaya-014-dusty-pink-1.jpg',
        false,
        true,
        140,
        '',
      ],
      [
        15,
        'embellished-butterfly-abaya-015',
        'Embellished Butterfly Abaya 015',
        'TT-ABY-015',
        'Occasion',
        'Butterfly',
        '',
        'Charcoal,Plum,Sand,Silver,Black,Chocolate,Emerald,Slate',
        '#3b3b40,#4b2546,#bfa07a,#b3b6bd,#1a1a1a,#3d2a24,#1d6a52,#5f6f8c',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embellished Butterfly Abaya 015 from TipTop Abaya House, available in 8 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Butterfly|Colours: 8 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-015-charcoal-1.jpg|/products/images/abaya-015-plum-1.jpg|/products/images/abaya-015-sand-1.jpg|/products/images/abaya-015-silver-1.jpg|/products/images/abaya-015-black-1.jpg|/products/images/abaya-015-silver-2.jpg|/products/images/abaya-015-chocolate-1.jpg|/products/images/abaya-015-black-2.jpg|/products/images/abaya-015-emerald-1.jpg|/products/images/abaya-015-slate-1.jpg',
        false,
        true,
        150,
        '',
      ],
      [
        16,
        'niqab-set-abaya-016',
        'Niqab Set Abaya 016',
        'TT-ABY-016',
        'Umrah & Prayer',
        'Niqab set',
        '',
        'Slate,Black,Camel,Blush,White,Dusty Pink,Aubergine',
        '#5f6f8c,#1a1a1a,#a9784a,#e6c3bf,#f3f1ec,#c3949a,#3d1f3a',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Set Abaya 016 from TipTop Abaya House, available in 7 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Niqab set|Colours: 7 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-016-slate-1.jpg|/products/images/abaya-016-black-1.jpg|/products/images/abaya-016-camel-1.jpg|/products/images/abaya-016-blush-1.jpg|/products/images/abaya-016-white-1.jpg|/products/images/abaya-016-black-2.jpg|/products/images/abaya-016-dusty-pink-1.jpg|/products/images/abaya-016-aubergine-1.jpg',
        false,
        true,
        160,
        '',
      ],
      [
        17,
        'everyday-abaya-017',
        'Everyday Abaya 017',
        'TT-ABY-017',
        'Everyday',
        'Classic',
        '',
        'Beige,Sage,Dusty Blue,Maroon,Mint,Moss',
        '#cdb99a,#9db39a,#7a93b4,#47121f,#b8d8cb,#55693a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Everyday Abaya 017 from TipTop Abaya House, available in 6 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Classic|Colours: 6 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-017-beige-1.jpg|/products/images/abaya-017-sage-1.jpg|/products/images/abaya-017-dusty-blue-1.jpg|/products/images/abaya-017-maroon-1.jpg|/products/images/abaya-017-mint-1.jpg|/products/images/abaya-017-moss-1.jpg',
        false,
        true,
        170,
        '',
      ],
      [
        18,
        'flared-cuff-abaya-018',
        'Flared Cuff Abaya 018',
        'TT-ABY-018',
        'Office',
        'Flared',
        '',
        'Black,Teal,Plum,Forest,Navy,Aubergine',
        '#1a1a1a,#1f7b80,#4b2546,#233f30,#1c2748,#3d1f3a',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Flared Cuff Abaya 018 from TipTop Abaya House, available in 6 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Flared|Colours: 6 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-018-black-1.jpg|/products/images/abaya-018-teal-1.jpg|/products/images/abaya-018-plum-1.jpg|/products/images/abaya-018-forest-1.jpg|/products/images/abaya-018-navy-1.jpg|/products/images/abaya-018-aubergine-1.jpg',
        false,
        true,
        180,
        '',
      ],
      [
        19,
        'floral-embroidered-abaya-019',
        'Floral Embroidered Abaya 019',
        'TT-ABY-019',
        'Occasion',
        'Embroidered',
        '',
        'Sage,Mint,Dusty Blue,Mauve,Plum,Maroon,Peach',
        '#9db39a,#b8d8cb,#7a93b4,#94708d,#4b2546,#47121f,#f0b595',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Floral Embroidered Abaya 019 from TipTop Abaya House, available in 7 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Embroidered|Colours: 7 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-019-sage-1.jpg|/products/images/abaya-019-mint-1.jpg|/products/images/abaya-019-dusty-blue-1.jpg|/products/images/abaya-019-mauve-1.jpg|/products/images/abaya-019-plum-1.jpg|/products/images/abaya-019-maroon-1.jpg|/products/images/abaya-019-peach-1.jpg',
        false,
        true,
        190,
        '',
      ],
      [
        20,
        'niqab-cape-abaya-020',
        'Niqab Cape Abaya 020',
        'TT-ABY-020',
        'Occasion',
        'Niqab set',
        '',
        'Maroon,Navy,Chocolate,Grey,Plum,Forest,Royal Blue,White,Sand,Emerald,Turquoise',
        '#47121f,#1c2748,#3d2a24,#808085,#4b2546,#233f30,#2a4db0,#f3f1ec,#bfa07a,#1d6a52,#33b1b6',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Cape Abaya 020 from TipTop Abaya House, available in 11 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Niqab set|Colours: 11 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-020-maroon-1.jpg|/products/images/abaya-020-navy-1.jpg|/products/images/abaya-020-chocolate-1.jpg|/products/images/abaya-020-grey-1.jpg|/products/images/abaya-020-plum-1.jpg|/products/images/abaya-020-forest-1.jpg|/products/images/abaya-020-grey-2.jpg|/products/images/abaya-020-royal-blue-1.jpg|/products/images/abaya-020-white-1.jpg|/products/images/abaya-020-sand-1.jpg|/products/images/abaya-020-emerald-1.jpg|/products/images/abaya-020-royal-blue-2.jpg|/products/images/abaya-020-turquoise-1.jpg|/products/images/abaya-020-maroon-2.jpg|/products/images/abaya-020-forest-2.jpg|/products/images/abaya-020-chocolate-2.jpg|/products/images/abaya-020-plum-2.jpg',
        false,
        true,
        200,
        '',
      ],
      [
        21,
        'hooded-abaya-021',
        'Hooded Abaya 021',
        'TT-ABY-021',
        'Everyday',
        'Classic',
        '',
        'Black,Sky Blue,Lilac,Dusty Pink,Burgundy,Navy,Mint,Aubergine',
        '#1a1a1a,#86b4e0,#a98fc2,#c3949a,#6c1527,#1c2748,#b8d8cb,#3d1f3a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Hooded Abaya 021 from TipTop Abaya House, available in 8 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Classic|Colours: 8 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-021-black-1.jpg|/products/images/abaya-021-sky-blue-1.jpg|/products/images/abaya-021-lilac-1.jpg|/products/images/abaya-021-dusty-pink-1.jpg|/products/images/abaya-021-burgundy-1.jpg|/products/images/abaya-021-navy-1.jpg|/products/images/abaya-021-mint-1.jpg|/products/images/abaya-021-aubergine-1.jpg',
        false,
        true,
        210,
        '',
      ],
      [
        22,
        'contrast-cuff-abaya-022',
        'Contrast Cuff Abaya 022',
        'TT-ABY-022',
        'Everyday',
        'Classic',
        '',
        'Rust,Camel,Emerald,Olive,Ivory,Burgundy,Moss,Black,Plum',
        '#a14b2d,#a9784a,#1d6a52,#6c6a30,#e8dfcd,#6c1527,#55693a,#1a1a1a,#4b2546',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Contrast Cuff Abaya 022 from TipTop Abaya House, available in 9 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Classic|Colours: 9 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-022-rust-1.jpg|/products/images/abaya-022-camel-1.jpg|/products/images/abaya-022-emerald-1.jpg|/products/images/abaya-022-olive-1.jpg|/products/images/abaya-022-ivory-1.jpg|/products/images/abaya-022-burgundy-1.jpg|/products/images/abaya-022-moss-1.jpg|/products/images/abaya-022-black-1.jpg|/products/images/abaya-022-plum-1.jpg',
        false,
        true,
        220,
        '',
      ],
      [
        23,
        'embroidered-cuff-abaya-023',
        'Embroidered Cuff Abaya 023',
        'TT-ABY-023',
        'Occasion',
        'Embroidered',
        '',
        'Plum,Blush,Powder Blue,Mauve,Rose,Dusty Blue,Aubergine,Sand,Maroon,Black',
        '#4b2546,#e6c3bf,#b9cfe3,#94708d,#d98b9d,#7a93b4,#3d1f3a,#bfa07a,#47121f,#1a1a1a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 023 from TipTop Abaya House, available in 10 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Embroidered|Colours: 10 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-023-plum-1.jpg|/products/images/abaya-023-blush-1.jpg|/products/images/abaya-023-powder-blue-1.jpg|/products/images/abaya-023-mauve-1.jpg|/products/images/abaya-023-rose-1.jpg|/products/images/abaya-023-dusty-blue-1.jpg|/products/images/abaya-023-aubergine-1.jpg|/products/images/abaya-023-sand-1.jpg|/products/images/abaya-023-maroon-1.jpg|/products/images/abaya-023-black-1.jpg',
        false,
        true,
        230,
        '',
      ],
      [
        24,
        'butterfly-abaya-024',
        'Butterfly Abaya 024',
        'TT-ABY-024',
        'Everyday',
        'Butterfly',
        '',
        'Slate,Black,Sand,Chocolate,Aubergine,Camel,Sage,Salmon,Maroon,White',
        '#5f6f8c,#1a1a1a,#bfa07a,#3d2a24,#3d1f3a,#a9784a,#9db39a,#e8846f,#47121f,#f3f1ec',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Butterfly Abaya 024 from TipTop Abaya House, available in 10 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Butterfly|Colours: 10 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-024-slate-1.jpg|/products/images/abaya-024-black-1.jpg|/products/images/abaya-024-sand-1.jpg|/products/images/abaya-024-chocolate-1.jpg|/products/images/abaya-024-aubergine-1.jpg|/products/images/abaya-024-camel-1.jpg|/products/images/abaya-024-sage-1.jpg|/products/images/abaya-024-salmon-1.jpg|/products/images/abaya-024-maroon-1.jpg|/products/images/abaya-024-white-1.jpg',
        false,
        true,
        240,
        '',
      ],
      [
        25,
        'embroidered-front-abaya-025',
        'Embroidered Front Abaya 025',
        'TT-ABY-025',
        'Occasion',
        'Embroidered',
        '',
        'Magenta,Sand,Sage,Indigo,Peach,White,Grey,Emerald,Beige,Mint,Powder Blue,Maroon',
        '#a3226f,#bfa07a,#9db39a,#3b3a8a,#f0b595,#f3f1ec,#808085,#1d6a52,#cdb99a,#b8d8cb,#b9cfe3,#47121f',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Front Abaya 025 from TipTop Abaya House, available in 12 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Embroidered|Colours: 12 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-025-magenta-1.jpg|/products/images/abaya-025-sand-1.jpg|/products/images/abaya-025-sage-1.jpg|/products/images/abaya-025-indigo-1.jpg|/products/images/abaya-025-peach-1.jpg|/products/images/abaya-025-white-1.jpg|/products/images/abaya-025-grey-1.jpg|/products/images/abaya-025-emerald-1.jpg|/products/images/abaya-025-beige-1.jpg|/products/images/abaya-025-mint-1.jpg|/products/images/abaya-025-powder-blue-1.jpg|/products/images/abaya-025-mint-2.jpg|/products/images/abaya-025-maroon-1.jpg|/products/images/abaya-025-sage-2.jpg',
        false,
        true,
        250,
        '',
      ],
      [
        26,
        'contrast-cuff-abaya-026',
        'Contrast Cuff Abaya 026',
        'TT-ABY-026',
        'Office',
        'Classic',
        '',
        'Dusty Pink,Mauve,Dusty Blue,Maroon,Navy,Beige,Forest,Lilac',
        '#c3949a,#94708d,#7a93b4,#47121f,#1c2748,#cdb99a,#233f30,#a98fc2',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Contrast Cuff Abaya 026 from TipTop Abaya House, available in 8 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Classic|Colours: 8 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-026-dusty-pink-1.jpg|/products/images/abaya-026-mauve-1.jpg|/products/images/abaya-026-dusty-blue-1.jpg|/products/images/abaya-026-maroon-1.jpg|/products/images/abaya-026-navy-1.jpg|/products/images/abaya-026-beige-1.jpg|/products/images/abaya-026-forest-1.jpg|/products/images/abaya-026-lilac-1.jpg',
        false,
        true,
        260,
        '',
      ],
      [
        27,
        'embroidered-cuff-abaya-027',
        'Embroidered Cuff Abaya 027',
        'TT-ABY-027',
        'Everyday',
        'Embroidered',
        '',
        'Mauve,Blush,Indigo,Forest,Pistachio',
        '#94708d,#e6c3bf,#3b3a8a,#233f30,#a8c98a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 027 from TipTop Abaya House, available in 5 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Embroidered|Colours: 5 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-027-mauve-1.jpg|/products/images/abaya-027-blush-1.jpg|/products/images/abaya-027-indigo-1.jpg|/products/images/abaya-027-forest-1.jpg|/products/images/abaya-027-pistachio-1.jpg',
        false,
        true,
        270,
        '',
      ],
      [
        28,
        'embroidered-cuff-abaya-028',
        'Embroidered Cuff Abaya 028',
        'TT-ABY-028',
        'Everyday',
        'Embroidered',
        '',
        'Mauve,Sky Blue,Sage,Black,Red,Magenta,Beige,Plum',
        '#94708d,#86b4e0,#9db39a,#1a1a1a,#b4222e,#a3226f,#cdb99a,#4b2546',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 028 from TipTop Abaya House, available in 8 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Embroidered|Colours: 8 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-028-mauve-1.jpg|/products/images/abaya-028-sky-blue-1.jpg|/products/images/abaya-028-sage-1.jpg|/products/images/abaya-028-black-1.jpg|/products/images/abaya-028-red-1.jpg|/products/images/abaya-028-magenta-1.jpg|/products/images/abaya-028-beige-1.jpg|/products/images/abaya-028-plum-1.jpg',
        false,
        true,
        280,
        '',
      ],
      [
        29,
        'prayer-set-abaya-029',
        'Prayer Set Abaya 029',
        'TT-ABY-029',
        'Umrah & Prayer',
        'Prayer set',
        '',
        'Black,Brown,Emerald,Burgundy,Navy,Teal',
        '#1a1a1a,#6b4a3a,#1d6a52,#6c1527,#1c2748,#1f7b80',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Prayer Set Abaya 029 from TipTop Abaya House, available in 6 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Prayer set|Colours: 6 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-029-black-1.jpg|/products/images/abaya-029-brown-1.jpg|/products/images/abaya-029-emerald-1.jpg|/products/images/abaya-029-burgundy-1.jpg|/products/images/abaya-029-navy-1.jpg|/products/images/abaya-029-teal-1.jpg',
        false,
        true,
        290,
        '',
      ],
      [
        30,
        'button-front-abaya-030',
        'Button-Front Abaya 030',
        'TT-ABY-030',
        'Office',
        'Button-front',
        '',
        'Beige,Dusty Pink,Mauve,Maroon,Plum,Dusty Blue,Royal Blue,Black',
        '#cdb99a,#c3949a,#94708d,#47121f,#4b2546,#7a93b4,#2a4db0,#1a1a1a',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Button-Front Abaya 030 from TipTop Abaya House, available in 8 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Button-front|Colours: 8 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-030-beige-1.jpg|/products/images/abaya-030-dusty-pink-1.jpg|/products/images/abaya-030-mauve-1.jpg|/products/images/abaya-030-maroon-1.jpg|/products/images/abaya-030-plum-1.jpg|/products/images/abaya-030-dusty-blue-1.jpg|/products/images/abaya-030-royal-blue-1.jpg|/products/images/abaya-030-black-1.jpg',
        false,
        true,
        300,
        '',
      ],
      [
        31,
        'scarf-abaya-031',
        'Scarf Abaya 031',
        'TT-ABY-031',
        'Everyday',
        'Classic',
        '',
        'Olive,Purple,Mustard,Caramel,Teal,Khaki,Mauve',
        '#6c6a30,#6e3b8e,#c8962b,#b8732d,#1f7b80,#a39463,#94708d',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Scarf Abaya 031 from TipTop Abaya House, available in 7 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Classic|Colours: 7 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-031-olive-1.jpg|/products/images/abaya-031-purple-1.jpg|/products/images/abaya-031-mustard-1.jpg|/products/images/abaya-031-caramel-1.jpg|/products/images/abaya-031-teal-1.jpg|/products/images/abaya-031-khaki-1.jpg|/products/images/abaya-031-mauve-1.jpg',
        false,
        true,
        310,
        '',
      ],
      [
        32,
        'embroidered-abaya-032',
        'Embroidered Abaya 032',
        'TT-ABY-032',
        'Occasion',
        'Embroidered',
        '',
        'Mauve,Aubergine,Peach,Blush,Magenta,Mint,Black',
        '#94708d,#3d1f3a,#f0b595,#e6c3bf,#a3226f,#b8d8cb,#1a1a1a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Abaya 032 from TipTop Abaya House, available in 7 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Embroidered|Colours: 7 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-032-mauve-1.jpg|/products/images/abaya-032-aubergine-1.jpg|/products/images/abaya-032-peach-1.jpg|/products/images/abaya-032-blush-1.jpg|/products/images/abaya-032-magenta-1.jpg|/products/images/abaya-032-mint-1.jpg|/products/images/abaya-032-black-1.jpg',
        false,
        true,
        320,
        '',
      ],
      [
        33,
        'ombre-abaya-033',
        'Ombre Abaya 033',
        'TT-ABY-033',
        'Occasion',
        'Ombré',
        '',
        'Gold,Slate,Powder Blue,Dusty Blue,Sage,Black,Copper,Sand,Mauve,Burgundy,Rose,Mint,Blush,Taupe,Emerald,Forest,Dusty Pink,Coral,Olive,Beige,Magenta,Lilac,Moss,Red',
        '#c9a54a,#5f6f8c,#b9cfe3,#7a93b4,#9db39a,#1a1a1a,#b87a5a,#bfa07a,#94708d,#6c1527,#d98b9d,#b8d8cb,#e6c3bf,#9a8478,#1d6a52,#233f30,#c3949a,#e0705f,#6c6a30,#cdb99a,#a3226f,#a98fc2,#55693a,#b4222e',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 033 from TipTop Abaya House, available in 24 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Ombré|Colours: 24 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-033-gold-1.jpg|/products/images/abaya-033-slate-1.jpg|/products/images/abaya-033-powder-blue-1.jpg|/products/images/abaya-033-dusty-blue-1.jpg|/products/images/abaya-033-sage-1.jpg|/products/images/abaya-033-black-1.jpg|/products/images/abaya-033-copper-1.jpg|/products/images/abaya-033-sand-1.jpg|/products/images/abaya-033-mauve-1.jpg|/products/images/abaya-033-burgundy-1.jpg|/products/images/abaya-033-rose-1.jpg|/products/images/abaya-033-mint-1.jpg|/products/images/abaya-033-blush-1.jpg|/products/images/abaya-033-taupe-1.jpg|/products/images/abaya-033-emerald-1.jpg|/products/images/abaya-033-forest-1.jpg|/products/images/abaya-033-dusty-pink-1.jpg|/products/images/abaya-033-coral-1.jpg|/products/images/abaya-033-olive-1.jpg|/products/images/abaya-033-beige-1.jpg|/products/images/abaya-033-magenta-1.jpg|/products/images/abaya-033-lilac-1.jpg|/products/images/abaya-033-moss-1.jpg|/products/images/abaya-033-red-1.jpg',
        true,
        true,
        330,
        '',
      ],
      [
        34,
        'ombre-abaya-034',
        'Ombre Abaya 034',
        'TT-ABY-034',
        'Occasion',
        'Ombré',
        '',
        'Coral,Red,Royal Blue,Lilac,Lavender,Blush,Sky Blue',
        '#e0705f,#b4222e,#2a4db0,#a98fc2,#b8a7d6,#e6c3bf,#86b4e0',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 034 from TipTop Abaya House, available in 7 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Ombré|Colours: 7 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-034-coral-1.jpg|/products/images/abaya-034-red-1.jpg|/products/images/abaya-034-royal-blue-1.jpg|/products/images/abaya-034-lilac-1.jpg|/products/images/abaya-034-lavender-1.jpg|/products/images/abaya-034-blush-1.jpg|/products/images/abaya-034-lilac-2.jpg|/products/images/abaya-034-lavender-2.jpg|/products/images/abaya-034-sky-blue-1.jpg',
        true,
        true,
        340,
        '',
      ],
      [
        35,
        'niqab-set-abaya-035',
        'Niqab Set Abaya 035',
        'TT-ABY-035',
        'Umrah & Prayer',
        'Niqab set',
        '',
        'Navy,Magenta,Mauve,Black,Slate,Sage,Sand,Peach,Chocolate',
        '#1c2748,#a3226f,#94708d,#1a1a1a,#5f6f8c,#9db39a,#bfa07a,#f0b595,#3d2a24',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Niqab Set Abaya 035 from TipTop Abaya House, available in 9 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Niqab set|Colours: 9 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-035-navy-1.jpg|/products/images/abaya-035-magenta-1.jpg|/products/images/abaya-035-mauve-1.jpg|/products/images/abaya-035-black-1.jpg|/products/images/abaya-035-slate-1.jpg|/products/images/abaya-035-sage-1.jpg|/products/images/abaya-035-sand-1.jpg|/products/images/abaya-035-peach-1.jpg|/products/images/abaya-035-chocolate-1.jpg',
        true,
        true,
        350,
        '',
      ],
      [
        36,
        'embroidered-abaya-036',
        'Embroidered Abaya 036',
        'TT-ABY-036',
        'Occasion',
        'Embroidered',
        '',
        'Black,Chocolate,Dusty Blue,Magenta,Camel,Plum',
        '#1a1a1a,#3d2a24,#7a93b4,#a3226f,#a9784a,#4b2546',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Embroidered Abaya 036 from TipTop Abaya House, available in 6 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Embroidered|Colours: 6 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-036-black-1.jpg|/products/images/abaya-036-chocolate-1.jpg|/products/images/abaya-036-dusty-blue-1.jpg|/products/images/abaya-036-magenta-1.jpg|/products/images/abaya-036-camel-1.jpg|/products/images/abaya-036-plum-1.jpg',
        true,
        true,
        360,
        '',
      ],
      [
        37,
        'double-button-abaya-037',
        'Double-Button Abaya 037',
        'TT-ABY-037',
        'Office',
        'Button-front',
        '',
        'White,Purple,Taupe,Periwinkle,Maroon,Mint,Black',
        '#f3f1ec,#6e3b8e,#9a8478,#7b88d0,#47121f,#b8d8cb,#1a1a1a',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Double-Button Abaya 037 from TipTop Abaya House, available in 7 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Button-front|Colours: 7 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-037-white-1.jpg|/products/images/abaya-037-purple-1.jpg|/products/images/abaya-037-taupe-1.jpg|/products/images/abaya-037-periwinkle-1.jpg|/products/images/abaya-037-maroon-1.jpg|/products/images/abaya-037-mint-1.jpg|/products/images/abaya-037-black-1.jpg',
        true,
        true,
        370,
        '',
      ],
      [
        38,
        'embellished-black-abaya-038',
        'Embellished Black Abaya 038',
        'TT-ABY-038',
        'Occasion',
        'Embroidered',
        '',
        'Black',
        '#1a1a1a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Embellished Black Abaya 038 from TipTop Abaya House, available in 1 colour. Choose your colour and length, and see the size guide for measurements.',
        'Style: Embroidered|Colours: 1 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-038-black-1.jpg|/products/images/abaya-038-black-2.jpg|/products/images/abaya-038-black-3.jpg|/products/images/abaya-038-black-4.jpg',
        true,
        true,
        380,
        '',
      ],
      [
        39,
        'black-abaya-039',
        'Black Abaya 039',
        'TT-ABY-039',
        'Everyday',
        'Classic',
        '',
        'Black',
        '#1a1a1a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Black Abaya 039 from TipTop Abaya House, available in 1 colour. Choose your colour and length, and see the size guide for measurements.',
        'Style: Classic|Colours: 1 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-039-black-1.jpg|/products/images/abaya-039-black-2.jpg|/products/images/abaya-039-black-3.jpg|/products/images/abaya-039-black-4.jpg|/products/images/abaya-039-black-5.jpg',
        true,
        true,
        390,
        '',
      ],
      [
        40,
        'textured-v-neck-abaya-040',
        'Textured V-Neck Abaya 040',
        'TT-ABY-040',
        'Office',
        'Textured',
        '',
        'Grey,Teal,Mocha,Sand,Mauve',
        '#808085,#1f7b80,#8a6a5a,#bfa07a,#94708d',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Textured V-Neck Abaya 040 from TipTop Abaya House, available in 5 colours. Choose your colour and length, and see the size guide for measurements.',
        'Style: Textured|Colours: 5 available|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-040-grey-1.jpg|/products/images/abaya-040-teal-1.jpg|/products/images/abaya-040-mocha-1.jpg|/products/images/abaya-040-grey-2.jpg|/products/images/abaya-040-sand-1.jpg|/products/images/abaya-040-mauve-1.jpg',
        true,
        true,
        400,
        '',
      ],
    ],
  },
  Inventory: { headers: ['variant_sku', 'handle', 'color', 'size', 'stock', 'allow_backorder'], rows: [] },
  Collections: {
    headers: [
      'handle',
      'title',
      'description',
      'filter_field',
      'filter_value',
      'tile_image',
      'show_on_home',
      'sort_order',
    ],
    rows: [
      ['new-in', 'New In', 'The latest arrivals from TipTop Abaya House.', 'badge', 'New', '', false, 10],
      [
        'everyday-office',
        'Everyday & Office',
        'Comfortable, polished abayas that move from the morning commute to the evening out.',
        'category',
        'Everyday,Office',
        '/banners/categories/everyday-office-800x1066.jpg',
        true,
        20,
      ],
      [
        'everyday',
        'Everyday Abayas',
        'Easy abayas for university, errands and family visits.',
        'category',
        'Everyday',
        '',
        false,
        30,
      ],
      [
        'office',
        'Office Abayas',
        'Polished, structured abayas for the working day.',
        'category',
        'Office',
        '',
        false,
        40,
      ],
      [
        'occasion',
        'Occasion Wear',
        'Embroidered and statement abayas for weddings, Eid and special evenings.',
        'category',
        'Occasion',
        '/banners/categories/occasion-800x1066.jpg',
        true,
        50,
      ],
      [
        'umrah-prayer',
        'Umrah & Prayer',
        'Easy abayas and prayer sets made for Umrah, Hajj and daily prayer.',
        'category',
        'Umrah & Prayer',
        '/banners/categories/umrah-prayer-800x1066.jpg',
        true,
        60,
      ],
    ],
  },
  Banners: {
    headers: [
      'id',
      'placement',
      'desktop_image',
      'mobile_image',
      'eyebrow',
      'heading',
      'subheading',
      'button_text',
      'button_link',
      'active',
      'sort_order',
      'overlay',
    ],
    rows: [
      [
        'hero-1',
        'hero',
        '/banners/desktop/hero-1-1600x800.jpg',
        '/banners/mobile/hero-1-720x900.jpg',
        'New collection',
        'The new collection',
        'Premium abayas from TipTop Abaya House.',
        'Shop new in',
        '/collections/new-in',
        true,
        10,
        false,
      ],
      [
        'hero-2',
        'hero',
        '/banners/desktop/hero-2-1600x800.jpg',
        '/banners/mobile/hero-2-720x900.jpg',
        'Occasion wear',
        'Dressed for the occasion',
        'Embroidered abayas for weddings and Eid.',
        'Shop occasion wear',
        '/collections/occasion',
        true,
        20,
        false,
      ],
      [
        'hero-3',
        'hero',
        '/banners/desktop/hero-3-1600x800.jpg',
        '/banners/mobile/hero-3-720x900.jpg',
        'Everyday & office',
        'Made for every day',
        'Easy, polished abayas for the daily routine.',
        'Shop everyday & office',
        '/collections/everyday-office',
        true,
        30,
        false,
      ],
      [
        'promo-1',
        'promo',
        '',
        '',
        'Free delivery',
        'Free delivery on orders over Rs 5,000',
        'Cash on Delivery available anywhere in Pakistan.',
        'Shop all abayas',
        '/collections/all',
        true,
        10,
        false,
      ],
    ],
  },
  Settings: {
    headers: ['key', 'value', 'note'],
    rows: [
      ['store_name', 'TipTop Abaya House', 'Shown in the header and in emails.'],
      ['store_tagline', 'Premium Quality', ''],
      ['store_email', '', 'Public contact e-mail shown in the footer (optional).'],
      [
        'order_notify_email',
        '',
        'New-order e-mails go here. Leave empty to use the Google account that owns the script.',
      ],
      [
        'whatsapp_number',
        920000000000,
        'Optional. Your own number, only used by the TipTop menu "Open WhatsApp chat with customer" (digits, e.g. 923001234567).',
      ],
      ['phone_display', '', 'Phone number shown in the footer, e.g. 0300 1234567 (optional).'],
      ['business_hours', 'Mon–Sat, 11am – 8pm', 'Shown in the footer.'],
      ['delivery_fee', 200, 'Delivery charge per order in PKR.'],
      [
        'free_delivery_threshold',
        5000,
        'Orders at or above this subtotal (PKR) ship free. Use 0 to disable free delivery.',
      ],
      ['cod_fee', 0, 'Extra charge for Cash on Delivery in PKR (0 = none).'],
      ['hijab_addon_price', 1200, 'Price of the optional matching hijab, per abaya, in PKR.'],
      [
        'announcement_1',
        'Free delivery on orders over Rs 5,000',
        'Announcement bar rotates through announcement_1 to 3. Leave blank to skip one.',
      ],
      ['announcement_2', 'Cash on Delivery available nationwide', ''],
      ['announcement_3', '7-day exchange on every order', ''],
      [
        'store_address',
        'House # 1001, Block-8, Azizabad, F.B Area Near Moor Park, Karachi',
        'Shop address shown in the footer and in the search-engine data (optional).',
      ],
      [
        'instagram_url',
        'https://www.instagram.com/tiptopabayahouse.pk',
        'Your Instagram profile link. The Instagram section on the home page shows only when this is filled in.',
      ],
      [
        'facebook_url',
        'https://www.facebook.com/tiptopabaya',
        'Optional. Icon shows in the footer when filled in.',
      ],
      [
        'tiktok_url',
        'https://www.tiktok.com/search?q=Tiptop%20abaya%20house',
        'Optional. Icon shows in the footer when filled in. Replace with your profile link (https://www.tiktok.com/@yourname).',
      ],
      [
        'youtube_url',
        'https://www.youtube.com/@tiptopabayahouse',
        'Optional. Icon shows in the footer when filled in.',
      ],
      [
        'instagram_1_image',
        '/products/images/abaya-006-royal-blue-1.jpg',
        'Home-page Instagram grid. Replace with your own photo links (Cloudinary / ImgBB) or /products/images/... paths.',
      ],
      ['instagram_2_image', '/products/images/abaya-007-maroon-1.jpg', ''],
      ['instagram_3_image', '/products/images/abaya-033-gold-1.jpg', ''],
      ['instagram_4_image', '/products/images/abaya-029-emerald-1.jpg', ''],
      ['instagram_5_image', '/products/images/abaya-021-lilac-1.jpg', ''],
      ['instagram_6_image', '/products/images/abaya-015-emerald-1.jpg', ''],
      [
        'instagram_1_link',
        '',
        'Link opened when the photo is tapped (a specific post). Falls back to instagram_url.',
      ],
      ['instagram_2_link', '', ''],
      ['instagram_3_link', '', ''],
      ['instagram_4_link', '', ''],
      ['instagram_5_link', '', ''],
      ['instagram_6_link', '', ''],
      [
        'bank_name',
        '',
        'Bank transfer details. Leave all four blank to hide the Bank transfer option at checkout.',
      ],
      ['bank_account_title', '', ''],
      ['bank_account_number', '', ''],
      ['bank_iban', '', ''],
      ['jazzcash_number', '', 'Leave blank to hide the JazzCash option at checkout.'],
      ['jazzcash_title', '', 'Account holder name.'],
      ['easypaisa_number', '', 'Leave blank to hide the Easypaisa option at checkout.'],
      ['easypaisa_title', '', 'Account holder name.'],
      ['courier_name', '', 'Courier used (shown on the Track page).'],
      [
        'courier_tracking_url',
        '',
        'Tracking link. Use {tracking} where the tracking number goes, e.g. https://courier.example/track?cn={tracking}',
      ],
      [
        'default_delivery_days',
        '4–6',
        'Delivery estimate (working days) for cities that are not in the Cities tab.',
      ],
      [
        'dispatch_days',
        '2–3',
        'Working days to dispatch a ready-to-ship order. Added to the city delivery time for the estimate.',
      ],
      ['made_to_order_days', '10–12', 'Working days (including delivery) for made-to-order items.'],
      ['allow_other_cities', true, 'TRUE = customers can order from a city not in the Cities tab ("Other").'],
      [
        'home_seo_text',
        'TipTop Abaya House is a Pakistani abaya brand offering premium everyday, office, occasion and Umrah abayas. Order online with Cash on Delivery anywhere in Pakistan, enjoy easy 7-day exchanges, and get help from our chat before and after you order.',
        'Collapsible text at the bottom of the home page (good for search engines).',
      ],
    ],
  },
  Orders: {
    headers: [
      'order_id',
      'created_at',
      'status',
      'customer_name',
      'phone',
      'email',
      'city',
      'address',
      'notes',
      'items_json',
      'subtotal',
      'delivery_fee',
      'cod_fee',
      'discount',
      'total',
      'payment_method',
      'payment_ref',
      'source',
      'tracking_number',
      'admin_notes',
      'user_id',
    ],
    rows: [],
  },
  Reviews: {
    headers: [
      'id',
      'product_handle',
      'name',
      'city',
      'rating',
      'text',
      'photo_url',
      'verified',
      'approved',
      'created_at',
    ],
    rows: [],
  },
  Newsletter: { headers: ['email', 'created_at', 'source'], rows: [] },
  Cities: {
    headers: ['city', 'province', 'delivery_days', 'cod_available'],
    rows: [
      ['Karachi', 'Sindh', '2–3', true],
      ['Hyderabad', 'Sindh', '3–4', true],
      ['Sukkur', 'Sindh', '3–5', true],
      ['Larkana', 'Sindh', '4–5', true],
      ['Nawabshah', 'Sindh', '4–5', true],
      ['Mirpur Khas', 'Sindh', '4–5', true],
      ['Lahore', 'Punjab', '2–3', true],
      ['Faisalabad', 'Punjab', '2–4', true],
      ['Rawalpindi', 'Punjab', '2–3', true],
      ['Multan', 'Punjab', '3–4', true],
      ['Gujranwala', 'Punjab', '2–4', true],
      ['Sialkot', 'Punjab', '2–4', true],
      ['Sargodha', 'Punjab', '3–4', true],
      ['Bahawalpur', 'Punjab', '3–5', true],
      ['Sheikhupura', 'Punjab', '2–4', true],
      ['Gujrat', 'Punjab', '2–4', true],
      ['Jhelum', 'Punjab', '3–4', true],
      ['Sahiwal', 'Punjab', '3–4', true],
      ['Rahim Yar Khan', 'Punjab', '3–5', true],
      ['Okara', 'Punjab', '3–4', true],
      ['Kasur', 'Punjab', '2–4', true],
      ['Mandi Bahauddin', 'Punjab', '3–4', true],
      ['Dera Ghazi Khan', 'Punjab', '4–5', true],
      ['Wah Cantt', 'Punjab', '3–4', true],
      ['Islamabad', 'Islamabad Capital Territory', '2–3', true],
      ['Peshawar', 'Khyber Pakhtunkhwa', '3–4', true],
      ['Mardan', 'Khyber Pakhtunkhwa', '3–5', true],
      ['Abbottabad', 'Khyber Pakhtunkhwa', '3–5', true],
      ['Mingora (Swat)', 'Khyber Pakhtunkhwa', '4–6', true],
      ['Kohat', 'Khyber Pakhtunkhwa', '4–5', true],
      ['Bannu', 'Khyber Pakhtunkhwa', '4–6', true],
      ['Dera Ismail Khan', 'Khyber Pakhtunkhwa', '4–6', true],
      ['Mansehra', 'Khyber Pakhtunkhwa', '4–5', true],
      ['Charsadda', 'Khyber Pakhtunkhwa', '3–5', true],
      ['Nowshera', 'Khyber Pakhtunkhwa', '3–5', true],
      ['Quetta', 'Balochistan', '4–6', true],
      ['Gwadar', 'Balochistan', '6–8', true],
      ['Turbat', 'Balochistan', '6–8', true],
      ['Khuzdar', 'Balochistan', '5–7', true],
      ['Chaman', 'Balochistan', '5–7', true],
      ['Muzaffarabad', 'Azad Kashmir', '4–6', true],
      ['Mirpur', 'Azad Kashmir', '3–5', true],
      ['Kotli', 'Azad Kashmir', '4–6', true],
      ['Rawalakot', 'Azad Kashmir', '5–7', true],
      ['Gilgit', 'Gilgit-Baltistan', '5–7', true],
      ['Skardu', 'Gilgit-Baltistan', '6–8', true],
      ['Hunza', 'Gilgit-Baltistan', '6–8', true],
    ],
  },
  Users: {
    headers: [
      'user_id',
      'email',
      'name',
      'phone',
      'password_hash',
      'salt',
      'city',
      'address',
      'created_at',
      'last_login',
      'status',
    ],
    rows: [],
  },
  Chats: {
    headers: ['msg_id', 'user_id', 'name', 'email', 'sender', 'message', 'created_at', 'read'],
    rows: [],
  },
}
// <<SEED-END>>
