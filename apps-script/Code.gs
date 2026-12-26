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

// Orders outside Karachi need this advance (PKR). Karachi: free delivery and no advance. Keep in step with src/lib/advance.ts.
var ADVANCE_AMOUNT = 500
var ADVANCE_METHOD = 'EasyPaisa'
var PAYMENT_STATUS = {
  NONE: 'No Advance Required',
  PENDING: 'Advance Payment Pending Verification',
  VERIFIED: 'Advance Payment Verified',
  REJECTED: 'Advance Payment Not Received',
}
// Columns that older Orders tabs do not have yet; they are added at the right end automatically.
var ORDER_EXTRA_COLUMNS = [
  'user_id',
  'advance_amount',
  'advance_method',
  'balance_due',
  'payment_status',
  'payment_screenshot',
]
var SCREENSHOT_FOLDER_NAME = 'TipTop Payment Screenshots'

var LIMITS = {
  MAX_BODY_CHARS: 20000, // reject bigger POST bodies (the payment screenshot is counted separately)
  MAX_SCREENSHOT_CHARS: 2000000, // base64, about 1.5 MB
  ORDER_REPLAY_SEC: 21600, // a repeated submit of the same checkout returns the same order for 6 hours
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
    var maxChars =
      LIMITS.MAX_BODY_CHARS + (raw.indexOf('"advance_screenshot"') === -1 ? 0 : LIMITS.MAX_SCREENSHOT_CHARS)
    if (raw.length > maxChars) return jsonOut_(fail_('Request too large.', 'too_large'))
    var body
    try {
      body = JSON.parse(raw)
    } catch (parseError) {
      return jsonOut_(fail_('Invalid request.', 'bad_request'))
    }
    if (!body || typeof body !== 'object') return jsonOut_(fail_('Invalid request.', 'bad_request'))

    var action = toStr_(body.action).toLowerCase()
    var shot = action === 'order' && body.advance_screenshot ? body.advance_screenshot.data : ''
    var shotChars = typeof shot === 'string' ? shot.length : 0
    if (raw.length - shotChars > LIMITS.MAX_BODY_CHARS)
      return jsonOut_(fail_('Request too large.', 'too_large'))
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

  // the same checkout sent twice (slow connection, double tap) must not create a second order or a second advance
  var replay = replayedOrder_(input.requestId)
  if (replay) return replay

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
    replay = replayedOrder_(input.requestId)
    if (replay) return replay
    placed = placeOrderLocked_(input)
    if (placed.ok) rememberOrder_(input.requestId, placed.response)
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

function replayedOrder_(requestId) {
  if (!requestId) return null
  var saved = CacheService.getScriptCache().get('order_req_' + requestId)
  return saved ? JSON.parse(saved) : null
}

function rememberOrder_(requestId, response) {
  if (!requestId) return
  try {
    CacheService.getScriptCache().put(
      'order_req_' + requestId,
      JSON.stringify(response),
      LIMITS.ORDER_REPLAY_SEC,
    )
  } catch (err) {
    logError_(err) // the order is already saved
  }
}

/** "Karachi", " karachi ", "Karachi, Sindh" → true. Every other city needs the advance. */
function isKarachi_(city) {
  return /^karachi(city|sindh|pakistan)*$/.test(
    toStr_(city)
      .toLowerCase()
      .replace(/[^a-z]/g, ''),
  )
}

/** A real JPG or PNG (checked by its first bytes, not by what the browser says), or null. */
function parseScreenshot_(shot) {
  var data = shot && typeof shot.data === 'string' ? shot.data : ''
  if (data.length < 40 || data.length > LIMITS.MAX_SCREENSHOT_CHARS) return null
  var mime = data.indexOf('/9j/') === 0 ? 'image/jpeg' : data.indexOf('iVBORw0KGgo') === 0 ? 'image/png' : ''
  if (!mime || data.length % 4 !== 0 || !/^[A-Za-z0-9+\/]+={0,2}$/.test(data)) return null
  return { data: data, mime: mime }
}

/** The private Drive folder for payment screenshots (created the first time it is needed). */
function screenshotFolder_() {
  var props = PropertiesService.getScriptProperties()
  var id = props.getProperty('SCREENSHOT_FOLDER_ID')
  if (id) {
    try {
      var folder = DriveApp.getFolderById(id)
      if (!folder.isTrashed()) return folder
    } catch (err) {
      logError_(err) // deleted: make a new one
    }
  }
  var created = DriveApp.createFolder(SCREENSHOT_FOLDER_NAME)
  props.setProperty('SCREENSHOT_FOLDER_ID', created.getId())
  return created
}

/** Run once from the script editor after an update, so Google asks for the Drive permission. */
function authorizeDrive() {
  console.log('Screenshots are saved in: ' + screenshotFolder_().getUrl())
}

/** Saves the screenshot as "<order id>.jpg" and returns its link. The file stays private to the store's Google account. */
function saveScreenshot_(orderId, shot) {
  var name = orderId + (shot.mime === 'image/png' ? '.png' : '.jpg')
  var blob = Utilities.newBlob(Utilities.base64Decode(shot.data), shot.mime, name)
  return screenshotFolder_().createFile(blob).getUrl()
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

  // outside Karachi: no order without the advance payment screenshot
  var screenshot = null
  if (!isKarachi_(city)) {
    screenshot = parseScreenshot_(body.advance_screenshot)
    if (!screenshot)
      return fail_(
        'Orders outside Karachi need a Rs ' +
          ADVANCE_AMOUNT +
          ' advance payment. Please upload your payment screenshot (JPG or PNG).',
        'advance_required',
        { field: 'advance_screenshot' },
      )
    if (body.advance_confirmed !== true)
      return fail_(
        'Please confirm that you have transferred the Rs ' + ADVANCE_AMOUNT + ' advance.',
        'advance_required',
        { field: 'advance_confirmed' },
      )
  }
  var requestId = toStr_(body.request_id)
  if (!/^[A-Za-z0-9-]{16,64}$/.test(requestId)) requestId = ''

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
      screenshot: screenshot,
      requestId: requestId,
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
  ORDER_EXTRA_COLUMNS.forEach(function (h) {
    ensureColumn_(TAB.ORDERS, h) // older Sheets get the new columns automatically
  })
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
  var karachi = isKarachi_(input.city)
  var deliveryFee =
    karachi || (threshold > 0 && subtotal >= threshold) ? 0 : toNum_(settings.delivery_fee) || 0
  var codFee = input.method === 'cod' ? toNum_(settings.cod_fee) || 0 : 0
  var discount = 0
  var total = subtotal + deliveryFee + codFee - discount
  // the advance is part of the total, not an extra charge
  var advance = karachi ? 0 : ADVANCE_AMOUNT
  var balance = Math.max(0, total - advance)
  var paymentStatus = karachi ? PAYMENT_STATUS.NONE : PAYMENT_STATUS.PENDING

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

  // 6) order number, and the screenshot (saved before anything changes: if the upload fails, nothing is ordered)
  var existingIds = {}
  orders.rows.forEach(function (r) {
    existingIds[toStr_(r.order_id)] = true
  })
  var orderId = makeOrderId_(existingIds)
  var screenshotUrl = ''
  if (!karachi) {
    try {
      screenshotUrl = saveScreenshot_(orderId, input.screenshot)
    } catch (err) {
      logError_(err)
      return fail_(
        'We could not save your payment screenshot, so the order was not placed. Please try again. You do not need to pay again.',
        'upload_failed',
      )
    }
  }

  // 7) decrement stock
  var stockCol = inventory.index.stock
  Object.keys(needBySku).forEach(function (sku) {
    var v = variantBySku[sku]
    var stock = Math.max(0, toNum_(v.stock) || 0)
    inventory.sheet.getRange(v._row, stockCol).setValue(Math.max(0, stock - needBySku[sku]))
  })

  // 8) write the order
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
    advance_amount: advance,
    advance_method: advance ? ADVANCE_METHOD : '',
    balance_due: balance,
    payment_status: paymentStatus,
    payment_screenshot: screenshotUrl,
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
    advance: advance,
    balance: balance,
    payment_status: paymentStatus,
    screenshot_url: screenshotUrl,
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
      advance_amount: advance,
      balance_due: balance,
      payment_status: paymentStatus,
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
    '</strong>' +
    (o.advance
      ? '<br>Advance (' + ADVANCE_METHOD + ') ' + money_(o.advance) + '<br>Remaining ' + money_(o.balance)
      : '') +
    '</p>' +
    (o.advance
      ? '<p style="font-size:14px;line-height:1.6;background:#fff2cc;padding:12px"><strong>' +
        esc_(o.payment_status) +
        '</strong><br>Check your EasyPaisa account for ' +
        money_(o.advance) +
        ' before you confirm this order. <a href="' +
        esc_(o.screenshot_url) +
        '">Open payment screenshot</a></p>'
      : '') +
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
    .addItem('Orders awaiting payment verification', 'menuPendingPayments')
    .addItem('Advance received: mark selected order Verified', 'menuAdvanceVerified')
    .addItem('Advance not received for selected order', 'menuAdvanceRejected')
    .addSeparator()
    .addItem('Reply to the selected website chat…', 'menuReplyChat')
    .addItem('Reset a customer password…', 'menuResetPassword')
    .addSeparator()
    .addItem('1. Create all tabs (first time)', 'menuCreateTabs')
    .addItem('2. Add missing Inventory rows from Products…', 'menuBuildInventory')
    .addItem('Replace all products (1 photo = 1 product)…', 'menuReplaceProducts')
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

/** Asks before an order moves on while its advance is not verified. */
function advanceOk_(sel) {
  var status = toStr_(sel.data.payment_status)
  if (status !== PAYMENT_STATUS.PENDING && status !== PAYMENT_STATUS.REJECTED) return true
  var ui = SpreadsheetApp.getUi()
  return (
    ui.alert('Order ' + sel.data.order_id + ': ' + status + '. Continue anyway?', ui.ButtonSet.YES_NO) ===
    ui.Button.YES
  )
}

function setAdvanceStatus_(status) {
  var sel = selectedOrder_()
  if (!sel) return
  if (!(toNum_(sel.data.advance_amount) > 0)) {
    SpreadsheetApp.getUi().alert('This order does not need an advance payment.')
    return
  }
  setCell_(sel, 'payment_status', status)
}

function menuAdvanceVerified() {
  setAdvanceStatus_(PAYMENT_STATUS.VERIFIED)
}

function menuAdvanceRejected() {
  setAdvanceStatus_(PAYMENT_STATUS.REJECTED)
}

/** Lists every open order whose advance still has to be checked. */
function menuPendingPayments() {
  var pending = readTab_(TAB.ORDERS).rows.filter(function (r) {
    return toStr_(r.payment_status) === PAYMENT_STATUS.PENDING && toStr_(r.status) !== 'Cancelled'
  })
  SpreadsheetApp.getUi().alert(
    pending.length
      ? pending.length +
          ' order(s) awaiting payment verification:\n\n' +
          pending
            .slice(-30)
            .map(function (r) {
              return (
                'Row ' +
                r._row +
                ': ' +
                toStr_(r.order_id) +
                ' · ' +
                toStr_(r.customer_name) +
                ' · ' +
                toStr_(r.city) +
                ' · ' +
                money_(toNum_(r.advance_amount) || 0)
              )
            })
            .join('\n')
      : 'No orders are waiting for payment verification.',
  )
}

function menuMarkConfirmed() {
  var sel = selectedOrder_()
  if (!sel || !advanceOk_(sel)) return
  setCell_(sel, 'status', 'Confirmed')
}

function menuMarkDispatched() {
  var sel = selectedOrder_()
  if (!sel || !advanceOk_(sel)) return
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
    (toNum_(sel.data.advance_amount) > 0
      ? ', advance ' +
        money_(toNum_(sel.data.advance_amount)) +
        ', remaining ' +
        money_(toNum_(sel.data.balance_due) || 0)
      : '') +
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
  ORDER_EXTRA_COLUMNS.forEach(function (h) {
    ensureColumn_(TAB.ORDERS, h)
  })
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
    var payRules = []
    if (orders.index.payment_status) {
      var payRange = orders.sheet.getRange(2, orders.index.payment_status, maxRows, 1)
      payRange.setDataValidation(
        SpreadsheetApp.newDataValidation()
          .requireValueInList(
            Object.keys(PAYMENT_STATUS).map(function (k) {
              return PAYMENT_STATUS[k]
            }),
            true,
          )
          .setAllowInvalid(false)
          .build(),
      )
      var payRule = function (text, color) {
        return SpreadsheetApp.newConditionalFormatRule()
          .whenTextEqualTo(text)
          .setBackground(color)
          .setRanges([payRange])
          .build()
      }
      payRules = [
        payRule(PAYMENT_STATUS.PENDING, '#f9cb9c'), // orange
        payRule(PAYMENT_STATUS.VERIFIED, '#b6d7a8'), // green
        payRule(PAYMENT_STATUS.REJECTED, '#ea9999'), // red
      ]
    }
    // the payment colours come first, so they win over the row colour in their own column
    orders.sheet.setConditionalFormatRules(
      payRules.concat([
        rule('New', '#fff2cc'), // yellow
        rule('Confirmed', '#ead1dc'),
        rule('Dispatched', '#cfe2f3'), // blue
        rule('Delivered', '#d9ead3'), // green
        rule('Cancelled', '#e0e0e0'), // grey
        rule('Returned', '#f4cccc'),
      ]),
    )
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

/** Empties every row under the header (the header row and the column formatting stay). */
function clearRows_(sheet) {
  var rows = sheet.getLastRow() - 1
  if (rows > 0) sheet.getRange(2, 1, rows, Math.max(1, sheet.getLastColumn())).clearContent()
}

/**
 * Replaces the Products and Inventory rows with the starter products in this file, where every photo is its own
 * product (one colour, one image). Orders, customers, chats, settings, collections and banners are not touched.
 * Returns how many products and Inventory rows were written.
 */
function replaceProducts_(stock) {
  var products = readTab_(TAB.PRODUCTS)
  var inv = readTab_(TAB.INVENTORY)
  if (!products.sheet || !products.headers.length || !inv.sheet) {
    throw new Error('The Products and Inventory tabs are missing. Use TipTop > 1. Create all tabs first.')
  }
  var seed = SEED_.Products
  var values = seed.rows.map(function (row) {
    return products.headers.map(function (h) {
      var i = h ? seed.headers.indexOf(h) : -1
      return i < 0 || row[i] === undefined ? '' : row[i]
    })
  })
  clearRows_(products.sheet)
  clearRows_(inv.sheet)
  if (values.length) products.sheet.getRange(2, 1, values.length, products.headers.length).setValues(values)
  var added = addMissingInventory_(stock)
  clearCatalogCache_()
  return { products: values.length, inventory: added }
}

function menuReplaceProducts() {
  var ui = SpreadsheetApp.getUi()
  var ok = ui.alert(
    'Replace all products?',
    'Every photo becomes its own product (about ' +
      SEED_.Products.rows.length +
      ' products, one photo and one colour each).\n\n' +
      'This DELETES the current Products and Inventory rows, including any prices, names and stock counts you changed, and writes the new list.\n' +
      'Orders, customers, chats, settings, collections and banners are NOT changed.\n\nContinue?',
    ui.ButtonSet.YES_NO,
  )
  if (ok !== ui.Button.YES) return
  var res = ui.prompt(
    'Stock for each size',
    'Stock to give every new colour/size row (a whole number, 0 or more). You can change each one later in the Inventory tab:',
    ui.ButtonSet.OK_CANCEL,
  )
  if (res.getSelectedButton() !== ui.Button.OK) return
  var stock = Number(res.getResponseText())
  if (!isFinite(stock) || stock < 0 || Math.floor(stock) !== stock) {
    ui.alert('Please type a whole number such as 5. Nothing was changed.')
    return
  }
  var lock = LockService.getScriptLock()
  lock.waitLock(20000)
  var done
  try {
    done = replaceProducts_(stock)
  } finally {
    lock.releaseLock()
  }
  ui.alert(
    'Done. ' +
      done.products +
      ' products and ' +
      done.inventory +
      ' Inventory rows written (' +
      stock +
      ' in stock each).\nThe website shows the new products within about 5 minutes.',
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
  if (head.indexOf(header) !== -1) return
  if (head.length && head.length >= sheet.getMaxColumns()) sheet.insertColumnAfter(head.length)
  sheet.getRange(1, head.length + 1).setValue(header)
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
        'White',
        '#f3f1ec',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Classic Abaya 001 from TipTop Abaya House, in White. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: White|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-001-white-1.jpg',
        false,
        true,
        10,
        '',
      ],
      [
        2,
        'classic-abaya-002',
        'Classic Abaya 002',
        'TT-ABY-002',
        'Everyday',
        'Classic',
        '',
        'Maroon',
        '#47121f',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Classic Abaya 002 from TipTop Abaya House, in Maroon. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Maroon|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-001-maroon-1.jpg',
        false,
        true,
        20,
        '',
      ],
      [
        3,
        'classic-abaya-003',
        'Classic Abaya 003',
        'TT-ABY-003',
        'Everyday',
        'Classic',
        '',
        'Mocha',
        '#8a6a5a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Classic Abaya 003 from TipTop Abaya House, in Mocha. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Mocha|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-001-mocha-1.jpg',
        false,
        true,
        30,
        '',
      ],
      [
        4,
        'classic-abaya-004',
        'Classic Abaya 004',
        'TT-ABY-004',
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
        '',
        'Classic Abaya 004 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-001-black-1.jpg',
        false,
        true,
        40,
        '',
      ],
      [
        5,
        'classic-abaya-005',
        'Classic Abaya 005',
        'TT-ABY-005',
        'Everyday',
        'Classic',
        '',
        'Aubergine',
        '#3d1f3a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Classic Abaya 005 from TipTop Abaya House, in Aubergine. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Aubergine|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-001-aubergine-1.jpg',
        false,
        true,
        50,
        '',
      ],
      [
        6,
        'classic-abaya-006',
        'Classic Abaya 006',
        'TT-ABY-006',
        'Everyday',
        'Classic',
        '',
        'Plum',
        '#4b2546',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Classic Abaya 006 from TipTop Abaya House, in Plum. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Plum|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-001-plum-1.jpg',
        false,
        true,
        60,
        '',
      ],
      [
        7,
        'button-front-abaya-007',
        'Button-Front Abaya 007',
        'TT-ABY-007',
        'Office',
        'Button-front',
        '',
        'Sage',
        '#9db39a',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Button-Front Abaya 007 from TipTop Abaya House, in Sage. Choose your length by size and see the size guide for measurements.',
        'Style: Button-front|Colour: Sage|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-002-sage-1.jpg',
        false,
        true,
        70,
        '',
      ],
      [
        8,
        'button-front-abaya-008',
        'Button-Front Abaya 008',
        'TT-ABY-008',
        'Office',
        'Button-front',
        '',
        'Peach',
        '#f0b595',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Button-Front Abaya 008 from TipTop Abaya House, in Peach. Choose your length by size and see the size guide for measurements.',
        'Style: Button-front|Colour: Peach|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-002-peach-1.jpg',
        false,
        true,
        80,
        '',
      ],
      [
        9,
        'button-front-abaya-009',
        'Button-Front Abaya 009',
        'TT-ABY-009',
        'Office',
        'Button-front',
        '',
        'Plum',
        '#4b2546',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Button-Front Abaya 009 from TipTop Abaya House, in Plum. Choose your length by size and see the size guide for measurements.',
        'Style: Button-front|Colour: Plum|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-002-plum-1.jpg',
        false,
        true,
        90,
        '',
      ],
      [
        10,
        'button-front-abaya-010',
        'Button-Front Abaya 010',
        'TT-ABY-010',
        'Office',
        'Button-front',
        '',
        'Aubergine',
        '#3d1f3a',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Button-Front Abaya 010 from TipTop Abaya House, in Aubergine. Choose your length by size and see the size guide for measurements.',
        'Style: Button-front|Colour: Aubergine|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-002-aubergine-1.jpg',
        false,
        true,
        100,
        '',
      ],
      [
        11,
        'button-front-abaya-011',
        'Button-Front Abaya 011',
        'TT-ABY-011',
        'Office',
        'Button-front',
        '',
        'Powder Blue',
        '#b9cfe3',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Button-Front Abaya 011 from TipTop Abaya House, in Powder Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Button-front|Colour: Powder Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-002-powder-blue-1.jpg',
        false,
        true,
        110,
        '',
      ],
      [
        12,
        'button-front-abaya-012',
        'Button-Front Abaya 012',
        'TT-ABY-012',
        'Office',
        'Button-front',
        '',
        'Burgundy',
        '#6c1527',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Button-Front Abaya 012 from TipTop Abaya House, in Burgundy. Choose your length by size and see the size guide for measurements.',
        'Style: Button-front|Colour: Burgundy|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-002-burgundy-1.jpg',
        false,
        true,
        120,
        '',
      ],
      [
        13,
        'button-front-abaya-013',
        'Button-Front Abaya 013',
        'TT-ABY-013',
        'Office',
        'Button-front',
        '',
        'Maroon',
        '#47121f',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Button-Front Abaya 013 from TipTop Abaya House, in Maroon. Choose your length by size and see the size guide for measurements.',
        'Style: Button-front|Colour: Maroon|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-002-maroon-1.jpg',
        false,
        true,
        130,
        '',
      ],
      [
        14,
        'floral-embroidered-abaya-014',
        'Floral Embroidered Abaya 014',
        'TT-ABY-014',
        'Occasion',
        'Embroidered',
        '',
        'Dusty Pink',
        '#c3949a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Floral Embroidered Abaya 014 from TipTop Abaya House, in Dusty Pink. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Dusty Pink|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-003-dusty-pink-1.jpg',
        false,
        true,
        140,
        '',
      ],
      [
        15,
        'floral-embroidered-abaya-015',
        'Floral Embroidered Abaya 015',
        'TT-ABY-015',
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
        '',
        'Floral Embroidered Abaya 015 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-003-black-1.jpg',
        false,
        true,
        150,
        '',
      ],
      [
        16,
        'floral-embroidered-abaya-016',
        'Floral Embroidered Abaya 016',
        'TT-ABY-016',
        'Occasion',
        'Embroidered',
        '',
        'Plum',
        '#4b2546',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Floral Embroidered Abaya 016 from TipTop Abaya House, in Plum. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Plum|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-003-plum-1.jpg',
        false,
        true,
        160,
        '',
      ],
      [
        17,
        'floral-embroidered-abaya-017',
        'Floral Embroidered Abaya 017',
        'TT-ABY-017',
        'Occasion',
        'Embroidered',
        '',
        'Olive',
        '#6c6a30',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Floral Embroidered Abaya 017 from TipTop Abaya House, in Olive. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Olive|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-003-olive-1.jpg',
        false,
        true,
        170,
        '',
      ],
      [
        18,
        'floral-embroidered-abaya-018',
        'Floral Embroidered Abaya 018',
        'TT-ABY-018',
        'Occasion',
        'Embroidered',
        '',
        'Burgundy',
        '#6c1527',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Floral Embroidered Abaya 018 from TipTop Abaya House, in Burgundy. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Burgundy|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-003-burgundy-1.jpg',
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
        'Chocolate',
        '#3d2a24',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Floral Embroidered Abaya 019 from TipTop Abaya House, in Chocolate. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Chocolate|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-003-chocolate-1.jpg',
        false,
        true,
        190,
        '',
      ],
      [
        20,
        'floral-embroidered-abaya-020',
        'Floral Embroidered Abaya 020',
        'TT-ABY-020',
        'Occasion',
        'Embroidered',
        '',
        'Mauve',
        '#94708d',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Floral Embroidered Abaya 020 from TipTop Abaya House, in Mauve. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Mauve|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-003-mauve-1.jpg',
        false,
        true,
        200,
        '',
      ],
      [
        21,
        'floral-embroidered-abaya-021',
        'Floral Embroidered Abaya 021',
        'TT-ABY-021',
        'Occasion',
        'Embroidered',
        '',
        'Dusty Blue',
        '#7a93b4',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Floral Embroidered Abaya 021 from TipTop Abaya House, in Dusty Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Dusty Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-003-dusty-blue-1.jpg',
        false,
        true,
        210,
        '',
      ],
      [
        22,
        'open-front-abaya-022',
        'Open-Front Abaya 022',
        'TT-ABY-022',
        'Office',
        'Open-front',
        '',
        'Plum',
        '#4b2546',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Open-Front Abaya 022 from TipTop Abaya House, in Plum. Choose your length by size and see the size guide for measurements.',
        'Style: Open-front|Colour: Plum|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-004-plum-1.jpg',
        false,
        true,
        220,
        '',
      ],
      [
        23,
        'open-front-abaya-023',
        'Open-Front Abaya 023',
        'TT-ABY-023',
        'Office',
        'Open-front',
        '',
        'Navy',
        '#1c2748',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Open-Front Abaya 023 from TipTop Abaya House, in Navy. Choose your length by size and see the size guide for measurements.',
        'Style: Open-front|Colour: Navy|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-004-navy-1.jpg',
        false,
        true,
        230,
        '',
      ],
      [
        24,
        'open-front-abaya-024',
        'Open-Front Abaya 024',
        'TT-ABY-024',
        'Office',
        'Open-front',
        '',
        'Indigo',
        '#3b3a8a',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Open-Front Abaya 024 from TipTop Abaya House, in Indigo. Choose your length by size and see the size guide for measurements.',
        'Style: Open-front|Colour: Indigo|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-004-indigo-1.jpg',
        false,
        true,
        240,
        '',
      ],
      [
        25,
        'open-front-abaya-025',
        'Open-Front Abaya 025',
        'TT-ABY-025',
        'Office',
        'Open-front',
        '',
        'Brown',
        '#6b4a3a',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Open-Front Abaya 025 from TipTop Abaya House, in Brown. Choose your length by size and see the size guide for measurements.',
        'Style: Open-front|Colour: Brown|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-004-brown-1.jpg',
        false,
        true,
        250,
        '',
      ],
      [
        26,
        'open-front-abaya-026',
        'Open-Front Abaya 026',
        'TT-ABY-026',
        'Office',
        'Open-front',
        '',
        'Charcoal',
        '#3b3b40',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Open-Front Abaya 026 from TipTop Abaya House, in Charcoal. Choose your length by size and see the size guide for measurements.',
        'Style: Open-front|Colour: Charcoal|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-004-charcoal-1.jpg',
        false,
        true,
        260,
        '',
      ],
      [
        27,
        'open-front-abaya-027',
        'Open-Front Abaya 027',
        'TT-ABY-027',
        'Office',
        'Open-front',
        '',
        'Sky Blue',
        '#86b4e0',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Open-Front Abaya 027 from TipTop Abaya House, in Sky Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Open-front|Colour: Sky Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-004-sky-blue-1.jpg',
        false,
        true,
        270,
        '',
      ],
      [
        28,
        'open-front-abaya-028',
        'Open-Front Abaya 028',
        'TT-ABY-028',
        'Office',
        'Open-front',
        '',
        'Sage',
        '#9db39a',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Open-Front Abaya 028 from TipTop Abaya House, in Sage. Choose your length by size and see the size guide for measurements.',
        'Style: Open-front|Colour: Sage|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-004-sage-1.jpg',
        false,
        true,
        280,
        '',
      ],
      [
        29,
        'textured-abaya-029',
        'Textured Abaya 029',
        'TT-ABY-029',
        'Everyday',
        'Textured',
        '',
        'Peach',
        '#f0b595',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Textured Abaya 029 from TipTop Abaya House, in Peach. Choose your length by size and see the size guide for measurements.',
        'Style: Textured|Colour: Peach|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-005-peach-1.jpg',
        false,
        true,
        290,
        '',
      ],
      [
        30,
        'textured-abaya-030',
        'Textured Abaya 030',
        'TT-ABY-030',
        'Everyday',
        'Textured',
        '',
        'Ivory',
        '#e8dfcd',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Textured Abaya 030 from TipTop Abaya House, in Ivory. Choose your length by size and see the size guide for measurements.',
        'Style: Textured|Colour: Ivory|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-005-ivory-1.jpg',
        false,
        true,
        300,
        '',
      ],
      [
        31,
        'textured-abaya-031',
        'Textured Abaya 031',
        'TT-ABY-031',
        'Everyday',
        'Textured',
        '',
        'Blush',
        '#e6c3bf',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Textured Abaya 031 from TipTop Abaya House, in Blush. Choose your length by size and see the size guide for measurements.',
        'Style: Textured|Colour: Blush|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-005-blush-1.jpg',
        false,
        true,
        310,
        '',
      ],
      [
        32,
        'textured-abaya-032',
        'Textured Abaya 032',
        'TT-ABY-032',
        'Everyday',
        'Textured',
        '',
        'Black',
        '#1a1a1a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Textured Abaya 032 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Textured|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-005-black-1.jpg',
        false,
        true,
        320,
        '',
      ],
      [
        33,
        'textured-abaya-033',
        'Textured Abaya 033',
        'TT-ABY-033',
        'Everyday',
        'Textured',
        '',
        'Royal Blue',
        '#2a4db0',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Textured Abaya 033 from TipTop Abaya House, in Royal Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Textured|Colour: Royal Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-005-royal-blue-1.jpg',
        false,
        true,
        330,
        '',
      ],
      [
        34,
        'textured-abaya-034',
        'Textured Abaya 034',
        'TT-ABY-034',
        'Everyday',
        'Textured',
        '',
        'Mustard',
        '#c8962b',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Textured Abaya 034 from TipTop Abaya House, in Mustard. Choose your length by size and see the size guide for measurements.',
        'Style: Textured|Colour: Mustard|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-005-mustard-1.jpg',
        false,
        true,
        340,
        '',
      ],
      [
        35,
        'textured-abaya-035',
        'Textured Abaya 035',
        'TT-ABY-035',
        'Everyday',
        'Textured',
        '',
        'Purple',
        '#6e3b8e',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Textured Abaya 035 from TipTop Abaya House, in Purple. Choose your length by size and see the size guide for measurements.',
        'Style: Textured|Colour: Purple|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-005-purple-1.jpg',
        false,
        true,
        350,
        '',
      ],
      [
        36,
        'textured-abaya-036',
        'Textured Abaya 036',
        'TT-ABY-036',
        'Everyday',
        'Textured',
        '',
        'Maroon',
        '#47121f',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Textured Abaya 036 from TipTop Abaya House, in Maroon. Choose your length by size and see the size guide for measurements.',
        'Style: Textured|Colour: Maroon|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-005-maroon-1.jpg',
        false,
        true,
        360,
        '',
      ],
      [
        37,
        'textured-abaya-037',
        'Textured Abaya 037',
        'TT-ABY-037',
        'Everyday',
        'Textured',
        '',
        'Sage',
        '#9db39a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Textured Abaya 037 from TipTop Abaya House, in Sage. Choose your length by size and see the size guide for measurements.',
        'Style: Textured|Colour: Sage|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-005-sage-1.jpg',
        false,
        true,
        370,
        '',
      ],
      [
        38,
        'textured-abaya-038',
        'Textured Abaya 038',
        'TT-ABY-038',
        'Everyday',
        'Textured',
        '',
        'Mint',
        '#b8d8cb',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Textured Abaya 038 from TipTop Abaya House, in Mint. Choose your length by size and see the size guide for measurements.',
        'Style: Textured|Colour: Mint|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-005-mint-1.jpg',
        false,
        true,
        380,
        '',
      ],
      [
        39,
        'flared-abaya-039',
        'Flared Abaya 039',
        'TT-ABY-039',
        'Everyday',
        'Flared',
        '',
        'Rose',
        '#d98b9d',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Flared Abaya 039 from TipTop Abaya House, in Rose. Choose your length by size and see the size guide for measurements.',
        'Style: Flared|Colour: Rose|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-006-rose-1.jpg',
        false,
        true,
        390,
        '',
      ],
      [
        40,
        'flared-abaya-040',
        'Flared Abaya 040',
        'TT-ABY-040',
        'Everyday',
        'Flared',
        '',
        'White',
        '#f3f1ec',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Flared Abaya 040 from TipTop Abaya House, in White. Choose your length by size and see the size guide for measurements.',
        'Style: Flared|Colour: White|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-006-white-1.jpg',
        false,
        true,
        400,
        '',
      ],
      [
        41,
        'flared-abaya-041',
        'Flared Abaya 041',
        'TT-ABY-041',
        'Everyday',
        'Flared',
        '',
        'Royal Blue',
        '#2a4db0',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Flared Abaya 041 from TipTop Abaya House, in Royal Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Flared|Colour: Royal Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-006-royal-blue-1.jpg',
        false,
        true,
        410,
        '',
      ],
      [
        42,
        'flared-abaya-042',
        'Flared Abaya 042',
        'TT-ABY-042',
        'Everyday',
        'Flared',
        '',
        'Mocha',
        '#8a6a5a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Flared Abaya 042 from TipTop Abaya House, in Mocha. Choose your length by size and see the size guide for measurements.',
        'Style: Flared|Colour: Mocha|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-006-mocha-1.jpg',
        false,
        true,
        420,
        '',
      ],
      [
        43,
        'flared-abaya-043',
        'Flared Abaya 043',
        'TT-ABY-043',
        'Everyday',
        'Flared',
        '',
        'Royal Blue',
        '#2a4db0',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Flared Abaya 043 from TipTop Abaya House, in Royal Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Flared|Colour: Royal Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-006-royal-blue-2.jpg',
        false,
        true,
        430,
        '',
      ],
      [
        44,
        'flared-abaya-044',
        'Flared Abaya 044',
        'TT-ABY-044',
        'Everyday',
        'Flared',
        '',
        'Rust',
        '#a14b2d',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Flared Abaya 044 from TipTop Abaya House, in Rust. Choose your length by size and see the size guide for measurements.',
        'Style: Flared|Colour: Rust|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-006-rust-1.jpg',
        false,
        true,
        440,
        '',
      ],
      [
        45,
        'flared-abaya-045',
        'Flared Abaya 045',
        'TT-ABY-045',
        'Everyday',
        'Flared',
        '',
        'Lime',
        '#9bc93a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Flared Abaya 045 from TipTop Abaya House, in Lime. Choose your length by size and see the size guide for measurements.',
        'Style: Flared|Colour: Lime|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-006-lime-1.jpg',
        false,
        true,
        450,
        '',
      ],
      [
        46,
        'flared-abaya-046',
        'Flared Abaya 046',
        'TT-ABY-046',
        'Everyday',
        'Flared',
        '',
        'Salmon',
        '#e8846f',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Flared Abaya 046 from TipTop Abaya House, in Salmon. Choose your length by size and see the size guide for measurements.',
        'Style: Flared|Colour: Salmon|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-006-salmon-1.jpg',
        false,
        true,
        460,
        '',
      ],
      [
        47,
        'flared-abaya-047',
        'Flared Abaya 047',
        'TT-ABY-047',
        'Everyday',
        'Flared',
        '',
        'Chocolate',
        '#3d2a24',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Flared Abaya 047 from TipTop Abaya House, in Chocolate. Choose your length by size and see the size guide for measurements.',
        'Style: Flared|Colour: Chocolate|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-006-chocolate-1.jpg',
        false,
        true,
        470,
        '',
      ],
      [
        48,
        'flared-abaya-048',
        'Flared Abaya 048',
        'TT-ABY-048',
        'Everyday',
        'Flared',
        '',
        'Black',
        '#1a1a1a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Flared Abaya 048 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Flared|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-006-black-1.jpg',
        false,
        true,
        480,
        '',
      ],
      [
        49,
        'flared-abaya-049',
        'Flared Abaya 049',
        'TT-ABY-049',
        'Everyday',
        'Flared',
        '',
        'Mustard',
        '#c8962b',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Flared Abaya 049 from TipTop Abaya House, in Mustard. Choose your length by size and see the size guide for measurements.',
        'Style: Flared|Colour: Mustard|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-006-mustard-1.jpg',
        false,
        true,
        490,
        '',
      ],
      [
        50,
        'flared-abaya-050',
        'Flared Abaya 050',
        'TT-ABY-050',
        'Everyday',
        'Flared',
        '',
        'Ivory',
        '#e8dfcd',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Flared Abaya 050 from TipTop Abaya House, in Ivory. Choose your length by size and see the size guide for measurements.',
        'Style: Flared|Colour: Ivory|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-006-ivory-1.jpg',
        false,
        true,
        500,
        '',
      ],
      [
        51,
        'flared-abaya-051',
        'Flared Abaya 051',
        'TT-ABY-051',
        'Everyday',
        'Flared',
        '',
        'Teal',
        '#1f7b80',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Flared Abaya 051 from TipTop Abaya House, in Teal. Choose your length by size and see the size guide for measurements.',
        'Style: Flared|Colour: Teal|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-006-teal-1.jpg',
        false,
        true,
        510,
        '',
      ],
      [
        52,
        'beaded-sleeve-abaya-052',
        'Beaded Sleeve Abaya 052',
        'TT-ABY-052',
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
        '',
        'Beaded Sleeve Abaya 052 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-007-black-1.jpg',
        false,
        true,
        520,
        '',
      ],
      [
        53,
        'beaded-sleeve-abaya-053',
        'Beaded Sleeve Abaya 053',
        'TT-ABY-053',
        'Occasion',
        'Embroidered',
        '',
        'Mint',
        '#b8d8cb',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Beaded Sleeve Abaya 053 from TipTop Abaya House, in Mint. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Mint|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-007-mint-1.jpg',
        false,
        true,
        530,
        '',
      ],
      [
        54,
        'beaded-sleeve-abaya-054',
        'Beaded Sleeve Abaya 054',
        'TT-ABY-054',
        'Occasion',
        'Embroidered',
        '',
        'Camel',
        '#a9784a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Beaded Sleeve Abaya 054 from TipTop Abaya House, in Camel. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Camel|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-007-camel-1.jpg',
        false,
        true,
        540,
        '',
      ],
      [
        55,
        'beaded-sleeve-abaya-055',
        'Beaded Sleeve Abaya 055',
        'TT-ABY-055',
        'Occasion',
        'Embroidered',
        '',
        'Maroon',
        '#47121f',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Beaded Sleeve Abaya 055 from TipTop Abaya House, in Maroon. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Maroon|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-007-maroon-1.jpg',
        false,
        true,
        550,
        '',
      ],
      [
        56,
        'beaded-sleeve-abaya-056',
        'Beaded Sleeve Abaya 056',
        'TT-ABY-056',
        'Occasion',
        'Embroidered',
        '',
        'White',
        '#f3f1ec',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Beaded Sleeve Abaya 056 from TipTop Abaya House, in White. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: White|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-007-white-1.jpg',
        false,
        true,
        560,
        '',
      ],
      [
        57,
        'beaded-sleeve-abaya-057',
        'Beaded Sleeve Abaya 057',
        'TT-ABY-057',
        'Occasion',
        'Embroidered',
        '',
        'Mauve',
        '#94708d',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Beaded Sleeve Abaya 057 from TipTop Abaya House, in Mauve. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Mauve|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-007-mauve-1.jpg',
        false,
        true,
        570,
        '',
      ],
      [
        58,
        'beaded-sleeve-abaya-058',
        'Beaded Sleeve Abaya 058',
        'TT-ABY-058',
        'Occasion',
        'Embroidered',
        '',
        'Plum',
        '#4b2546',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Beaded Sleeve Abaya 058 from TipTop Abaya House, in Plum. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Plum|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-007-plum-1.jpg',
        false,
        true,
        580,
        '',
      ],
      [
        59,
        'beaded-sleeve-abaya-059',
        'Beaded Sleeve Abaya 059',
        'TT-ABY-059',
        'Occasion',
        'Embroidered',
        '',
        'Powder Blue',
        '#b9cfe3',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Beaded Sleeve Abaya 059 from TipTop Abaya House, in Powder Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Powder Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-007-powder-blue-1.jpg',
        false,
        true,
        590,
        '',
      ],
      [
        60,
        'beaded-sleeve-abaya-060',
        'Beaded Sleeve Abaya 060',
        'TT-ABY-060',
        'Occasion',
        'Embroidered',
        '',
        'Silver',
        '#b3b6bd',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Beaded Sleeve Abaya 060 from TipTop Abaya House, in Silver. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Silver|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-007-silver-1.jpg',
        false,
        true,
        600,
        '',
      ],
      [
        61,
        'embroidered-sleeve-abaya-061',
        'Embroidered Sleeve Abaya 061',
        'TT-ABY-061',
        'Occasion',
        'Embroidered',
        '',
        'Powder Blue',
        '#b9cfe3',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Sleeve Abaya 061 from TipTop Abaya House, in Powder Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Powder Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-008-powder-blue-1.jpg',
        false,
        true,
        610,
        '',
      ],
      [
        62,
        'embroidered-sleeve-abaya-062',
        'Embroidered Sleeve Abaya 062',
        'TT-ABY-062',
        'Occasion',
        'Embroidered',
        '',
        'Maroon',
        '#47121f',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Sleeve Abaya 062 from TipTop Abaya House, in Maroon. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Maroon|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-008-maroon-1.jpg',
        false,
        true,
        620,
        '',
      ],
      [
        63,
        'embroidered-sleeve-abaya-063',
        'Embroidered Sleeve Abaya 063',
        'TT-ABY-063',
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
        '',
        'Embroidered Sleeve Abaya 063 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-008-black-1.jpg',
        false,
        true,
        630,
        '',
      ],
      [
        64,
        'embroidered-sleeve-abaya-064',
        'Embroidered Sleeve Abaya 064',
        'TT-ABY-064',
        'Occasion',
        'Embroidered',
        '',
        'Powder Blue',
        '#b9cfe3',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Sleeve Abaya 064 from TipTop Abaya House, in Powder Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Powder Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-008-powder-blue-2.jpg',
        false,
        true,
        640,
        '',
      ],
      [
        65,
        'embroidered-sleeve-abaya-065',
        'Embroidered Sleeve Abaya 065',
        'TT-ABY-065',
        'Occasion',
        'Embroidered',
        '',
        'Mauve',
        '#94708d',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Sleeve Abaya 065 from TipTop Abaya House, in Mauve. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Mauve|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-008-mauve-1.jpg',
        false,
        true,
        650,
        '',
      ],
      [
        66,
        'relaxed-abaya-066',
        'Relaxed Abaya 066',
        'TT-ABY-066',
        'Everyday',
        'Classic',
        '',
        'Purple',
        '#6e3b8e',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Relaxed Abaya 066 from TipTop Abaya House, in Purple. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Purple|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-009-purple-1.jpg',
        false,
        true,
        660,
        '',
      ],
      [
        67,
        'relaxed-abaya-067',
        'Relaxed Abaya 067',
        'TT-ABY-067',
        'Everyday',
        'Classic',
        '',
        'Royal Blue',
        '#2a4db0',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Relaxed Abaya 067 from TipTop Abaya House, in Royal Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Royal Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-009-royal-blue-1.jpg',
        false,
        true,
        670,
        '',
      ],
      [
        68,
        'relaxed-abaya-068',
        'Relaxed Abaya 068',
        'TT-ABY-068',
        'Everyday',
        'Classic',
        '',
        'Dusty Pink',
        '#c3949a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Relaxed Abaya 068 from TipTop Abaya House, in Dusty Pink. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Dusty Pink|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-009-dusty-pink-1.jpg',
        false,
        true,
        680,
        '',
      ],
      [
        69,
        'relaxed-abaya-069',
        'Relaxed Abaya 069',
        'TT-ABY-069',
        'Everyday',
        'Classic',
        '',
        'Caramel',
        '#b8732d',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Relaxed Abaya 069 from TipTop Abaya House, in Caramel. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Caramel|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-009-caramel-1.jpg',
        false,
        true,
        690,
        '',
      ],
      [
        70,
        'relaxed-abaya-070',
        'Relaxed Abaya 070',
        'TT-ABY-070',
        'Everyday',
        'Classic',
        '',
        'Khaki',
        '#a39463',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Relaxed Abaya 070 from TipTop Abaya House, in Khaki. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Khaki|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-009-khaki-1.jpg',
        false,
        true,
        700,
        '',
      ],
      [
        71,
        'relaxed-abaya-071',
        'Relaxed Abaya 071',
        'TT-ABY-071',
        'Everyday',
        'Classic',
        '',
        'Olive',
        '#6c6a30',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Relaxed Abaya 071 from TipTop Abaya House, in Olive. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Olive|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-009-olive-1.jpg',
        false,
        true,
        710,
        '',
      ],
      [
        72,
        'relaxed-abaya-072',
        'Relaxed Abaya 072',
        'TT-ABY-072',
        'Everyday',
        'Classic',
        '',
        'Sage',
        '#9db39a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Relaxed Abaya 072 from TipTop Abaya House, in Sage. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Sage|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-009-sage-1.jpg',
        false,
        true,
        720,
        '',
      ],
      [
        73,
        'relaxed-abaya-073',
        'Relaxed Abaya 073',
        'TT-ABY-073',
        'Everyday',
        'Classic',
        '',
        'Teal',
        '#1f7b80',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Relaxed Abaya 073 from TipTop Abaya House, in Teal. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Teal|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-009-teal-1.jpg',
        false,
        true,
        730,
        '',
      ],
      [
        74,
        'relaxed-abaya-074',
        'Relaxed Abaya 074',
        'TT-ABY-074',
        'Everyday',
        'Classic',
        '',
        'Chocolate',
        '#3d2a24',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Relaxed Abaya 074 from TipTop Abaya House, in Chocolate. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Chocolate|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-009-chocolate-1.jpg',
        false,
        true,
        740,
        '',
      ],
      [
        75,
        'relaxed-abaya-075',
        'Relaxed Abaya 075',
        'TT-ABY-075',
        'Everyday',
        'Classic',
        '',
        'Moss',
        '#55693a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Relaxed Abaya 075 from TipTop Abaya House, in Moss. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Moss|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-009-moss-1.jpg',
        false,
        true,
        750,
        '',
      ],
      [
        76,
        'relaxed-abaya-076',
        'Relaxed Abaya 076',
        'TT-ABY-076',
        'Everyday',
        'Classic',
        '',
        'Dusty Blue',
        '#7a93b4',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Relaxed Abaya 076 from TipTop Abaya House, in Dusty Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Dusty Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-009-dusty-blue-1.jpg',
        false,
        true,
        760,
        '',
      ],
      [
        77,
        'piped-open-front-abaya-077',
        'Piped Open-Front Abaya 077',
        'TT-ABY-077',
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
        'Piped Open-Front Abaya 077 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Open-front|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-010-black-1.jpg',
        false,
        true,
        770,
        '',
      ],
      [
        78,
        'piped-open-front-abaya-078',
        'Piped Open-Front Abaya 078',
        'TT-ABY-078',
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
        'Piped Open-Front Abaya 078 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Open-front|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-010-black-2.jpg',
        false,
        true,
        780,
        '',
      ],
      [
        79,
        'piped-open-front-abaya-079',
        'Piped Open-Front Abaya 079',
        'TT-ABY-079',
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
        'Piped Open-Front Abaya 079 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Open-front|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-010-black-3.jpg',
        false,
        true,
        790,
        '',
      ],
      [
        80,
        'piped-open-front-abaya-080',
        'Piped Open-Front Abaya 080',
        'TT-ABY-080',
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
        'Piped Open-Front Abaya 080 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Open-front|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-010-black-4.jpg',
        false,
        true,
        800,
        '',
      ],
      [
        81,
        'piped-open-front-abaya-081',
        'Piped Open-Front Abaya 081',
        'TT-ABY-081',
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
        'Piped Open-Front Abaya 081 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Open-front|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-010-black-5.jpg',
        false,
        true,
        810,
        '',
      ],
      [
        82,
        'soft-drape-abaya-082',
        'Soft Drape Abaya 082',
        'TT-ABY-082',
        'Everyday',
        'Classic',
        '',
        'Peach',
        '#f0b595',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Soft Drape Abaya 082 from TipTop Abaya House, in Peach. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Peach|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-011-peach-1.jpg',
        false,
        true,
        820,
        '',
      ],
      [
        83,
        'soft-drape-abaya-083',
        'Soft Drape Abaya 083',
        'TT-ABY-083',
        'Everyday',
        'Classic',
        '',
        'Blush',
        '#e6c3bf',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Soft Drape Abaya 083 from TipTop Abaya House, in Blush. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Blush|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-011-blush-1.jpg',
        false,
        true,
        830,
        '',
      ],
      [
        84,
        'soft-drape-abaya-084',
        'Soft Drape Abaya 084',
        'TT-ABY-084',
        'Everyday',
        'Classic',
        '',
        'Maroon',
        '#47121f',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Soft Drape Abaya 084 from TipTop Abaya House, in Maroon. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Maroon|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-011-maroon-1.jpg',
        false,
        true,
        840,
        '',
      ],
      [
        85,
        'soft-drape-abaya-085',
        'Soft Drape Abaya 085',
        'TT-ABY-085',
        'Everyday',
        'Classic',
        '',
        'Rose',
        '#d98b9d',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Soft Drape Abaya 085 from TipTop Abaya House, in Rose. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Rose|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-011-rose-1.jpg',
        false,
        true,
        850,
        '',
      ],
      [
        86,
        'zip-neck-abaya-086',
        'Zip-Neck Abaya 086',
        'TT-ABY-086',
        'Office',
        'Classic',
        '',
        'Black',
        '#1a1a1a',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Zip-Neck Abaya 086 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-012-black-1.jpg',
        false,
        true,
        860,
        '',
      ],
      [
        87,
        'zip-neck-abaya-087',
        'Zip-Neck Abaya 087',
        'TT-ABY-087',
        'Office',
        'Classic',
        '',
        'Dusty Blue',
        '#7a93b4',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Zip-Neck Abaya 087 from TipTop Abaya House, in Dusty Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Dusty Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-012-dusty-blue-1.jpg',
        false,
        true,
        870,
        '',
      ],
      [
        88,
        'zip-neck-abaya-088',
        'Zip-Neck Abaya 088',
        'TT-ABY-088',
        'Office',
        'Classic',
        '',
        'Aubergine',
        '#3d1f3a',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Zip-Neck Abaya 088 from TipTop Abaya House, in Aubergine. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Aubergine|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-012-aubergine-1.jpg',
        false,
        true,
        880,
        '',
      ],
      [
        89,
        'zip-neck-abaya-089',
        'Zip-Neck Abaya 089',
        'TT-ABY-089',
        'Office',
        'Classic',
        '',
        'Forest',
        '#233f30',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Zip-Neck Abaya 089 from TipTop Abaya House, in Forest. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Forest|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-012-forest-1.jpg',
        false,
        true,
        890,
        '',
      ],
      [
        90,
        'zip-neck-abaya-090',
        'Zip-Neck Abaya 090',
        'TT-ABY-090',
        'Office',
        'Classic',
        '',
        'Sage',
        '#9db39a',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Zip-Neck Abaya 090 from TipTop Abaya House, in Sage. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Sage|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-012-sage-1.jpg',
        false,
        true,
        900,
        '',
      ],
      [
        91,
        'zip-neck-abaya-091',
        'Zip-Neck Abaya 091',
        'TT-ABY-091',
        'Office',
        'Classic',
        '',
        'Mocha',
        '#8a6a5a',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Zip-Neck Abaya 091 from TipTop Abaya House, in Mocha. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Mocha|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-012-mocha-1.jpg',
        false,
        true,
        910,
        '',
      ],
      [
        92,
        'butterfly-abaya-092',
        'Butterfly Abaya 092',
        'TT-ABY-092',
        'Everyday',
        'Butterfly',
        '',
        'Mocha',
        '#8a6a5a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Butterfly Abaya 092 from TipTop Abaya House, in Mocha. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: Mocha|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-013-mocha-1.jpg',
        false,
        true,
        920,
        '',
      ],
      [
        93,
        'butterfly-abaya-093',
        'Butterfly Abaya 093',
        'TT-ABY-093',
        'Everyday',
        'Butterfly',
        '',
        'Black',
        '#1a1a1a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Butterfly Abaya 093 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-013-black-1.jpg',
        false,
        true,
        930,
        '',
      ],
      [
        94,
        'butterfly-abaya-094',
        'Butterfly Abaya 094',
        'TT-ABY-094',
        'Everyday',
        'Butterfly',
        '',
        'Slate',
        '#5f6f8c',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Butterfly Abaya 094 from TipTop Abaya House, in Slate. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: Slate|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-013-slate-1.jpg',
        false,
        true,
        940,
        '',
      ],
      [
        95,
        'butterfly-abaya-095',
        'Butterfly Abaya 095',
        'TT-ABY-095',
        'Everyday',
        'Butterfly',
        '',
        'Slate',
        '#5f6f8c',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Butterfly Abaya 095 from TipTop Abaya House, in Slate. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: Slate|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-013-slate-2.jpg',
        false,
        true,
        950,
        '',
      ],
      [
        96,
        'butterfly-abaya-096',
        'Butterfly Abaya 096',
        'TT-ABY-096',
        'Everyday',
        'Butterfly',
        '',
        'Mauve',
        '#94708d',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Butterfly Abaya 096 from TipTop Abaya House, in Mauve. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: Mauve|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-013-mauve-1.jpg',
        false,
        true,
        960,
        '',
      ],
      [
        97,
        'butterfly-abaya-097',
        'Butterfly Abaya 097',
        'TT-ABY-097',
        'Everyday',
        'Butterfly',
        '',
        'Maroon',
        '#47121f',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Butterfly Abaya 097 from TipTop Abaya House, in Maroon. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: Maroon|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-013-maroon-1.jpg',
        false,
        true,
        970,
        '',
      ],
      [
        98,
        'embroidered-cuff-abaya-098',
        'Embroidered Cuff Abaya 098',
        'TT-ABY-098',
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
        '',
        'Embroidered Cuff Abaya 098 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-014-black-1.jpg',
        false,
        true,
        980,
        '',
      ],
      [
        99,
        'embroidered-cuff-abaya-099',
        'Embroidered Cuff Abaya 099',
        'TT-ABY-099',
        'Occasion',
        'Embroidered',
        '',
        'Peach',
        '#f0b595',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 099 from TipTop Abaya House, in Peach. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Peach|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-014-peach-1.jpg',
        false,
        true,
        990,
        '',
      ],
      [
        100,
        'embroidered-cuff-abaya-100',
        'Embroidered Cuff Abaya 100',
        'TT-ABY-100',
        'Occasion',
        'Embroidered',
        '',
        'Lime',
        '#9bc93a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 100 from TipTop Abaya House, in Lime. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Lime|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-014-lime-1.jpg',
        false,
        true,
        1000,
        '',
      ],
      [
        101,
        'embroidered-cuff-abaya-101',
        'Embroidered Cuff Abaya 101',
        'TT-ABY-101',
        'Occasion',
        'Embroidered',
        '',
        'Plum',
        '#4b2546',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 101 from TipTop Abaya House, in Plum. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Plum|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-014-plum-1.jpg',
        false,
        true,
        1010,
        '',
      ],
      [
        102,
        'embroidered-cuff-abaya-102',
        'Embroidered Cuff Abaya 102',
        'TT-ABY-102',
        'Occasion',
        'Embroidered',
        '',
        'Maroon',
        '#47121f',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 102 from TipTop Abaya House, in Maroon. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Maroon|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-014-maroon-1.jpg',
        false,
        true,
        1020,
        '',
      ],
      [
        103,
        'embroidered-cuff-abaya-103',
        'Embroidered Cuff Abaya 103',
        'TT-ABY-103',
        'Occasion',
        'Embroidered',
        '',
        'Dusty Blue',
        '#7a93b4',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 103 from TipTop Abaya House, in Dusty Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Dusty Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-014-dusty-blue-1.jpg',
        false,
        true,
        1030,
        '',
      ],
      [
        104,
        'embroidered-cuff-abaya-104',
        'Embroidered Cuff Abaya 104',
        'TT-ABY-104',
        'Occasion',
        'Embroidered',
        '',
        'White',
        '#f3f1ec',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 104 from TipTop Abaya House, in White. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: White|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-014-white-1.jpg',
        false,
        true,
        1040,
        '',
      ],
      [
        105,
        'embroidered-cuff-abaya-105',
        'Embroidered Cuff Abaya 105',
        'TT-ABY-105',
        'Occasion',
        'Embroidered',
        '',
        'White',
        '#f3f1ec',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 105 from TipTop Abaya House, in White. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: White|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-014-white-2.jpg',
        false,
        true,
        1050,
        '',
      ],
      [
        106,
        'embroidered-cuff-abaya-106',
        'Embroidered Cuff Abaya 106',
        'TT-ABY-106',
        'Occasion',
        'Embroidered',
        '',
        'Rust',
        '#a14b2d',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 106 from TipTop Abaya House, in Rust. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Rust|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-014-rust-1.jpg',
        false,
        true,
        1060,
        '',
      ],
      [
        107,
        'embroidered-cuff-abaya-107',
        'Embroidered Cuff Abaya 107',
        'TT-ABY-107',
        'Occasion',
        'Embroidered',
        '',
        'Mint',
        '#b8d8cb',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 107 from TipTop Abaya House, in Mint. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Mint|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-014-mint-1.jpg',
        false,
        true,
        1070,
        '',
      ],
      [
        108,
        'embroidered-cuff-abaya-108',
        'Embroidered Cuff Abaya 108',
        'TT-ABY-108',
        'Occasion',
        'Embroidered',
        '',
        'Dusty Pink',
        '#c3949a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 108 from TipTop Abaya House, in Dusty Pink. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Dusty Pink|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-014-dusty-pink-1.jpg',
        false,
        true,
        1080,
        '',
      ],
      [
        109,
        'embellished-butterfly-abaya-109',
        'Embellished Butterfly Abaya 109',
        'TT-ABY-109',
        'Occasion',
        'Butterfly',
        '',
        'Charcoal',
        '#3b3b40',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embellished Butterfly Abaya 109 from TipTop Abaya House, in Charcoal. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: Charcoal|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-015-charcoal-1.jpg',
        false,
        true,
        1090,
        '',
      ],
      [
        110,
        'embellished-butterfly-abaya-110',
        'Embellished Butterfly Abaya 110',
        'TT-ABY-110',
        'Occasion',
        'Butterfly',
        '',
        'Plum',
        '#4b2546',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embellished Butterfly Abaya 110 from TipTop Abaya House, in Plum. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: Plum|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-015-plum-1.jpg',
        false,
        true,
        1100,
        '',
      ],
      [
        111,
        'embellished-butterfly-abaya-111',
        'Embellished Butterfly Abaya 111',
        'TT-ABY-111',
        'Occasion',
        'Butterfly',
        '',
        'Sand',
        '#bfa07a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embellished Butterfly Abaya 111 from TipTop Abaya House, in Sand. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: Sand|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-015-sand-1.jpg',
        false,
        true,
        1110,
        '',
      ],
      [
        112,
        'embellished-butterfly-abaya-112',
        'Embellished Butterfly Abaya 112',
        'TT-ABY-112',
        'Occasion',
        'Butterfly',
        '',
        'Silver',
        '#b3b6bd',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embellished Butterfly Abaya 112 from TipTop Abaya House, in Silver. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: Silver|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-015-silver-1.jpg',
        false,
        true,
        1120,
        '',
      ],
      [
        113,
        'embellished-butterfly-abaya-113',
        'Embellished Butterfly Abaya 113',
        'TT-ABY-113',
        'Occasion',
        'Butterfly',
        '',
        'Black',
        '#1a1a1a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embellished Butterfly Abaya 113 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-015-black-1.jpg',
        false,
        true,
        1130,
        '',
      ],
      [
        114,
        'embellished-butterfly-abaya-114',
        'Embellished Butterfly Abaya 114',
        'TT-ABY-114',
        'Occasion',
        'Butterfly',
        '',
        'Silver',
        '#b3b6bd',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embellished Butterfly Abaya 114 from TipTop Abaya House, in Silver. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: Silver|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-015-silver-2.jpg',
        false,
        true,
        1140,
        '',
      ],
      [
        115,
        'embellished-butterfly-abaya-115',
        'Embellished Butterfly Abaya 115',
        'TT-ABY-115',
        'Occasion',
        'Butterfly',
        '',
        'Chocolate',
        '#3d2a24',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embellished Butterfly Abaya 115 from TipTop Abaya House, in Chocolate. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: Chocolate|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-015-chocolate-1.jpg',
        false,
        true,
        1150,
        '',
      ],
      [
        116,
        'embellished-butterfly-abaya-116',
        'Embellished Butterfly Abaya 116',
        'TT-ABY-116',
        'Occasion',
        'Butterfly',
        '',
        'Black',
        '#1a1a1a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embellished Butterfly Abaya 116 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-015-black-2.jpg',
        false,
        true,
        1160,
        '',
      ],
      [
        117,
        'embellished-butterfly-abaya-117',
        'Embellished Butterfly Abaya 117',
        'TT-ABY-117',
        'Occasion',
        'Butterfly',
        '',
        'Emerald',
        '#1d6a52',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embellished Butterfly Abaya 117 from TipTop Abaya House, in Emerald. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: Emerald|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-015-emerald-1.jpg',
        false,
        true,
        1170,
        '',
      ],
      [
        118,
        'embellished-butterfly-abaya-118',
        'Embellished Butterfly Abaya 118',
        'TT-ABY-118',
        'Occasion',
        'Butterfly',
        '',
        'Slate',
        '#5f6f8c',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embellished Butterfly Abaya 118 from TipTop Abaya House, in Slate. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: Slate|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-015-slate-1.jpg',
        false,
        true,
        1180,
        '',
      ],
      [
        119,
        'niqab-set-abaya-119',
        'Niqab Set Abaya 119',
        'TT-ABY-119',
        'Umrah & Prayer',
        'Niqab set',
        '',
        'Slate',
        '#5f6f8c',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Set Abaya 119 from TipTop Abaya House, in Slate. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Slate|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-016-slate-1.jpg',
        false,
        true,
        1190,
        '',
      ],
      [
        120,
        'niqab-set-abaya-120',
        'Niqab Set Abaya 120',
        'TT-ABY-120',
        'Umrah & Prayer',
        'Niqab set',
        '',
        'Black',
        '#1a1a1a',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Set Abaya 120 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-016-black-1.jpg',
        false,
        true,
        1200,
        '',
      ],
      [
        121,
        'niqab-set-abaya-121',
        'Niqab Set Abaya 121',
        'TT-ABY-121',
        'Umrah & Prayer',
        'Niqab set',
        '',
        'Camel',
        '#a9784a',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Set Abaya 121 from TipTop Abaya House, in Camel. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Camel|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-016-camel-1.jpg',
        false,
        true,
        1210,
        '',
      ],
      [
        122,
        'niqab-set-abaya-122',
        'Niqab Set Abaya 122',
        'TT-ABY-122',
        'Umrah & Prayer',
        'Niqab set',
        '',
        'Blush',
        '#e6c3bf',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Set Abaya 122 from TipTop Abaya House, in Blush. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Blush|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-016-blush-1.jpg',
        false,
        true,
        1220,
        '',
      ],
      [
        123,
        'niqab-set-abaya-123',
        'Niqab Set Abaya 123',
        'TT-ABY-123',
        'Umrah & Prayer',
        'Niqab set',
        '',
        'White',
        '#f3f1ec',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Set Abaya 123 from TipTop Abaya House, in White. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: White|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-016-white-1.jpg',
        false,
        true,
        1230,
        '',
      ],
      [
        124,
        'niqab-set-abaya-124',
        'Niqab Set Abaya 124',
        'TT-ABY-124',
        'Umrah & Prayer',
        'Niqab set',
        '',
        'Black',
        '#1a1a1a',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Set Abaya 124 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-016-black-2.jpg',
        false,
        true,
        1240,
        '',
      ],
      [
        125,
        'niqab-set-abaya-125',
        'Niqab Set Abaya 125',
        'TT-ABY-125',
        'Umrah & Prayer',
        'Niqab set',
        '',
        'Dusty Pink',
        '#c3949a',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Set Abaya 125 from TipTop Abaya House, in Dusty Pink. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Dusty Pink|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-016-dusty-pink-1.jpg',
        false,
        true,
        1250,
        '',
      ],
      [
        126,
        'niqab-set-abaya-126',
        'Niqab Set Abaya 126',
        'TT-ABY-126',
        'Umrah & Prayer',
        'Niqab set',
        '',
        'Aubergine',
        '#3d1f3a',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Set Abaya 126 from TipTop Abaya House, in Aubergine. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Aubergine|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-016-aubergine-1.jpg',
        false,
        true,
        1260,
        '',
      ],
      [
        127,
        'everyday-abaya-127',
        'Everyday Abaya 127',
        'TT-ABY-127',
        'Everyday',
        'Classic',
        '',
        'Beige',
        '#cdb99a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Everyday Abaya 127 from TipTop Abaya House, in Beige. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Beige|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-017-beige-1.jpg',
        false,
        true,
        1270,
        '',
      ],
      [
        128,
        'everyday-abaya-128',
        'Everyday Abaya 128',
        'TT-ABY-128',
        'Everyday',
        'Classic',
        '',
        'Sage',
        '#9db39a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Everyday Abaya 128 from TipTop Abaya House, in Sage. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Sage|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-017-sage-1.jpg',
        false,
        true,
        1280,
        '',
      ],
      [
        129,
        'everyday-abaya-129',
        'Everyday Abaya 129',
        'TT-ABY-129',
        'Everyday',
        'Classic',
        '',
        'Dusty Blue',
        '#7a93b4',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Everyday Abaya 129 from TipTop Abaya House, in Dusty Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Dusty Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-017-dusty-blue-1.jpg',
        false,
        true,
        1290,
        '',
      ],
      [
        130,
        'everyday-abaya-130',
        'Everyday Abaya 130',
        'TT-ABY-130',
        'Everyday',
        'Classic',
        '',
        'Maroon',
        '#47121f',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Everyday Abaya 130 from TipTop Abaya House, in Maroon. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Maroon|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-017-maroon-1.jpg',
        false,
        true,
        1300,
        '',
      ],
      [
        131,
        'everyday-abaya-131',
        'Everyday Abaya 131',
        'TT-ABY-131',
        'Everyday',
        'Classic',
        '',
        'Mint',
        '#b8d8cb',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Everyday Abaya 131 from TipTop Abaya House, in Mint. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Mint|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-017-mint-1.jpg',
        false,
        true,
        1310,
        '',
      ],
      [
        132,
        'everyday-abaya-132',
        'Everyday Abaya 132',
        'TT-ABY-132',
        'Everyday',
        'Classic',
        '',
        'Moss',
        '#55693a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Everyday Abaya 132 from TipTop Abaya House, in Moss. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Moss|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-017-moss-1.jpg',
        false,
        true,
        1320,
        '',
      ],
      [
        133,
        'flared-cuff-abaya-133',
        'Flared Cuff Abaya 133',
        'TT-ABY-133',
        'Office',
        'Flared',
        '',
        'Black',
        '#1a1a1a',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Flared Cuff Abaya 133 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Flared|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-018-black-1.jpg',
        false,
        true,
        1330,
        '',
      ],
      [
        134,
        'flared-cuff-abaya-134',
        'Flared Cuff Abaya 134',
        'TT-ABY-134',
        'Office',
        'Flared',
        '',
        'Teal',
        '#1f7b80',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Flared Cuff Abaya 134 from TipTop Abaya House, in Teal. Choose your length by size and see the size guide for measurements.',
        'Style: Flared|Colour: Teal|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-018-teal-1.jpg',
        false,
        true,
        1340,
        '',
      ],
      [
        135,
        'flared-cuff-abaya-135',
        'Flared Cuff Abaya 135',
        'TT-ABY-135',
        'Office',
        'Flared',
        '',
        'Plum',
        '#4b2546',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Flared Cuff Abaya 135 from TipTop Abaya House, in Plum. Choose your length by size and see the size guide for measurements.',
        'Style: Flared|Colour: Plum|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-018-plum-1.jpg',
        false,
        true,
        1350,
        '',
      ],
      [
        136,
        'flared-cuff-abaya-136',
        'Flared Cuff Abaya 136',
        'TT-ABY-136',
        'Office',
        'Flared',
        '',
        'Forest',
        '#233f30',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Flared Cuff Abaya 136 from TipTop Abaya House, in Forest. Choose your length by size and see the size guide for measurements.',
        'Style: Flared|Colour: Forest|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-018-forest-1.jpg',
        false,
        true,
        1360,
        '',
      ],
      [
        137,
        'flared-cuff-abaya-137',
        'Flared Cuff Abaya 137',
        'TT-ABY-137',
        'Office',
        'Flared',
        '',
        'Navy',
        '#1c2748',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Flared Cuff Abaya 137 from TipTop Abaya House, in Navy. Choose your length by size and see the size guide for measurements.',
        'Style: Flared|Colour: Navy|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-018-navy-1.jpg',
        false,
        true,
        1370,
        '',
      ],
      [
        138,
        'flared-cuff-abaya-138',
        'Flared Cuff Abaya 138',
        'TT-ABY-138',
        'Office',
        'Flared',
        '',
        'Aubergine',
        '#3d1f3a',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Flared Cuff Abaya 138 from TipTop Abaya House, in Aubergine. Choose your length by size and see the size guide for measurements.',
        'Style: Flared|Colour: Aubergine|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-018-aubergine-1.jpg',
        false,
        true,
        1380,
        '',
      ],
      [
        139,
        'floral-embroidered-abaya-139',
        'Floral Embroidered Abaya 139',
        'TT-ABY-139',
        'Occasion',
        'Embroidered',
        '',
        'Sage',
        '#9db39a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Floral Embroidered Abaya 139 from TipTop Abaya House, in Sage. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Sage|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-019-sage-1.jpg',
        false,
        true,
        1390,
        '',
      ],
      [
        140,
        'floral-embroidered-abaya-140',
        'Floral Embroidered Abaya 140',
        'TT-ABY-140',
        'Occasion',
        'Embroidered',
        '',
        'Mint',
        '#b8d8cb',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Floral Embroidered Abaya 140 from TipTop Abaya House, in Mint. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Mint|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-019-mint-1.jpg',
        false,
        true,
        1400,
        '',
      ],
      [
        141,
        'floral-embroidered-abaya-141',
        'Floral Embroidered Abaya 141',
        'TT-ABY-141',
        'Occasion',
        'Embroidered',
        '',
        'Dusty Blue',
        '#7a93b4',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Floral Embroidered Abaya 141 from TipTop Abaya House, in Dusty Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Dusty Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-019-dusty-blue-1.jpg',
        false,
        true,
        1410,
        '',
      ],
      [
        142,
        'floral-embroidered-abaya-142',
        'Floral Embroidered Abaya 142',
        'TT-ABY-142',
        'Occasion',
        'Embroidered',
        '',
        'Mauve',
        '#94708d',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Floral Embroidered Abaya 142 from TipTop Abaya House, in Mauve. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Mauve|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-019-mauve-1.jpg',
        false,
        true,
        1420,
        '',
      ],
      [
        143,
        'floral-embroidered-abaya-143',
        'Floral Embroidered Abaya 143',
        'TT-ABY-143',
        'Occasion',
        'Embroidered',
        '',
        'Plum',
        '#4b2546',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Floral Embroidered Abaya 143 from TipTop Abaya House, in Plum. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Plum|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-019-plum-1.jpg',
        false,
        true,
        1430,
        '',
      ],
      [
        144,
        'floral-embroidered-abaya-144',
        'Floral Embroidered Abaya 144',
        'TT-ABY-144',
        'Occasion',
        'Embroidered',
        '',
        'Maroon',
        '#47121f',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Floral Embroidered Abaya 144 from TipTop Abaya House, in Maroon. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Maroon|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-019-maroon-1.jpg',
        false,
        true,
        1440,
        '',
      ],
      [
        145,
        'floral-embroidered-abaya-145',
        'Floral Embroidered Abaya 145',
        'TT-ABY-145',
        'Occasion',
        'Embroidered',
        '',
        'Peach',
        '#f0b595',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Floral Embroidered Abaya 145 from TipTop Abaya House, in Peach. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Peach|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-019-peach-1.jpg',
        false,
        true,
        1450,
        '',
      ],
      [
        146,
        'niqab-cape-abaya-146',
        'Niqab Cape Abaya 146',
        'TT-ABY-146',
        'Occasion',
        'Niqab set',
        '',
        'Maroon',
        '#47121f',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Cape Abaya 146 from TipTop Abaya House, in Maroon. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Maroon|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-020-maroon-1.jpg',
        false,
        true,
        1460,
        '',
      ],
      [
        147,
        'niqab-cape-abaya-147',
        'Niqab Cape Abaya 147',
        'TT-ABY-147',
        'Occasion',
        'Niqab set',
        '',
        'Navy',
        '#1c2748',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Cape Abaya 147 from TipTop Abaya House, in Navy. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Navy|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-020-navy-1.jpg',
        false,
        true,
        1470,
        '',
      ],
      [
        148,
        'niqab-cape-abaya-148',
        'Niqab Cape Abaya 148',
        'TT-ABY-148',
        'Occasion',
        'Niqab set',
        '',
        'Chocolate',
        '#3d2a24',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Cape Abaya 148 from TipTop Abaya House, in Chocolate. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Chocolate|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-020-chocolate-1.jpg',
        false,
        true,
        1480,
        '',
      ],
      [
        149,
        'niqab-cape-abaya-149',
        'Niqab Cape Abaya 149',
        'TT-ABY-149',
        'Occasion',
        'Niqab set',
        '',
        'Grey',
        '#808085',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Cape Abaya 149 from TipTop Abaya House, in Grey. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Grey|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-020-grey-1.jpg',
        false,
        true,
        1490,
        '',
      ],
      [
        150,
        'niqab-cape-abaya-150',
        'Niqab Cape Abaya 150',
        'TT-ABY-150',
        'Occasion',
        'Niqab set',
        '',
        'Plum',
        '#4b2546',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Cape Abaya 150 from TipTop Abaya House, in Plum. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Plum|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-020-plum-1.jpg',
        false,
        true,
        1500,
        '',
      ],
      [
        151,
        'niqab-cape-abaya-151',
        'Niqab Cape Abaya 151',
        'TT-ABY-151',
        'Occasion',
        'Niqab set',
        '',
        'Forest',
        '#233f30',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Cape Abaya 151 from TipTop Abaya House, in Forest. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Forest|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-020-forest-1.jpg',
        false,
        true,
        1510,
        '',
      ],
      [
        152,
        'niqab-cape-abaya-152',
        'Niqab Cape Abaya 152',
        'TT-ABY-152',
        'Occasion',
        'Niqab set',
        '',
        'Grey',
        '#808085',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Cape Abaya 152 from TipTop Abaya House, in Grey. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Grey|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-020-grey-2.jpg',
        false,
        true,
        1520,
        '',
      ],
      [
        153,
        'niqab-cape-abaya-153',
        'Niqab Cape Abaya 153',
        'TT-ABY-153',
        'Occasion',
        'Niqab set',
        '',
        'Royal Blue',
        '#2a4db0',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Cape Abaya 153 from TipTop Abaya House, in Royal Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Royal Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-020-royal-blue-1.jpg',
        false,
        true,
        1530,
        '',
      ],
      [
        154,
        'niqab-cape-abaya-154',
        'Niqab Cape Abaya 154',
        'TT-ABY-154',
        'Occasion',
        'Niqab set',
        '',
        'White',
        '#f3f1ec',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Cape Abaya 154 from TipTop Abaya House, in White. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: White|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-020-white-1.jpg',
        false,
        true,
        1540,
        '',
      ],
      [
        155,
        'niqab-cape-abaya-155',
        'Niqab Cape Abaya 155',
        'TT-ABY-155',
        'Occasion',
        'Niqab set',
        '',
        'Sand',
        '#bfa07a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Cape Abaya 155 from TipTop Abaya House, in Sand. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Sand|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-020-sand-1.jpg',
        false,
        true,
        1550,
        '',
      ],
      [
        156,
        'niqab-cape-abaya-156',
        'Niqab Cape Abaya 156',
        'TT-ABY-156',
        'Occasion',
        'Niqab set',
        '',
        'Emerald',
        '#1d6a52',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Cape Abaya 156 from TipTop Abaya House, in Emerald. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Emerald|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-020-emerald-1.jpg',
        false,
        true,
        1560,
        '',
      ],
      [
        157,
        'niqab-cape-abaya-157',
        'Niqab Cape Abaya 157',
        'TT-ABY-157',
        'Occasion',
        'Niqab set',
        '',
        'Royal Blue',
        '#2a4db0',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Cape Abaya 157 from TipTop Abaya House, in Royal Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Royal Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-020-royal-blue-2.jpg',
        false,
        true,
        1570,
        '',
      ],
      [
        158,
        'niqab-cape-abaya-158',
        'Niqab Cape Abaya 158',
        'TT-ABY-158',
        'Occasion',
        'Niqab set',
        '',
        'Turquoise',
        '#33b1b6',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Cape Abaya 158 from TipTop Abaya House, in Turquoise. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Turquoise|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-020-turquoise-1.jpg',
        false,
        true,
        1580,
        '',
      ],
      [
        159,
        'niqab-cape-abaya-159',
        'Niqab Cape Abaya 159',
        'TT-ABY-159',
        'Occasion',
        'Niqab set',
        '',
        'Maroon',
        '#47121f',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Cape Abaya 159 from TipTop Abaya House, in Maroon. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Maroon|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-020-maroon-2.jpg',
        false,
        true,
        1590,
        '',
      ],
      [
        160,
        'niqab-cape-abaya-160',
        'Niqab Cape Abaya 160',
        'TT-ABY-160',
        'Occasion',
        'Niqab set',
        '',
        'Forest',
        '#233f30',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Cape Abaya 160 from TipTop Abaya House, in Forest. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Forest|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-020-forest-2.jpg',
        false,
        true,
        1600,
        '',
      ],
      [
        161,
        'niqab-cape-abaya-161',
        'Niqab Cape Abaya 161',
        'TT-ABY-161',
        'Occasion',
        'Niqab set',
        '',
        'Chocolate',
        '#3d2a24',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Cape Abaya 161 from TipTop Abaya House, in Chocolate. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Chocolate|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-020-chocolate-2.jpg',
        false,
        true,
        1610,
        '',
      ],
      [
        162,
        'niqab-cape-abaya-162',
        'Niqab Cape Abaya 162',
        'TT-ABY-162',
        'Occasion',
        'Niqab set',
        '',
        'Plum',
        '#4b2546',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Niqab Cape Abaya 162 from TipTop Abaya House, in Plum. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Plum|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-020-plum-2.jpg',
        false,
        true,
        1620,
        '',
      ],
      [
        163,
        'hooded-abaya-163',
        'Hooded Abaya 163',
        'TT-ABY-163',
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
        '',
        'Hooded Abaya 163 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-021-black-1.jpg',
        false,
        true,
        1630,
        '',
      ],
      [
        164,
        'hooded-abaya-164',
        'Hooded Abaya 164',
        'TT-ABY-164',
        'Everyday',
        'Classic',
        '',
        'Sky Blue',
        '#86b4e0',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Hooded Abaya 164 from TipTop Abaya House, in Sky Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Sky Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-021-sky-blue-1.jpg',
        false,
        true,
        1640,
        '',
      ],
      [
        165,
        'hooded-abaya-165',
        'Hooded Abaya 165',
        'TT-ABY-165',
        'Everyday',
        'Classic',
        '',
        'Lilac',
        '#a98fc2',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Hooded Abaya 165 from TipTop Abaya House, in Lilac. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Lilac|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-021-lilac-1.jpg',
        false,
        true,
        1650,
        '',
      ],
      [
        166,
        'hooded-abaya-166',
        'Hooded Abaya 166',
        'TT-ABY-166',
        'Everyday',
        'Classic',
        '',
        'Dusty Pink',
        '#c3949a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Hooded Abaya 166 from TipTop Abaya House, in Dusty Pink. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Dusty Pink|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-021-dusty-pink-1.jpg',
        false,
        true,
        1660,
        '',
      ],
      [
        167,
        'hooded-abaya-167',
        'Hooded Abaya 167',
        'TT-ABY-167',
        'Everyday',
        'Classic',
        '',
        'Burgundy',
        '#6c1527',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Hooded Abaya 167 from TipTop Abaya House, in Burgundy. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Burgundy|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-021-burgundy-1.jpg',
        false,
        true,
        1670,
        '',
      ],
      [
        168,
        'hooded-abaya-168',
        'Hooded Abaya 168',
        'TT-ABY-168',
        'Everyday',
        'Classic',
        '',
        'Navy',
        '#1c2748',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Hooded Abaya 168 from TipTop Abaya House, in Navy. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Navy|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-021-navy-1.jpg',
        false,
        true,
        1680,
        '',
      ],
      [
        169,
        'hooded-abaya-169',
        'Hooded Abaya 169',
        'TT-ABY-169',
        'Everyday',
        'Classic',
        '',
        'Mint',
        '#b8d8cb',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Hooded Abaya 169 from TipTop Abaya House, in Mint. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Mint|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-021-mint-1.jpg',
        false,
        true,
        1690,
        '',
      ],
      [
        170,
        'hooded-abaya-170',
        'Hooded Abaya 170',
        'TT-ABY-170',
        'Everyday',
        'Classic',
        '',
        'Aubergine',
        '#3d1f3a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Hooded Abaya 170 from TipTop Abaya House, in Aubergine. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Aubergine|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-021-aubergine-1.jpg',
        false,
        true,
        1700,
        '',
      ],
      [
        171,
        'contrast-cuff-abaya-171',
        'Contrast Cuff Abaya 171',
        'TT-ABY-171',
        'Everyday',
        'Classic',
        '',
        'Rust',
        '#a14b2d',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Contrast Cuff Abaya 171 from TipTop Abaya House, in Rust. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Rust|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-022-rust-1.jpg',
        false,
        true,
        1710,
        '',
      ],
      [
        172,
        'contrast-cuff-abaya-172',
        'Contrast Cuff Abaya 172',
        'TT-ABY-172',
        'Everyday',
        'Classic',
        '',
        'Camel',
        '#a9784a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Contrast Cuff Abaya 172 from TipTop Abaya House, in Camel. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Camel|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-022-camel-1.jpg',
        false,
        true,
        1720,
        '',
      ],
      [
        173,
        'contrast-cuff-abaya-173',
        'Contrast Cuff Abaya 173',
        'TT-ABY-173',
        'Everyday',
        'Classic',
        '',
        'Emerald',
        '#1d6a52',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Contrast Cuff Abaya 173 from TipTop Abaya House, in Emerald. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Emerald|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-022-emerald-1.jpg',
        false,
        true,
        1730,
        '',
      ],
      [
        174,
        'contrast-cuff-abaya-174',
        'Contrast Cuff Abaya 174',
        'TT-ABY-174',
        'Everyday',
        'Classic',
        '',
        'Olive',
        '#6c6a30',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Contrast Cuff Abaya 174 from TipTop Abaya House, in Olive. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Olive|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-022-olive-1.jpg',
        false,
        true,
        1740,
        '',
      ],
      [
        175,
        'contrast-cuff-abaya-175',
        'Contrast Cuff Abaya 175',
        'TT-ABY-175',
        'Everyday',
        'Classic',
        '',
        'Ivory',
        '#e8dfcd',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Contrast Cuff Abaya 175 from TipTop Abaya House, in Ivory. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Ivory|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-022-ivory-1.jpg',
        false,
        true,
        1750,
        '',
      ],
      [
        176,
        'contrast-cuff-abaya-176',
        'Contrast Cuff Abaya 176',
        'TT-ABY-176',
        'Everyday',
        'Classic',
        '',
        'Burgundy',
        '#6c1527',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Contrast Cuff Abaya 176 from TipTop Abaya House, in Burgundy. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Burgundy|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-022-burgundy-1.jpg',
        false,
        true,
        1760,
        '',
      ],
      [
        177,
        'contrast-cuff-abaya-177',
        'Contrast Cuff Abaya 177',
        'TT-ABY-177',
        'Everyday',
        'Classic',
        '',
        'Moss',
        '#55693a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Contrast Cuff Abaya 177 from TipTop Abaya House, in Moss. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Moss|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-022-moss-1.jpg',
        false,
        true,
        1770,
        '',
      ],
      [
        178,
        'contrast-cuff-abaya-178',
        'Contrast Cuff Abaya 178',
        'TT-ABY-178',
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
        '',
        'Contrast Cuff Abaya 178 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-022-black-1.jpg',
        false,
        true,
        1780,
        '',
      ],
      [
        179,
        'contrast-cuff-abaya-179',
        'Contrast Cuff Abaya 179',
        'TT-ABY-179',
        'Everyday',
        'Classic',
        '',
        'Plum',
        '#4b2546',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Contrast Cuff Abaya 179 from TipTop Abaya House, in Plum. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Plum|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-022-plum-1.jpg',
        false,
        true,
        1790,
        '',
      ],
      [
        180,
        'embroidered-cuff-abaya-180',
        'Embroidered Cuff Abaya 180',
        'TT-ABY-180',
        'Occasion',
        'Embroidered',
        '',
        'Plum',
        '#4b2546',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 180 from TipTop Abaya House, in Plum. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Plum|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-023-plum-1.jpg',
        false,
        true,
        1800,
        '',
      ],
      [
        181,
        'embroidered-cuff-abaya-181',
        'Embroidered Cuff Abaya 181',
        'TT-ABY-181',
        'Occasion',
        'Embroidered',
        '',
        'Blush',
        '#e6c3bf',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 181 from TipTop Abaya House, in Blush. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Blush|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-023-blush-1.jpg',
        false,
        true,
        1810,
        '',
      ],
      [
        182,
        'embroidered-cuff-abaya-182',
        'Embroidered Cuff Abaya 182',
        'TT-ABY-182',
        'Occasion',
        'Embroidered',
        '',
        'Powder Blue',
        '#b9cfe3',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 182 from TipTop Abaya House, in Powder Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Powder Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-023-powder-blue-1.jpg',
        false,
        true,
        1820,
        '',
      ],
      [
        183,
        'embroidered-cuff-abaya-183',
        'Embroidered Cuff Abaya 183',
        'TT-ABY-183',
        'Occasion',
        'Embroidered',
        '',
        'Mauve',
        '#94708d',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 183 from TipTop Abaya House, in Mauve. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Mauve|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-023-mauve-1.jpg',
        false,
        true,
        1830,
        '',
      ],
      [
        184,
        'embroidered-cuff-abaya-184',
        'Embroidered Cuff Abaya 184',
        'TT-ABY-184',
        'Occasion',
        'Embroidered',
        '',
        'Rose',
        '#d98b9d',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 184 from TipTop Abaya House, in Rose. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Rose|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-023-rose-1.jpg',
        false,
        true,
        1840,
        '',
      ],
      [
        185,
        'embroidered-cuff-abaya-185',
        'Embroidered Cuff Abaya 185',
        'TT-ABY-185',
        'Occasion',
        'Embroidered',
        '',
        'Dusty Blue',
        '#7a93b4',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 185 from TipTop Abaya House, in Dusty Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Dusty Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-023-dusty-blue-1.jpg',
        false,
        true,
        1850,
        '',
      ],
      [
        186,
        'embroidered-cuff-abaya-186',
        'Embroidered Cuff Abaya 186',
        'TT-ABY-186',
        'Occasion',
        'Embroidered',
        '',
        'Aubergine',
        '#3d1f3a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 186 from TipTop Abaya House, in Aubergine. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Aubergine|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-023-aubergine-1.jpg',
        false,
        true,
        1860,
        '',
      ],
      [
        187,
        'embroidered-cuff-abaya-187',
        'Embroidered Cuff Abaya 187',
        'TT-ABY-187',
        'Occasion',
        'Embroidered',
        '',
        'Sand',
        '#bfa07a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 187 from TipTop Abaya House, in Sand. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Sand|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-023-sand-1.jpg',
        false,
        true,
        1870,
        '',
      ],
      [
        188,
        'embroidered-cuff-abaya-188',
        'Embroidered Cuff Abaya 188',
        'TT-ABY-188',
        'Occasion',
        'Embroidered',
        '',
        'Maroon',
        '#47121f',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 188 from TipTop Abaya House, in Maroon. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Maroon|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-023-maroon-1.jpg',
        false,
        true,
        1880,
        '',
      ],
      [
        189,
        'embroidered-cuff-abaya-189',
        'Embroidered Cuff Abaya 189',
        'TT-ABY-189',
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
        '',
        'Embroidered Cuff Abaya 189 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-023-black-1.jpg',
        false,
        true,
        1890,
        '',
      ],
      [
        190,
        'butterfly-abaya-190',
        'Butterfly Abaya 190',
        'TT-ABY-190',
        'Everyday',
        'Butterfly',
        '',
        'Slate',
        '#5f6f8c',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Butterfly Abaya 190 from TipTop Abaya House, in Slate. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: Slate|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-024-slate-1.jpg',
        false,
        true,
        1900,
        '',
      ],
      [
        191,
        'butterfly-abaya-191',
        'Butterfly Abaya 191',
        'TT-ABY-191',
        'Everyday',
        'Butterfly',
        '',
        'Black',
        '#1a1a1a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Butterfly Abaya 191 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-024-black-1.jpg',
        false,
        true,
        1910,
        '',
      ],
      [
        192,
        'butterfly-abaya-192',
        'Butterfly Abaya 192',
        'TT-ABY-192',
        'Everyday',
        'Butterfly',
        '',
        'Sand',
        '#bfa07a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Butterfly Abaya 192 from TipTop Abaya House, in Sand. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: Sand|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-024-sand-1.jpg',
        false,
        true,
        1920,
        '',
      ],
      [
        193,
        'butterfly-abaya-193',
        'Butterfly Abaya 193',
        'TT-ABY-193',
        'Everyday',
        'Butterfly',
        '',
        'Chocolate',
        '#3d2a24',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Butterfly Abaya 193 from TipTop Abaya House, in Chocolate. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: Chocolate|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-024-chocolate-1.jpg',
        false,
        true,
        1930,
        '',
      ],
      [
        194,
        'butterfly-abaya-194',
        'Butterfly Abaya 194',
        'TT-ABY-194',
        'Everyday',
        'Butterfly',
        '',
        'Aubergine',
        '#3d1f3a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Butterfly Abaya 194 from TipTop Abaya House, in Aubergine. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: Aubergine|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-024-aubergine-1.jpg',
        false,
        true,
        1940,
        '',
      ],
      [
        195,
        'butterfly-abaya-195',
        'Butterfly Abaya 195',
        'TT-ABY-195',
        'Everyday',
        'Butterfly',
        '',
        'Camel',
        '#a9784a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Butterfly Abaya 195 from TipTop Abaya House, in Camel. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: Camel|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-024-camel-1.jpg',
        false,
        true,
        1950,
        '',
      ],
      [
        196,
        'butterfly-abaya-196',
        'Butterfly Abaya 196',
        'TT-ABY-196',
        'Everyday',
        'Butterfly',
        '',
        'Sage',
        '#9db39a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Butterfly Abaya 196 from TipTop Abaya House, in Sage. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: Sage|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-024-sage-1.jpg',
        false,
        true,
        1960,
        '',
      ],
      [
        197,
        'butterfly-abaya-197',
        'Butterfly Abaya 197',
        'TT-ABY-197',
        'Everyday',
        'Butterfly',
        '',
        'Salmon',
        '#e8846f',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Butterfly Abaya 197 from TipTop Abaya House, in Salmon. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: Salmon|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-024-salmon-1.jpg',
        false,
        true,
        1970,
        '',
      ],
      [
        198,
        'butterfly-abaya-198',
        'Butterfly Abaya 198',
        'TT-ABY-198',
        'Everyday',
        'Butterfly',
        '',
        'Maroon',
        '#47121f',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Butterfly Abaya 198 from TipTop Abaya House, in Maroon. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: Maroon|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-024-maroon-1.jpg',
        false,
        true,
        1980,
        '',
      ],
      [
        199,
        'butterfly-abaya-199',
        'Butterfly Abaya 199',
        'TT-ABY-199',
        'Everyday',
        'Butterfly',
        '',
        'White',
        '#f3f1ec',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Butterfly Abaya 199 from TipTop Abaya House, in White. Choose your length by size and see the size guide for measurements.',
        'Style: Butterfly|Colour: White|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-024-white-1.jpg',
        false,
        true,
        1990,
        '',
      ],
      [
        200,
        'embroidered-front-abaya-200',
        'Embroidered Front Abaya 200',
        'TT-ABY-200',
        'Occasion',
        'Embroidered',
        '',
        'Magenta',
        '#a3226f',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Front Abaya 200 from TipTop Abaya House, in Magenta. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Magenta|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-025-magenta-1.jpg',
        false,
        true,
        2000,
        '',
      ],
      [
        201,
        'embroidered-front-abaya-201',
        'Embroidered Front Abaya 201',
        'TT-ABY-201',
        'Occasion',
        'Embroidered',
        '',
        'Sand',
        '#bfa07a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Front Abaya 201 from TipTop Abaya House, in Sand. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Sand|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-025-sand-1.jpg',
        false,
        true,
        2010,
        '',
      ],
      [
        202,
        'embroidered-front-abaya-202',
        'Embroidered Front Abaya 202',
        'TT-ABY-202',
        'Occasion',
        'Embroidered',
        '',
        'Sage',
        '#9db39a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Front Abaya 202 from TipTop Abaya House, in Sage. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Sage|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-025-sage-1.jpg',
        false,
        true,
        2020,
        '',
      ],
      [
        203,
        'embroidered-front-abaya-203',
        'Embroidered Front Abaya 203',
        'TT-ABY-203',
        'Occasion',
        'Embroidered',
        '',
        'Indigo',
        '#3b3a8a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Front Abaya 203 from TipTop Abaya House, in Indigo. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Indigo|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-025-indigo-1.jpg',
        false,
        true,
        2030,
        '',
      ],
      [
        204,
        'embroidered-front-abaya-204',
        'Embroidered Front Abaya 204',
        'TT-ABY-204',
        'Occasion',
        'Embroidered',
        '',
        'Peach',
        '#f0b595',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Front Abaya 204 from TipTop Abaya House, in Peach. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Peach|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-025-peach-1.jpg',
        false,
        true,
        2040,
        '',
      ],
      [
        205,
        'embroidered-front-abaya-205',
        'Embroidered Front Abaya 205',
        'TT-ABY-205',
        'Occasion',
        'Embroidered',
        '',
        'White',
        '#f3f1ec',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Front Abaya 205 from TipTop Abaya House, in White. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: White|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-025-white-1.jpg',
        false,
        true,
        2050,
        '',
      ],
      [
        206,
        'embroidered-front-abaya-206',
        'Embroidered Front Abaya 206',
        'TT-ABY-206',
        'Occasion',
        'Embroidered',
        '',
        'Grey',
        '#808085',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Front Abaya 206 from TipTop Abaya House, in Grey. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Grey|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-025-grey-1.jpg',
        false,
        true,
        2060,
        '',
      ],
      [
        207,
        'embroidered-front-abaya-207',
        'Embroidered Front Abaya 207',
        'TT-ABY-207',
        'Occasion',
        'Embroidered',
        '',
        'Emerald',
        '#1d6a52',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Front Abaya 207 from TipTop Abaya House, in Emerald. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Emerald|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-025-emerald-1.jpg',
        false,
        true,
        2070,
        '',
      ],
      [
        208,
        'embroidered-front-abaya-208',
        'Embroidered Front Abaya 208',
        'TT-ABY-208',
        'Occasion',
        'Embroidered',
        '',
        'Beige',
        '#cdb99a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Front Abaya 208 from TipTop Abaya House, in Beige. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Beige|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-025-beige-1.jpg',
        false,
        true,
        2080,
        '',
      ],
      [
        209,
        'embroidered-front-abaya-209',
        'Embroidered Front Abaya 209',
        'TT-ABY-209',
        'Occasion',
        'Embroidered',
        '',
        'Mint',
        '#b8d8cb',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Front Abaya 209 from TipTop Abaya House, in Mint. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Mint|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-025-mint-1.jpg',
        false,
        true,
        2090,
        '',
      ],
      [
        210,
        'embroidered-front-abaya-210',
        'Embroidered Front Abaya 210',
        'TT-ABY-210',
        'Occasion',
        'Embroidered',
        '',
        'Powder Blue',
        '#b9cfe3',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Front Abaya 210 from TipTop Abaya House, in Powder Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Powder Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-025-powder-blue-1.jpg',
        false,
        true,
        2100,
        '',
      ],
      [
        211,
        'embroidered-front-abaya-211',
        'Embroidered Front Abaya 211',
        'TT-ABY-211',
        'Occasion',
        'Embroidered',
        '',
        'Mint',
        '#b8d8cb',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Front Abaya 211 from TipTop Abaya House, in Mint. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Mint|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-025-mint-2.jpg',
        false,
        true,
        2110,
        '',
      ],
      [
        212,
        'embroidered-front-abaya-212',
        'Embroidered Front Abaya 212',
        'TT-ABY-212',
        'Occasion',
        'Embroidered',
        '',
        'Maroon',
        '#47121f',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Front Abaya 212 from TipTop Abaya House, in Maroon. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Maroon|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-025-maroon-1.jpg',
        false,
        true,
        2120,
        '',
      ],
      [
        213,
        'embroidered-front-abaya-213',
        'Embroidered Front Abaya 213',
        'TT-ABY-213',
        'Occasion',
        'Embroidered',
        '',
        'Sage',
        '#9db39a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Front Abaya 213 from TipTop Abaya House, in Sage. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Sage|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-025-sage-2.jpg',
        false,
        true,
        2130,
        '',
      ],
      [
        214,
        'contrast-cuff-abaya-214',
        'Contrast Cuff Abaya 214',
        'TT-ABY-214',
        'Office',
        'Classic',
        '',
        'Dusty Pink',
        '#c3949a',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Contrast Cuff Abaya 214 from TipTop Abaya House, in Dusty Pink. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Dusty Pink|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-026-dusty-pink-1.jpg',
        false,
        true,
        2140,
        '',
      ],
      [
        215,
        'contrast-cuff-abaya-215',
        'Contrast Cuff Abaya 215',
        'TT-ABY-215',
        'Office',
        'Classic',
        '',
        'Mauve',
        '#94708d',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Contrast Cuff Abaya 215 from TipTop Abaya House, in Mauve. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Mauve|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-026-mauve-1.jpg',
        false,
        true,
        2150,
        '',
      ],
      [
        216,
        'contrast-cuff-abaya-216',
        'Contrast Cuff Abaya 216',
        'TT-ABY-216',
        'Office',
        'Classic',
        '',
        'Dusty Blue',
        '#7a93b4',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Contrast Cuff Abaya 216 from TipTop Abaya House, in Dusty Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Dusty Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-026-dusty-blue-1.jpg',
        false,
        true,
        2160,
        '',
      ],
      [
        217,
        'contrast-cuff-abaya-217',
        'Contrast Cuff Abaya 217',
        'TT-ABY-217',
        'Office',
        'Classic',
        '',
        'Maroon',
        '#47121f',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Contrast Cuff Abaya 217 from TipTop Abaya House, in Maroon. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Maroon|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-026-maroon-1.jpg',
        false,
        true,
        2170,
        '',
      ],
      [
        218,
        'contrast-cuff-abaya-218',
        'Contrast Cuff Abaya 218',
        'TT-ABY-218',
        'Office',
        'Classic',
        '',
        'Navy',
        '#1c2748',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Contrast Cuff Abaya 218 from TipTop Abaya House, in Navy. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Navy|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-026-navy-1.jpg',
        false,
        true,
        2180,
        '',
      ],
      [
        219,
        'contrast-cuff-abaya-219',
        'Contrast Cuff Abaya 219',
        'TT-ABY-219',
        'Office',
        'Classic',
        '',
        'Beige',
        '#cdb99a',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Contrast Cuff Abaya 219 from TipTop Abaya House, in Beige. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Beige|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-026-beige-1.jpg',
        false,
        true,
        2190,
        '',
      ],
      [
        220,
        'contrast-cuff-abaya-220',
        'Contrast Cuff Abaya 220',
        'TT-ABY-220',
        'Office',
        'Classic',
        '',
        'Forest',
        '#233f30',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Contrast Cuff Abaya 220 from TipTop Abaya House, in Forest. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Forest|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-026-forest-1.jpg',
        false,
        true,
        2200,
        '',
      ],
      [
        221,
        'contrast-cuff-abaya-221',
        'Contrast Cuff Abaya 221',
        'TT-ABY-221',
        'Office',
        'Classic',
        '',
        'Lilac',
        '#a98fc2',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Contrast Cuff Abaya 221 from TipTop Abaya House, in Lilac. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Lilac|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-026-lilac-1.jpg',
        false,
        true,
        2210,
        '',
      ],
      [
        222,
        'embroidered-cuff-abaya-222',
        'Embroidered Cuff Abaya 222',
        'TT-ABY-222',
        'Everyday',
        'Embroidered',
        '',
        'Mauve',
        '#94708d',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 222 from TipTop Abaya House, in Mauve. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Mauve|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-027-mauve-1.jpg',
        false,
        true,
        2220,
        '',
      ],
      [
        223,
        'embroidered-cuff-abaya-223',
        'Embroidered Cuff Abaya 223',
        'TT-ABY-223',
        'Everyday',
        'Embroidered',
        '',
        'Blush',
        '#e6c3bf',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 223 from TipTop Abaya House, in Blush. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Blush|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-027-blush-1.jpg',
        false,
        true,
        2230,
        '',
      ],
      [
        224,
        'embroidered-cuff-abaya-224',
        'Embroidered Cuff Abaya 224',
        'TT-ABY-224',
        'Everyday',
        'Embroidered',
        '',
        'Indigo',
        '#3b3a8a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 224 from TipTop Abaya House, in Indigo. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Indigo|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-027-indigo-1.jpg',
        false,
        true,
        2240,
        '',
      ],
      [
        225,
        'embroidered-cuff-abaya-225',
        'Embroidered Cuff Abaya 225',
        'TT-ABY-225',
        'Everyday',
        'Embroidered',
        '',
        'Forest',
        '#233f30',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 225 from TipTop Abaya House, in Forest. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Forest|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-027-forest-1.jpg',
        false,
        true,
        2250,
        '',
      ],
      [
        226,
        'embroidered-cuff-abaya-226',
        'Embroidered Cuff Abaya 226',
        'TT-ABY-226',
        'Everyday',
        'Embroidered',
        '',
        'Pistachio',
        '#a8c98a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 226 from TipTop Abaya House, in Pistachio. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Pistachio|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-027-pistachio-1.jpg',
        false,
        true,
        2260,
        '',
      ],
      [
        227,
        'embroidered-cuff-abaya-227',
        'Embroidered Cuff Abaya 227',
        'TT-ABY-227',
        'Everyday',
        'Embroidered',
        '',
        'Mauve',
        '#94708d',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 227 from TipTop Abaya House, in Mauve. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Mauve|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-028-mauve-1.jpg',
        false,
        true,
        2270,
        '',
      ],
      [
        228,
        'embroidered-cuff-abaya-228',
        'Embroidered Cuff Abaya 228',
        'TT-ABY-228',
        'Everyday',
        'Embroidered',
        '',
        'Sky Blue',
        '#86b4e0',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 228 from TipTop Abaya House, in Sky Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Sky Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-028-sky-blue-1.jpg',
        false,
        true,
        2280,
        '',
      ],
      [
        229,
        'embroidered-cuff-abaya-229',
        'Embroidered Cuff Abaya 229',
        'TT-ABY-229',
        'Everyday',
        'Embroidered',
        '',
        'Sage',
        '#9db39a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 229 from TipTop Abaya House, in Sage. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Sage|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-028-sage-1.jpg',
        false,
        true,
        2290,
        '',
      ],
      [
        230,
        'embroidered-cuff-abaya-230',
        'Embroidered Cuff Abaya 230',
        'TT-ABY-230',
        'Everyday',
        'Embroidered',
        '',
        'Black',
        '#1a1a1a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 230 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-028-black-1.jpg',
        false,
        true,
        2300,
        '',
      ],
      [
        231,
        'embroidered-cuff-abaya-231',
        'Embroidered Cuff Abaya 231',
        'TT-ABY-231',
        'Everyday',
        'Embroidered',
        '',
        'Red',
        '#b4222e',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 231 from TipTop Abaya House, in Red. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Red|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-028-red-1.jpg',
        false,
        true,
        2310,
        '',
      ],
      [
        232,
        'embroidered-cuff-abaya-232',
        'Embroidered Cuff Abaya 232',
        'TT-ABY-232',
        'Everyday',
        'Embroidered',
        '',
        'Magenta',
        '#a3226f',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 232 from TipTop Abaya House, in Magenta. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Magenta|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-028-magenta-1.jpg',
        false,
        true,
        2320,
        '',
      ],
      [
        233,
        'embroidered-cuff-abaya-233',
        'Embroidered Cuff Abaya 233',
        'TT-ABY-233',
        'Everyday',
        'Embroidered',
        '',
        'Beige',
        '#cdb99a',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 233 from TipTop Abaya House, in Beige. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Beige|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-028-beige-1.jpg',
        false,
        true,
        2330,
        '',
      ],
      [
        234,
        'embroidered-cuff-abaya-234',
        'Embroidered Cuff Abaya 234',
        'TT-ABY-234',
        'Everyday',
        'Embroidered',
        '',
        'Plum',
        '#4b2546',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Cuff Abaya 234 from TipTop Abaya House, in Plum. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Plum|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-028-plum-1.jpg',
        false,
        true,
        2340,
        '',
      ],
      [
        235,
        'prayer-set-abaya-235',
        'Prayer Set Abaya 235',
        'TT-ABY-235',
        'Umrah & Prayer',
        'Prayer set',
        '',
        'Black',
        '#1a1a1a',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Prayer Set Abaya 235 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Prayer set|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-029-black-1.jpg',
        false,
        true,
        2350,
        '',
      ],
      [
        236,
        'prayer-set-abaya-236',
        'Prayer Set Abaya 236',
        'TT-ABY-236',
        'Umrah & Prayer',
        'Prayer set',
        '',
        'Brown',
        '#6b4a3a',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Prayer Set Abaya 236 from TipTop Abaya House, in Brown. Choose your length by size and see the size guide for measurements.',
        'Style: Prayer set|Colour: Brown|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-029-brown-1.jpg',
        false,
        true,
        2360,
        '',
      ],
      [
        237,
        'prayer-set-abaya-237',
        'Prayer Set Abaya 237',
        'TT-ABY-237',
        'Umrah & Prayer',
        'Prayer set',
        '',
        'Emerald',
        '#1d6a52',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Prayer Set Abaya 237 from TipTop Abaya House, in Emerald. Choose your length by size and see the size guide for measurements.',
        'Style: Prayer set|Colour: Emerald|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-029-emerald-1.jpg',
        false,
        true,
        2370,
        '',
      ],
      [
        238,
        'prayer-set-abaya-238',
        'Prayer Set Abaya 238',
        'TT-ABY-238',
        'Umrah & Prayer',
        'Prayer set',
        '',
        'Burgundy',
        '#6c1527',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Prayer Set Abaya 238 from TipTop Abaya House, in Burgundy. Choose your length by size and see the size guide for measurements.',
        'Style: Prayer set|Colour: Burgundy|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-029-burgundy-1.jpg',
        false,
        true,
        2380,
        '',
      ],
      [
        239,
        'prayer-set-abaya-239',
        'Prayer Set Abaya 239',
        'TT-ABY-239',
        'Umrah & Prayer',
        'Prayer set',
        '',
        'Navy',
        '#1c2748',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Prayer Set Abaya 239 from TipTop Abaya House, in Navy. Choose your length by size and see the size guide for measurements.',
        'Style: Prayer set|Colour: Navy|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-029-navy-1.jpg',
        false,
        true,
        2390,
        '',
      ],
      [
        240,
        'prayer-set-abaya-240',
        'Prayer Set Abaya 240',
        'TT-ABY-240',
        'Umrah & Prayer',
        'Prayer set',
        '',
        'Teal',
        '#1f7b80',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Prayer Set Abaya 240 from TipTop Abaya House, in Teal. Choose your length by size and see the size guide for measurements.',
        'Style: Prayer set|Colour: Teal|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-029-teal-1.jpg',
        false,
        true,
        2400,
        '',
      ],
      [
        241,
        'button-front-abaya-241',
        'Button-Front Abaya 241',
        'TT-ABY-241',
        'Office',
        'Button-front',
        '',
        'Beige',
        '#cdb99a',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Button-Front Abaya 241 from TipTop Abaya House, in Beige. Choose your length by size and see the size guide for measurements.',
        'Style: Button-front|Colour: Beige|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-030-beige-1.jpg',
        false,
        true,
        2410,
        '',
      ],
      [
        242,
        'button-front-abaya-242',
        'Button-Front Abaya 242',
        'TT-ABY-242',
        'Office',
        'Button-front',
        '',
        'Dusty Pink',
        '#c3949a',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Button-Front Abaya 242 from TipTop Abaya House, in Dusty Pink. Choose your length by size and see the size guide for measurements.',
        'Style: Button-front|Colour: Dusty Pink|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-030-dusty-pink-1.jpg',
        false,
        true,
        2420,
        '',
      ],
      [
        243,
        'button-front-abaya-243',
        'Button-Front Abaya 243',
        'TT-ABY-243',
        'Office',
        'Button-front',
        '',
        'Mauve',
        '#94708d',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Button-Front Abaya 243 from TipTop Abaya House, in Mauve. Choose your length by size and see the size guide for measurements.',
        'Style: Button-front|Colour: Mauve|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-030-mauve-1.jpg',
        false,
        true,
        2430,
        '',
      ],
      [
        244,
        'button-front-abaya-244',
        'Button-Front Abaya 244',
        'TT-ABY-244',
        'Office',
        'Button-front',
        '',
        'Maroon',
        '#47121f',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Button-Front Abaya 244 from TipTop Abaya House, in Maroon. Choose your length by size and see the size guide for measurements.',
        'Style: Button-front|Colour: Maroon|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-030-maroon-1.jpg',
        false,
        true,
        2440,
        '',
      ],
      [
        245,
        'button-front-abaya-245',
        'Button-Front Abaya 245',
        'TT-ABY-245',
        'Office',
        'Button-front',
        '',
        'Plum',
        '#4b2546',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Button-Front Abaya 245 from TipTop Abaya House, in Plum. Choose your length by size and see the size guide for measurements.',
        'Style: Button-front|Colour: Plum|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-030-plum-1.jpg',
        false,
        true,
        2450,
        '',
      ],
      [
        246,
        'button-front-abaya-246',
        'Button-Front Abaya 246',
        'TT-ABY-246',
        'Office',
        'Button-front',
        '',
        'Dusty Blue',
        '#7a93b4',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Button-Front Abaya 246 from TipTop Abaya House, in Dusty Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Button-front|Colour: Dusty Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-030-dusty-blue-1.jpg',
        false,
        true,
        2460,
        '',
      ],
      [
        247,
        'button-front-abaya-247',
        'Button-Front Abaya 247',
        'TT-ABY-247',
        'Office',
        'Button-front',
        '',
        'Royal Blue',
        '#2a4db0',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Button-Front Abaya 247 from TipTop Abaya House, in Royal Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Button-front|Colour: Royal Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-030-royal-blue-1.jpg',
        false,
        true,
        2470,
        '',
      ],
      [
        248,
        'button-front-abaya-248',
        'Button-Front Abaya 248',
        'TT-ABY-248',
        'Office',
        'Button-front',
        '',
        'Black',
        '#1a1a1a',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Button-Front Abaya 248 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Button-front|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-030-black-1.jpg',
        false,
        true,
        2480,
        '',
      ],
      [
        249,
        'scarf-abaya-249',
        'Scarf Abaya 249',
        'TT-ABY-249',
        'Everyday',
        'Classic',
        '',
        'Olive',
        '#6c6a30',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Scarf Abaya 249 from TipTop Abaya House, in Olive. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Olive|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-031-olive-1.jpg',
        false,
        true,
        2490,
        '',
      ],
      [
        250,
        'scarf-abaya-250',
        'Scarf Abaya 250',
        'TT-ABY-250',
        'Everyday',
        'Classic',
        '',
        'Purple',
        '#6e3b8e',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Scarf Abaya 250 from TipTop Abaya House, in Purple. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Purple|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-031-purple-1.jpg',
        false,
        true,
        2500,
        '',
      ],
      [
        251,
        'scarf-abaya-251',
        'Scarf Abaya 251',
        'TT-ABY-251',
        'Everyday',
        'Classic',
        '',
        'Mustard',
        '#c8962b',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Scarf Abaya 251 from TipTop Abaya House, in Mustard. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Mustard|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-031-mustard-1.jpg',
        false,
        true,
        2510,
        '',
      ],
      [
        252,
        'scarf-abaya-252',
        'Scarf Abaya 252',
        'TT-ABY-252',
        'Everyday',
        'Classic',
        '',
        'Caramel',
        '#b8732d',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Scarf Abaya 252 from TipTop Abaya House, in Caramel. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Caramel|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-031-caramel-1.jpg',
        false,
        true,
        2520,
        '',
      ],
      [
        253,
        'scarf-abaya-253',
        'Scarf Abaya 253',
        'TT-ABY-253',
        'Everyday',
        'Classic',
        '',
        'Teal',
        '#1f7b80',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Scarf Abaya 253 from TipTop Abaya House, in Teal. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Teal|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-031-teal-1.jpg',
        false,
        true,
        2530,
        '',
      ],
      [
        254,
        'scarf-abaya-254',
        'Scarf Abaya 254',
        'TT-ABY-254',
        'Everyday',
        'Classic',
        '',
        'Khaki',
        '#a39463',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Scarf Abaya 254 from TipTop Abaya House, in Khaki. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Khaki|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-031-khaki-1.jpg',
        false,
        true,
        2540,
        '',
      ],
      [
        255,
        'scarf-abaya-255',
        'Scarf Abaya 255',
        'TT-ABY-255',
        'Everyday',
        'Classic',
        '',
        'Mauve',
        '#94708d',
        '52,54,56,58',
        5490,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Scarf Abaya 255 from TipTop Abaya House, in Mauve. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Mauve|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-031-mauve-1.jpg',
        false,
        true,
        2550,
        '',
      ],
      [
        256,
        'embroidered-abaya-256',
        'Embroidered Abaya 256',
        'TT-ABY-256',
        'Occasion',
        'Embroidered',
        '',
        'Mauve',
        '#94708d',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Abaya 256 from TipTop Abaya House, in Mauve. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Mauve|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-032-mauve-1.jpg',
        false,
        true,
        2560,
        '',
      ],
      [
        257,
        'embroidered-abaya-257',
        'Embroidered Abaya 257',
        'TT-ABY-257',
        'Occasion',
        'Embroidered',
        '',
        'Aubergine',
        '#3d1f3a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Abaya 257 from TipTop Abaya House, in Aubergine. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Aubergine|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-032-aubergine-1.jpg',
        false,
        true,
        2570,
        '',
      ],
      [
        258,
        'embroidered-abaya-258',
        'Embroidered Abaya 258',
        'TT-ABY-258',
        'Occasion',
        'Embroidered',
        '',
        'Peach',
        '#f0b595',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Abaya 258 from TipTop Abaya House, in Peach. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Peach|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-032-peach-1.jpg',
        false,
        true,
        2580,
        '',
      ],
      [
        259,
        'embroidered-abaya-259',
        'Embroidered Abaya 259',
        'TT-ABY-259',
        'Occasion',
        'Embroidered',
        '',
        'Blush',
        '#e6c3bf',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Abaya 259 from TipTop Abaya House, in Blush. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Blush|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-032-blush-1.jpg',
        false,
        true,
        2590,
        '',
      ],
      [
        260,
        'embroidered-abaya-260',
        'Embroidered Abaya 260',
        'TT-ABY-260',
        'Occasion',
        'Embroidered',
        '',
        'Magenta',
        '#a3226f',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Abaya 260 from TipTop Abaya House, in Magenta. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Magenta|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-032-magenta-1.jpg',
        false,
        true,
        2600,
        '',
      ],
      [
        261,
        'embroidered-abaya-261',
        'Embroidered Abaya 261',
        'TT-ABY-261',
        'Occasion',
        'Embroidered',
        '',
        'Mint',
        '#b8d8cb',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        '',
        'Embroidered Abaya 261 from TipTop Abaya House, in Mint. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Mint|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-032-mint-1.jpg',
        false,
        true,
        2610,
        '',
      ],
      [
        262,
        'embroidered-abaya-262',
        'Embroidered Abaya 262',
        'TT-ABY-262',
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
        '',
        'Embroidered Abaya 262 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-032-black-1.jpg',
        false,
        true,
        2620,
        '',
      ],
      [
        263,
        'ombre-abaya-263',
        'Ombre Abaya 263',
        'TT-ABY-263',
        'Occasion',
        'Ombré',
        '',
        'Gold',
        '#c9a54a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 263 from TipTop Abaya House, in Gold. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Gold|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-033-gold-1.jpg',
        true,
        true,
        2630,
        '',
      ],
      [
        264,
        'ombre-abaya-264',
        'Ombre Abaya 264',
        'TT-ABY-264',
        'Occasion',
        'Ombré',
        '',
        'Slate',
        '#5f6f8c',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 264 from TipTop Abaya House, in Slate. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Slate|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-033-slate-1.jpg',
        true,
        true,
        2640,
        '',
      ],
      [
        265,
        'ombre-abaya-265',
        'Ombre Abaya 265',
        'TT-ABY-265',
        'Occasion',
        'Ombré',
        '',
        'Powder Blue',
        '#b9cfe3',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 265 from TipTop Abaya House, in Powder Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Powder Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-033-powder-blue-1.jpg',
        true,
        true,
        2650,
        '',
      ],
      [
        266,
        'ombre-abaya-266',
        'Ombre Abaya 266',
        'TT-ABY-266',
        'Occasion',
        'Ombré',
        '',
        'Dusty Blue',
        '#7a93b4',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 266 from TipTop Abaya House, in Dusty Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Dusty Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-033-dusty-blue-1.jpg',
        true,
        true,
        2660,
        '',
      ],
      [
        267,
        'ombre-abaya-267',
        'Ombre Abaya 267',
        'TT-ABY-267',
        'Occasion',
        'Ombré',
        '',
        'Sage',
        '#9db39a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 267 from TipTop Abaya House, in Sage. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Sage|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-033-sage-1.jpg',
        true,
        true,
        2670,
        '',
      ],
      [
        268,
        'ombre-abaya-268',
        'Ombre Abaya 268',
        'TT-ABY-268',
        'Occasion',
        'Ombré',
        '',
        'Black',
        '#1a1a1a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 268 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-033-black-1.jpg',
        true,
        true,
        2680,
        '',
      ],
      [
        269,
        'ombre-abaya-269',
        'Ombre Abaya 269',
        'TT-ABY-269',
        'Occasion',
        'Ombré',
        '',
        'Copper',
        '#b87a5a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 269 from TipTop Abaya House, in Copper. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Copper|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-033-copper-1.jpg',
        true,
        true,
        2690,
        '',
      ],
      [
        270,
        'ombre-abaya-270',
        'Ombre Abaya 270',
        'TT-ABY-270',
        'Occasion',
        'Ombré',
        '',
        'Sand',
        '#bfa07a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 270 from TipTop Abaya House, in Sand. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Sand|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-033-sand-1.jpg',
        true,
        true,
        2700,
        '',
      ],
      [
        271,
        'ombre-abaya-271',
        'Ombre Abaya 271',
        'TT-ABY-271',
        'Occasion',
        'Ombré',
        '',
        'Mauve',
        '#94708d',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 271 from TipTop Abaya House, in Mauve. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Mauve|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-033-mauve-1.jpg',
        true,
        true,
        2710,
        '',
      ],
      [
        272,
        'ombre-abaya-272',
        'Ombre Abaya 272',
        'TT-ABY-272',
        'Occasion',
        'Ombré',
        '',
        'Burgundy',
        '#6c1527',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 272 from TipTop Abaya House, in Burgundy. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Burgundy|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-033-burgundy-1.jpg',
        true,
        true,
        2720,
        '',
      ],
      [
        273,
        'ombre-abaya-273',
        'Ombre Abaya 273',
        'TT-ABY-273',
        'Occasion',
        'Ombré',
        '',
        'Rose',
        '#d98b9d',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 273 from TipTop Abaya House, in Rose. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Rose|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-033-rose-1.jpg',
        true,
        true,
        2730,
        '',
      ],
      [
        274,
        'ombre-abaya-274',
        'Ombre Abaya 274',
        'TT-ABY-274',
        'Occasion',
        'Ombré',
        '',
        'Mint',
        '#b8d8cb',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 274 from TipTop Abaya House, in Mint. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Mint|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-033-mint-1.jpg',
        true,
        true,
        2740,
        '',
      ],
      [
        275,
        'ombre-abaya-275',
        'Ombre Abaya 275',
        'TT-ABY-275',
        'Occasion',
        'Ombré',
        '',
        'Blush',
        '#e6c3bf',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 275 from TipTop Abaya House, in Blush. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Blush|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-033-blush-1.jpg',
        true,
        true,
        2750,
        '',
      ],
      [
        276,
        'ombre-abaya-276',
        'Ombre Abaya 276',
        'TT-ABY-276',
        'Occasion',
        'Ombré',
        '',
        'Taupe',
        '#9a8478',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 276 from TipTop Abaya House, in Taupe. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Taupe|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-033-taupe-1.jpg',
        true,
        true,
        2760,
        '',
      ],
      [
        277,
        'ombre-abaya-277',
        'Ombre Abaya 277',
        'TT-ABY-277',
        'Occasion',
        'Ombré',
        '',
        'Emerald',
        '#1d6a52',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 277 from TipTop Abaya House, in Emerald. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Emerald|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-033-emerald-1.jpg',
        true,
        true,
        2770,
        '',
      ],
      [
        278,
        'ombre-abaya-278',
        'Ombre Abaya 278',
        'TT-ABY-278',
        'Occasion',
        'Ombré',
        '',
        'Forest',
        '#233f30',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 278 from TipTop Abaya House, in Forest. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Forest|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-033-forest-1.jpg',
        true,
        true,
        2780,
        '',
      ],
      [
        279,
        'ombre-abaya-279',
        'Ombre Abaya 279',
        'TT-ABY-279',
        'Occasion',
        'Ombré',
        '',
        'Dusty Pink',
        '#c3949a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 279 from TipTop Abaya House, in Dusty Pink. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Dusty Pink|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-033-dusty-pink-1.jpg',
        true,
        true,
        2790,
        '',
      ],
      [
        280,
        'ombre-abaya-280',
        'Ombre Abaya 280',
        'TT-ABY-280',
        'Occasion',
        'Ombré',
        '',
        'Coral',
        '#e0705f',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 280 from TipTop Abaya House, in Coral. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Coral|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-033-coral-1.jpg',
        true,
        true,
        2800,
        '',
      ],
      [
        281,
        'ombre-abaya-281',
        'Ombre Abaya 281',
        'TT-ABY-281',
        'Occasion',
        'Ombré',
        '',
        'Olive',
        '#6c6a30',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 281 from TipTop Abaya House, in Olive. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Olive|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-033-olive-1.jpg',
        true,
        true,
        2810,
        '',
      ],
      [
        282,
        'ombre-abaya-282',
        'Ombre Abaya 282',
        'TT-ABY-282',
        'Occasion',
        'Ombré',
        '',
        'Beige',
        '#cdb99a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 282 from TipTop Abaya House, in Beige. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Beige|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-033-beige-1.jpg',
        true,
        true,
        2820,
        '',
      ],
      [
        283,
        'ombre-abaya-283',
        'Ombre Abaya 283',
        'TT-ABY-283',
        'Occasion',
        'Ombré',
        '',
        'Magenta',
        '#a3226f',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 283 from TipTop Abaya House, in Magenta. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Magenta|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-033-magenta-1.jpg',
        true,
        true,
        2830,
        '',
      ],
      [
        284,
        'ombre-abaya-284',
        'Ombre Abaya 284',
        'TT-ABY-284',
        'Occasion',
        'Ombré',
        '',
        'Lilac',
        '#a98fc2',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 284 from TipTop Abaya House, in Lilac. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Lilac|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-033-lilac-1.jpg',
        true,
        true,
        2840,
        '',
      ],
      [
        285,
        'ombre-abaya-285',
        'Ombre Abaya 285',
        'TT-ABY-285',
        'Occasion',
        'Ombré',
        '',
        'Moss',
        '#55693a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 285 from TipTop Abaya House, in Moss. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Moss|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-033-moss-1.jpg',
        true,
        true,
        2850,
        '',
      ],
      [
        286,
        'ombre-abaya-286',
        'Ombre Abaya 286',
        'TT-ABY-286',
        'Occasion',
        'Ombré',
        '',
        'Red',
        '#b4222e',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 286 from TipTop Abaya House, in Red. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Red|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-033-red-1.jpg',
        true,
        true,
        2860,
        '',
      ],
      [
        287,
        'ombre-abaya-287',
        'Ombre Abaya 287',
        'TT-ABY-287',
        'Occasion',
        'Ombré',
        '',
        'Coral',
        '#e0705f',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 287 from TipTop Abaya House, in Coral. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Coral|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-034-coral-1.jpg',
        true,
        true,
        2870,
        '',
      ],
      [
        288,
        'ombre-abaya-288',
        'Ombre Abaya 288',
        'TT-ABY-288',
        'Occasion',
        'Ombré',
        '',
        'Red',
        '#b4222e',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 288 from TipTop Abaya House, in Red. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Red|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-034-red-1.jpg',
        true,
        true,
        2880,
        '',
      ],
      [
        289,
        'ombre-abaya-289',
        'Ombre Abaya 289',
        'TT-ABY-289',
        'Occasion',
        'Ombré',
        '',
        'Royal Blue',
        '#2a4db0',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 289 from TipTop Abaya House, in Royal Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Royal Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-034-royal-blue-1.jpg',
        true,
        true,
        2890,
        '',
      ],
      [
        290,
        'ombre-abaya-290',
        'Ombre Abaya 290',
        'TT-ABY-290',
        'Occasion',
        'Ombré',
        '',
        'Lilac',
        '#a98fc2',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 290 from TipTop Abaya House, in Lilac. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Lilac|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-034-lilac-1.jpg',
        true,
        true,
        2900,
        '',
      ],
      [
        291,
        'ombre-abaya-291',
        'Ombre Abaya 291',
        'TT-ABY-291',
        'Occasion',
        'Ombré',
        '',
        'Lavender',
        '#b8a7d6',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 291 from TipTop Abaya House, in Lavender. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Lavender|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-034-lavender-1.jpg',
        true,
        true,
        2910,
        '',
      ],
      [
        292,
        'ombre-abaya-292',
        'Ombre Abaya 292',
        'TT-ABY-292',
        'Occasion',
        'Ombré',
        '',
        'Blush',
        '#e6c3bf',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 292 from TipTop Abaya House, in Blush. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Blush|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-034-blush-1.jpg',
        true,
        true,
        2920,
        '',
      ],
      [
        293,
        'ombre-abaya-293',
        'Ombre Abaya 293',
        'TT-ABY-293',
        'Occasion',
        'Ombré',
        '',
        'Lilac',
        '#a98fc2',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 293 from TipTop Abaya House, in Lilac. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Lilac|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-034-lilac-2.jpg',
        true,
        true,
        2930,
        '',
      ],
      [
        294,
        'ombre-abaya-294',
        'Ombre Abaya 294',
        'TT-ABY-294',
        'Occasion',
        'Ombré',
        '',
        'Lavender',
        '#b8a7d6',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 294 from TipTop Abaya House, in Lavender. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Lavender|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-034-lavender-2.jpg',
        true,
        true,
        2940,
        '',
      ],
      [
        295,
        'ombre-abaya-295',
        'Ombre Abaya 295',
        'TT-ABY-295',
        'Occasion',
        'Ombré',
        '',
        'Sky Blue',
        '#86b4e0',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Ombre Abaya 295 from TipTop Abaya House, in Sky Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Ombré|Colour: Sky Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-034-sky-blue-1.jpg',
        true,
        true,
        2950,
        '',
      ],
      [
        296,
        'niqab-set-abaya-296',
        'Niqab Set Abaya 296',
        'TT-ABY-296',
        'Umrah & Prayer',
        'Niqab set',
        '',
        'Navy',
        '#1c2748',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Niqab Set Abaya 296 from TipTop Abaya House, in Navy. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Navy|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-035-navy-1.jpg',
        true,
        true,
        2960,
        '',
      ],
      [
        297,
        'niqab-set-abaya-297',
        'Niqab Set Abaya 297',
        'TT-ABY-297',
        'Umrah & Prayer',
        'Niqab set',
        '',
        'Magenta',
        '#a3226f',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Niqab Set Abaya 297 from TipTop Abaya House, in Magenta. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Magenta|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-035-magenta-1.jpg',
        true,
        true,
        2970,
        '',
      ],
      [
        298,
        'niqab-set-abaya-298',
        'Niqab Set Abaya 298',
        'TT-ABY-298',
        'Umrah & Prayer',
        'Niqab set',
        '',
        'Mauve',
        '#94708d',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Niqab Set Abaya 298 from TipTop Abaya House, in Mauve. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Mauve|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-035-mauve-1.jpg',
        true,
        true,
        2980,
        '',
      ],
      [
        299,
        'niqab-set-abaya-299',
        'Niqab Set Abaya 299',
        'TT-ABY-299',
        'Umrah & Prayer',
        'Niqab set',
        '',
        'Black',
        '#1a1a1a',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Niqab Set Abaya 299 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-035-black-1.jpg',
        true,
        true,
        2990,
        '',
      ],
      [
        300,
        'niqab-set-abaya-300',
        'Niqab Set Abaya 300',
        'TT-ABY-300',
        'Umrah & Prayer',
        'Niqab set',
        '',
        'Slate',
        '#5f6f8c',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Niqab Set Abaya 300 from TipTop Abaya House, in Slate. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Slate|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-035-slate-1.jpg',
        true,
        true,
        3000,
        '',
      ],
      [
        301,
        'niqab-set-abaya-301',
        'Niqab Set Abaya 301',
        'TT-ABY-301',
        'Umrah & Prayer',
        'Niqab set',
        '',
        'Sage',
        '#9db39a',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Niqab Set Abaya 301 from TipTop Abaya House, in Sage. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Sage|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-035-sage-1.jpg',
        true,
        true,
        3010,
        '',
      ],
      [
        302,
        'niqab-set-abaya-302',
        'Niqab Set Abaya 302',
        'TT-ABY-302',
        'Umrah & Prayer',
        'Niqab set',
        '',
        'Sand',
        '#bfa07a',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Niqab Set Abaya 302 from TipTop Abaya House, in Sand. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Sand|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-035-sand-1.jpg',
        true,
        true,
        3020,
        '',
      ],
      [
        303,
        'niqab-set-abaya-303',
        'Niqab Set Abaya 303',
        'TT-ABY-303',
        'Umrah & Prayer',
        'Niqab set',
        '',
        'Peach',
        '#f0b595',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Niqab Set Abaya 303 from TipTop Abaya House, in Peach. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Peach|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-035-peach-1.jpg',
        true,
        true,
        3030,
        '',
      ],
      [
        304,
        'niqab-set-abaya-304',
        'Niqab Set Abaya 304',
        'TT-ABY-304',
        'Umrah & Prayer',
        'Niqab set',
        '',
        'Chocolate',
        '#3d2a24',
        '52,54,56,58',
        4990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Niqab Set Abaya 304 from TipTop Abaya House, in Chocolate. Choose your length by size and see the size guide for measurements.',
        'Style: Niqab set|Colour: Chocolate|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-035-chocolate-1.jpg',
        true,
        true,
        3040,
        '',
      ],
      [
        305,
        'embroidered-abaya-305',
        'Embroidered Abaya 305',
        'TT-ABY-305',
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
        'Embroidered Abaya 305 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-036-black-1.jpg',
        true,
        true,
        3050,
        '',
      ],
      [
        306,
        'embroidered-abaya-306',
        'Embroidered Abaya 306',
        'TT-ABY-306',
        'Occasion',
        'Embroidered',
        '',
        'Chocolate',
        '#3d2a24',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Embroidered Abaya 306 from TipTop Abaya House, in Chocolate. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Chocolate|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-036-chocolate-1.jpg',
        true,
        true,
        3060,
        '',
      ],
      [
        307,
        'embroidered-abaya-307',
        'Embroidered Abaya 307',
        'TT-ABY-307',
        'Occasion',
        'Embroidered',
        '',
        'Dusty Blue',
        '#7a93b4',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Embroidered Abaya 307 from TipTop Abaya House, in Dusty Blue. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Dusty Blue|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-036-dusty-blue-1.jpg',
        true,
        true,
        3070,
        '',
      ],
      [
        308,
        'embroidered-abaya-308',
        'Embroidered Abaya 308',
        'TT-ABY-308',
        'Occasion',
        'Embroidered',
        '',
        'Magenta',
        '#a3226f',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Embroidered Abaya 308 from TipTop Abaya House, in Magenta. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Magenta|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-036-magenta-1.jpg',
        true,
        true,
        3080,
        '',
      ],
      [
        309,
        'embroidered-abaya-309',
        'Embroidered Abaya 309',
        'TT-ABY-309',
        'Occasion',
        'Embroidered',
        '',
        'Camel',
        '#a9784a',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Embroidered Abaya 309 from TipTop Abaya House, in Camel. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Camel|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-036-camel-1.jpg',
        true,
        true,
        3090,
        '',
      ],
      [
        310,
        'embroidered-abaya-310',
        'Embroidered Abaya 310',
        'TT-ABY-310',
        'Occasion',
        'Embroidered',
        '',
        'Plum',
        '#4b2546',
        '52,54,56,58',
        7990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Embroidered Abaya 310 from TipTop Abaya House, in Plum. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Plum|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-036-plum-1.jpg',
        true,
        true,
        3100,
        '',
      ],
      [
        311,
        'double-button-abaya-311',
        'Double-Button Abaya 311',
        'TT-ABY-311',
        'Office',
        'Button-front',
        '',
        'White',
        '#f3f1ec',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Double-Button Abaya 311 from TipTop Abaya House, in White. Choose your length by size and see the size guide for measurements.',
        'Style: Button-front|Colour: White|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-037-white-1.jpg',
        true,
        true,
        3110,
        '',
      ],
      [
        312,
        'double-button-abaya-312',
        'Double-Button Abaya 312',
        'TT-ABY-312',
        'Office',
        'Button-front',
        '',
        'Purple',
        '#6e3b8e',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Double-Button Abaya 312 from TipTop Abaya House, in Purple. Choose your length by size and see the size guide for measurements.',
        'Style: Button-front|Colour: Purple|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-037-purple-1.jpg',
        true,
        true,
        3120,
        '',
      ],
      [
        313,
        'double-button-abaya-313',
        'Double-Button Abaya 313',
        'TT-ABY-313',
        'Office',
        'Button-front',
        '',
        'Taupe',
        '#9a8478',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Double-Button Abaya 313 from TipTop Abaya House, in Taupe. Choose your length by size and see the size guide for measurements.',
        'Style: Button-front|Colour: Taupe|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-037-taupe-1.jpg',
        true,
        true,
        3130,
        '',
      ],
      [
        314,
        'double-button-abaya-314',
        'Double-Button Abaya 314',
        'TT-ABY-314',
        'Office',
        'Button-front',
        '',
        'Periwinkle',
        '#7b88d0',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Double-Button Abaya 314 from TipTop Abaya House, in Periwinkle. Choose your length by size and see the size guide for measurements.',
        'Style: Button-front|Colour: Periwinkle|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-037-periwinkle-1.jpg',
        true,
        true,
        3140,
        '',
      ],
      [
        315,
        'double-button-abaya-315',
        'Double-Button Abaya 315',
        'TT-ABY-315',
        'Office',
        'Button-front',
        '',
        'Maroon',
        '#47121f',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Double-Button Abaya 315 from TipTop Abaya House, in Maroon. Choose your length by size and see the size guide for measurements.',
        'Style: Button-front|Colour: Maroon|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-037-maroon-1.jpg',
        true,
        true,
        3150,
        '',
      ],
      [
        316,
        'double-button-abaya-316',
        'Double-Button Abaya 316',
        'TT-ABY-316',
        'Office',
        'Button-front',
        '',
        'Mint',
        '#b8d8cb',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Double-Button Abaya 316 from TipTop Abaya House, in Mint. Choose your length by size and see the size guide for measurements.',
        'Style: Button-front|Colour: Mint|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-037-mint-1.jpg',
        true,
        true,
        3160,
        '',
      ],
      [
        317,
        'double-button-abaya-317',
        'Double-Button Abaya 317',
        'TT-ABY-317',
        'Office',
        'Button-front',
        '',
        'Black',
        '#1a1a1a',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Double-Button Abaya 317 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Button-front|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-037-black-1.jpg',
        true,
        true,
        3170,
        '',
      ],
      [
        318,
        'embellished-black-abaya-318',
        'Embellished Black Abaya 318',
        'TT-ABY-318',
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
        'Embellished Black Abaya 318 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-038-black-1.jpg',
        true,
        true,
        3180,
        '',
      ],
      [
        319,
        'embellished-black-abaya-319',
        'Embellished Black Abaya 319',
        'TT-ABY-319',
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
        'Embellished Black Abaya 319 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-038-black-2.jpg',
        true,
        true,
        3190,
        '',
      ],
      [
        320,
        'embellished-black-abaya-320',
        'Embellished Black Abaya 320',
        'TT-ABY-320',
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
        'Embellished Black Abaya 320 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-038-black-3.jpg',
        true,
        true,
        3200,
        '',
      ],
      [
        321,
        'embellished-black-abaya-321',
        'Embellished Black Abaya 321',
        'TT-ABY-321',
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
        'Embellished Black Abaya 321 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Embroidered|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-038-black-4.jpg',
        true,
        true,
        3210,
        '',
      ],
      [
        322,
        'black-abaya-322',
        'Black Abaya 322',
        'TT-ABY-322',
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
        'Black Abaya 322 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-039-black-1.jpg',
        true,
        true,
        3220,
        '',
      ],
      [
        323,
        'black-abaya-323',
        'Black Abaya 323',
        'TT-ABY-323',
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
        'Black Abaya 323 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-039-black-2.jpg',
        true,
        true,
        3230,
        '',
      ],
      [
        324,
        'black-abaya-324',
        'Black Abaya 324',
        'TT-ABY-324',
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
        'Black Abaya 324 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-039-black-3.jpg',
        true,
        true,
        3240,
        '',
      ],
      [
        325,
        'black-abaya-325',
        'Black Abaya 325',
        'TT-ABY-325',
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
        'Black Abaya 325 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-039-black-4.jpg',
        true,
        true,
        3250,
        '',
      ],
      [
        326,
        'black-abaya-326',
        'Black Abaya 326',
        'TT-ABY-326',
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
        'Black Abaya 326 from TipTop Abaya House, in Black. Choose your length by size and see the size guide for measurements.',
        'Style: Classic|Colour: Black|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-039-black-5.jpg',
        true,
        true,
        3260,
        '',
      ],
      [
        327,
        'textured-v-neck-abaya-327',
        'Textured V-Neck Abaya 327',
        'TT-ABY-327',
        'Office',
        'Textured',
        '',
        'Grey',
        '#808085',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Textured V-Neck Abaya 327 from TipTop Abaya House, in Grey. Choose your length by size and see the size guide for measurements.',
        'Style: Textured|Colour: Grey|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-040-grey-1.jpg',
        true,
        true,
        3270,
        '',
      ],
      [
        328,
        'textured-v-neck-abaya-328',
        'Textured V-Neck Abaya 328',
        'TT-ABY-328',
        'Office',
        'Textured',
        '',
        'Teal',
        '#1f7b80',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Textured V-Neck Abaya 328 from TipTop Abaya House, in Teal. Choose your length by size and see the size guide for measurements.',
        'Style: Textured|Colour: Teal|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-040-teal-1.jpg',
        true,
        true,
        3280,
        '',
      ],
      [
        329,
        'textured-v-neck-abaya-329',
        'Textured V-Neck Abaya 329',
        'TT-ABY-329',
        'Office',
        'Textured',
        '',
        'Mocha',
        '#8a6a5a',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Textured V-Neck Abaya 329 from TipTop Abaya House, in Mocha. Choose your length by size and see the size guide for measurements.',
        'Style: Textured|Colour: Mocha|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-040-mocha-1.jpg',
        true,
        true,
        3290,
        '',
      ],
      [
        330,
        'textured-v-neck-abaya-330',
        'Textured V-Neck Abaya 330',
        'TT-ABY-330',
        'Office',
        'Textured',
        '',
        'Grey',
        '#808085',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Textured V-Neck Abaya 330 from TipTop Abaya House, in Grey. Choose your length by size and see the size guide for measurements.',
        'Style: Textured|Colour: Grey|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-040-grey-2.jpg',
        true,
        true,
        3300,
        '',
      ],
      [
        331,
        'textured-v-neck-abaya-331',
        'Textured V-Neck Abaya 331',
        'TT-ABY-331',
        'Office',
        'Textured',
        '',
        'Sand',
        '#bfa07a',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Textured V-Neck Abaya 331 from TipTop Abaya House, in Sand. Choose your length by size and see the size guide for measurements.',
        'Style: Textured|Colour: Sand|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-040-sand-1.jpg',
        true,
        true,
        3310,
        '',
      ],
      [
        332,
        'textured-v-neck-abaya-332',
        'Textured V-Neck Abaya 332',
        'TT-ABY-332',
        'Office',
        'Textured',
        '',
        'Mauve',
        '#94708d',
        '52,54,56,58',
        5990,
        '',
        'ready_to_ship',
        'Ships in 2–3 working days',
        'New',
        'Textured V-Neck Abaya 332 from TipTop Abaya House, in Mauve. Choose your length by size and see the size guide for measurements.',
        'Style: Textured|Colour: Mauve|Length: choose by size (see size guide)|Hijab: sold separately',
        'Hand wash or gentle machine wash in cold water|Wash dark colours separately|Iron inside out on low heat',
        '/products/images/abaya-040-mauve-1.jpg',
        true,
        true,
        3320,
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
      ['announcement_3', 'Free Delivery in Karachi', ''],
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
        'TipTop Abaya House is a Pakistani abaya brand offering premium everyday, office, occasion and Umrah abayas. Order online with Cash on Delivery anywhere in Pakistan, and get help from our chat before and after you order.',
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
      'advance_amount',
      'advance_method',
      'balance_due',
      'payment_status',
      'payment_screenshot',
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
