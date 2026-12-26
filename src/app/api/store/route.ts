import { forwardToAppsScript } from '../../../../server/appsScriptRelay'
import { appsScriptUrl } from '../../../../server/config'

/**
 * The only door between the website and the Google Sheet. The browser talks to /api/store; the real Apps Script
 * address (APPS_SCRIPT_URL) is read here on the server and never reaches the browser.
 */
export const dynamic = 'force-dynamic'
export const maxDuration = 30

export const GET = (req: Request) => forwardToAppsScript(req, appsScriptUrl())
export const POST = (req: Request) => forwardToAppsScript(req, appsScriptUrl())
