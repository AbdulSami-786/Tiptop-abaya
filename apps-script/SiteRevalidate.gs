/**
 * TipTop Abaya House: tells the website when the catalogue in this Sheet has changed.
 *
 * Add this as a NEW file ("SiteRevalidate.gs") in the same Apps Script project. Do not change Code.gs or Admin.gs:
 * this file only uses buildCatalog_() and clearCatalogCache_(), which Code.gs already has.
 *
 * Every 5 minutes it builds the catalogue and compares it with the last one it reported. Only when something really
 * changed (a price, stock, product, review, banner, setting or city: from the Sheet, the dashboard, an order or a
 * menu) does it call the website's /api/revalidate, so the website can keep its pages for 24 hours the rest of the time.
 *
 * Setup (once):
 * 1. Project Settings → Script properties → add
 *      SITE_URL            https://tiptop-abaya.vercel.app   (your website, no / at the end)
 *      REVALIDATE_SECRET   a long random password, the SAME value as REVALIDATE_SECRET in Vercel
 * 2. Choose installSiteRevalidate in the function list and press Run (allow the permissions it asks for).
 *    The log should end with "website answered 200".
 * To stop it: run removeSiteRevalidate.
 */

var SITE_REVALIDATE = {
  EVERY_MINUTES: 5,
  HASH_PROPERTY: 'SITE_CATALOG_HASH',
  HANDLER: 'checkCatalogForSite',
}

function siteRevalidateConfig_() {
  var props = PropertiesService.getScriptProperties()
  return {
    props: props,
    site: String(props.getProperty('SITE_URL') || '')
      .trim()
      .replace(/\/+$/, ''),
    secret: String(props.getProperty('REVALIDATE_SECRET') || '').trim(),
  }
}

/** A fingerprint of everything the website shows. generated_at changes on every build, so it is left out. */
function catalogFingerprint_() {
  var catalog = buildCatalog_()
  catalog.generated_at = ''
  var digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    JSON.stringify(catalog),
    Utilities.Charset.UTF_8,
  )
  return Utilities.base64Encode(digest)
}

function pingSite_(cfg) {
  var res = UrlFetchApp.fetch(cfg.site + '/api/revalidate', {
    method: 'post',
    headers: { 'x-revalidate-secret': cfg.secret },
    muteHttpExceptions: true,
    followRedirects: true,
  })
  return res.getResponseCode()
}

/** Runs every 5 minutes (time-driven trigger). Calls the website only when the catalogue changed. */
function checkCatalogForSite() {
  var cfg = siteRevalidateConfig_()
  if (!cfg.site || !cfg.secret) return 'SITE_URL or REVALIDATE_SECRET is missing in Script properties'
  try {
    var hash = catalogFingerprint_()
    if (hash === cfg.props.getProperty(SITE_REVALIDATE.HASH_PROPERTY)) return 'no change'
    // the Sheet's own 5-minute copy is dropped first, so the website receives the new data straight away
    clearCatalogCache_()
    var code = pingSite_(cfg)
    // remembered only after the website confirmed, so a failed call is simply repeated 5 minutes later
    if (code === 200) cfg.props.setProperty(SITE_REVALIDATE.HASH_PROPERTY, hash)
    else console.error('Website did not accept the refresh, it answered ' + code)
    return 'catalogue changed, website answered ' + code
  } catch (err) {
    console.error(err)
    return 'error: ' + err
  }
}

/** Run once by hand: checks the settings, calls the website once, then starts the 5-minute check. */
function installSiteRevalidate() {
  var cfg = siteRevalidateConfig_()
  if (!cfg.site || !cfg.secret)
    throw new Error('Add SITE_URL and REVALIDATE_SECRET in Project Settings → Script properties first.')
  if (cfg.secret.length < 16) throw new Error('REVALIDATE_SECRET must be at least 16 characters.')

  removeSiteRevalidate()
  ScriptApp.newTrigger(SITE_REVALIDATE.HANDLER).timeBased().everyMinutes(SITE_REVALIDATE.EVERY_MINUTES).create()

  cfg.props.deleteProperty(SITE_REVALIDATE.HASH_PROPERTY) // so this first check always calls the website
  console.log('Installed: the catalogue is checked every ' + SITE_REVALIDATE.EVERY_MINUTES + ' minutes.')
  console.log(checkCatalogForSite())
}

/** Stops the 5-minute check. */
function removeSiteRevalidate() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === SITE_REVALIDATE.HANDLER) ScriptApp.deleteTrigger(t)
  })
}
