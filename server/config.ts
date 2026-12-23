/**
 * The store's Google Apps Script address, written directly here so no .env file is needed.
 * It is only imported by server code (the /api/store relay, the catalogue loader and the snapshot script),
 * so the browser never receives it. To point the site at a new deployment, change this one line.
 *
 * Setting the APPS_SCRIPT_URL environment variable (even to an empty value, as the end-to-end tests do) still overrides it.
 */
export const DEFAULT_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbxMC_tt8gwrCLGWDQY8NkR1sThpNlwrlocR2TlqFp7pl9zzV-M5MXIeu381OCw-qTzLyA/exec'

export function appsScriptUrl(): string {
  return process.env.APPS_SCRIPT_URL ?? DEFAULT_APPS_SCRIPT_URL
}
