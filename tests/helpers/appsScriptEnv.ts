/**
 * Runs the REAL apps-script/Code.gs inside a Node `vm` against an in-memory fake of the Google services
 * it uses (SpreadsheetApp, CacheService, LockService, MailApp, ...), seeded from data/google-sheets/*.csv.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHmac, randomUUID } from 'node:crypto'
import vm from 'node:vm'
import { parseCsv } from '../../scripts/lib/csv'

export type Cell = string | number | boolean | Date

/** Mimics how Google Sheets types imported CSV cells. */
function typed(v: string): Cell {
  if (v === 'TRUE') return true
  if (v === 'FALSE') return false
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v)
  return v
}

const csvCache = new Map<string, string[][]>()
function loadCsv(tab: string): string[][] {
  let rows = csvCache.get(tab)
  if (!rows) {
    rows = parseCsv(readFileSync(join(process.cwd(), 'data/google-sheets', `${tab}.csv`), 'utf8'))
    csvCache.set(tab, rows)
  }
  return rows
}

/** Enough of a real JPG (its first bytes) for the server's check. */
export const SCREENSHOT = `/9j/${'A'.repeat(60)}`

export class FakeSheet {
  values: Cell[][]
  constructor(
    readonly name: string,
    values: Cell[][],
  ) {
    this.values = values
  }
  getName() {
    return this.name
  }
  /** stable reference for closures (avoids aliasing `this`) */
  self(): FakeSheet {
    return this
  }
  private width() {
    return Math.max(0, ...this.values.map((r) => r.length))
  }
  getDataRange() {
    const w = this.width()
    return { getValues: () => this.values.map((r) => Array.from({ length: w }, (_, i) => r[i] ?? '')) }
  }
  getRange(row: number, col: number, numRows = 1, numCols = 1) {
    const sheet: FakeSheet = (this as FakeSheet).self()
    const range = {
      getRow: () => row,
      getValue: () => sheet.values[row - 1]?.[col - 1] ?? '',
      getValues: () =>
        Array.from({ length: numRows }, (_, r) =>
          Array.from({ length: numCols }, (_, c) => sheet.values[row - 1 + r]?.[col - 1 + c] ?? ''),
        ),
      setValue: (v: Cell) => {
        while (sheet.values.length < row) sheet.values.push([])
        sheet.values[row - 1][col - 1] = v
        return range
      },
      setValues: (vs: Cell[][]) => {
        vs.forEach((line, r) =>
          line.forEach((v, c) => {
            while (sheet.values.length < row + r) sheet.values.push([])
            sheet.values[row - 1 + r][col - 1 + c] = v
          }),
        )
        return range
      },
      clearContent: () => {
        for (let r = 0; r < numRows; r++)
          for (let c = 0; c < numCols; c++)
            if (sheet.values[row - 1 + r]) sheet.values[row - 1 + r]![col - 1 + c] = ''
        // like Google Sheets, empty rows at the bottom no longer count as used
        while (
          sheet.values.length > 1 &&
          sheet.values[sheet.values.length - 1]!.every((v) => v === '' || v === undefined)
        )
          sheet.values.pop()
        return range
      },
      setNumberFormat: () => range,
      setDataValidation: () => range,
      setFontWeight: () => range,
      setBackground: () => range,
    }
    return range
  }
  appendRow(arr: Cell[]) {
    this.values.push(arr)
  }
  getLastRow() {
    return this.values.length
  }
  getLastColumn() {
    return this.width()
  }
  getMaxRows() {
    return 1000
  }
  getMaxColumns() {
    return 40
  }
  getSheetId() {
    return 42
  }
  deleteRows(row: number, count: number) {
    this.values.splice(row - 1, count)
  }
  copyTo(ss: { addCopy(name: string, values: Cell[][]): void }) {
    const values = this.values.map((r) => [...r])
    return { setName: (name: string) => ss.addCopy(name, values) }
  }
  setFrozenRows() {}
  setConditionalFormatRules() {}

  /** Rows as objects keyed by header (excluding the header row). */
  records(): Record<string, Cell>[] {
    const [head, ...rest] = this.values
    return rest.map((r) => Object.fromEntries(head.map((h, i) => [String(h), r[i] ?? ''])))
  }
  find(column: string, value: Cell): Record<string, Cell> | undefined {
    return this.records().find((r) => r[column] === value)
  }
  /** Sets a cell by key column value + target column name. */
  set(keyColumn: string, keyValue: Cell, column: string, value: Cell) {
    const head = this.values[0].map(String)
    const kc = head.indexOf(keyColumn)
    const tc = head.indexOf(column)
    const row = this.values.findIndex((r, i) => i > 0 && r[kc] === keyValue)
    if (row < 1 || tc < 0) throw new Error(`cannot set ${keyColumn}=${String(keyValue)} / ${column}`)
    this.values[row][tc] = value
  }
}

interface Out {
  getContent(): string
}

export interface Env {
  api: {
    doGet(e: { parameter: Record<string, string> }): Out
    doPost(e: { postData: { contents: string } }): Out
    normalizePhone_(s: string): string | null
    parseDayRange_(s: unknown): [number, number] | null
  }
  sheet(name: string): FakeSheet
  mails: { to: string; subject: string; htmlBody: string }[]
  /** Files saved in the fake Google Drive. */
  driveFiles: { name: string; mime: string; bytes: number; folder: string }[]
  /** Makes every Drive upload fail. */
  driveBroken: boolean
  /** Texts passed to ui.alert() by the Sheet menu functions. */
  alerts: string[]
  /** What the next ui.prompt() will answer. */
  promptAnswer: string
  /** Which sheet row the Sheet cursor is on (for menu items that act on the selected row). */
  activeRow: { sheet: string; row: number }
  /** Runs a global function of Code.gs (the menu items). */
  call(fn: string): unknown
  tabNames(): string[]
  cacheKeys(): string[]
  get(params: Record<string, string>): Record<string, unknown>
  post(body: unknown): Record<string, unknown>
  postRaw(raw: string): Record<string, unknown>
  /** Place an order with sensible defaults; override any field. */
  order(over?: Record<string, unknown>): Record<string, unknown>
  setStock(sku: string, stock: number, backorder?: boolean): void
  setSetting(key: string, value: Cell): void
  setProperty(key: string, value: string): void
}

const TABS = [
  'Products',
  'Inventory',
  'Collections',
  'Banners',
  'Settings',
  'Orders',
  'Reviews',
  'Newsletter',
  'Cities',
  'Users',
  'Chats',
]

export interface EnvOptions {
  /** Start with a blank spreadsheet that has only the default "Sheet1" tab (the owner has imported nothing). */
  blank?: boolean
}

export function createEnv(options: EnvOptions = {}): Env {
  const sheets = new Map<string, FakeSheet>()
  if (options.blank) sheets.set('Sheet1', new FakeSheet('Sheet1', []))
  for (const tab of options.blank ? [] : TABS) {
    const [head, ...rows] = loadCsv(tab)
    sheets.set(tab, new FakeSheet(tab, [head, ...rows.map((r) => r.map(typed))]))
  }
  const ss = {
    getSheetByName: (n: string) => sheets.get(n) ?? null,
    getUrl: () => 'https://docs.google.com/spreadsheets/d/FAKE/edit',
    getSpreadsheetTimeZone: () => 'Asia/Karachi',
    getSheets: () => [...sheets.values()],
    insertSheet: (name: string) => {
      const sh = new FakeSheet(name, [])
      sheets.set(name, sh)
      return sh
    },
    addCopy: (name: string, values: Cell[][]) => void sheets.set(name, new FakeSheet(name, values)),
    deleteSheet: (sh: FakeSheet) => void sheets.delete(sh.getName()),
  }
  // builders such as SpreadsheetApp.newDataValidation().requireCheckbox().build(): any chain is fine
  const chain = (): unknown =>
    new Proxy(function () {}, { get: (_t, p) => (p === 'build' ? () => ({}) : chain), apply: () => chain() })
  const alerts: string[] = []

  // CacheService with Google's real 100 KB per-value limit
  const store = new Map<string, string>()
  const put = (k: string, v: string) => {
    if (Buffer.byteLength(v) > 100 * 1024)
      throw new Error(`Argument too large: value (${Buffer.byteLength(v)} bytes)`)
    store.set(k, v)
  }
  const cache = {
    get: (k: string) => store.get(k) ?? null,
    put: (k: string, v: string) => put(k, v),
    putAll: (m: Record<string, string>) => Object.entries(m).forEach(([k, v]) => put(k, v)),
    getAll: (keys: string[]) =>
      Object.fromEntries(keys.filter((k) => store.has(k)).map((k) => [k, store.get(k)])),
    remove: (k: string) => void store.delete(k),
    removeAll: (keys: string[]) => keys.forEach((k) => store.delete(k)),
  }

  const props = new Map<string, string>()
  const mails: Env['mails'] = []
  const driveFiles: Env['driveFiles'] = []
  const folders = new Map<string, unknown>()
  const makeFolder = (name: string) => {
    const id = `folder-${folders.size + 1}`
    const folder = {
      getId: () => id,
      isTrashed: () => false,
      getUrl: () => `https://drive.google.com/drive/folders/${id}`,
      createFile: (blob: { name: string; mime: string; bytes: number }) => {
        if (env.driveBroken) throw new Error('Drive is not available')
        driveFiles.push({ ...blob, folder: name })
        return { getUrl: () => `https://drive.google.com/file/d/${blob.name}/view` }
      },
    }
    folders.set(id, folder)
    return folder
  }
  const pad = (n: number) => String(n).padStart(2, '0')
  const context = vm.createContext({
    console,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ss,
      openById: () => ss,
      newDataValidation: chain,
      newConditionalFormatRule: chain,
      getActiveSheet: () => {
        const sh = sheets.get(env.activeRow.sheet)!
        return Object.assign(Object.create(sh), {
          getActiveRange: () => ({ getRow: () => env.activeRow.row }),
        })
      },
      getUi: () => ({
        alert: (m: string) => {
          alerts.push(m)
          return 'YES'
        },
        prompt: () => ({ getSelectedButton: () => 'OK', getResponseText: () => env.promptAnswer }),
        ButtonSet: { OK_CANCEL: 1, YES_NO: 2 },
        Button: { OK: 'OK', YES: 'YES' },
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k: string) => props.get(k) ?? null,
        setProperty: (k: string, v: string) => void props.set(k, v),
      }),
    },
    CacheService: { getScriptCache: () => cache },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (s: string) => ({
        getContent: () => s,
        setMimeType() {
          return this
        },
      }),
    },
    MailApp: { sendEmail: (m: { to: string; subject: string; htmlBody: string }) => void mails.push(m) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
    DriveApp: {
      createFolder: makeFolder,
      getFolderById: (id: string) => {
        if (!folders.has(id)) throw new Error('not found')
        return folders.get(id)
      },
    },
    Utilities: {
      base64Decode: (s: string) => Array.from(Buffer.from(s, 'base64')),
      newBlob: (bytes: number[], mime: string, name: string) => ({ name, mime, bytes: bytes.length }),
      formatDate: (d: Date, _tz: string, fmt: string) => {
        const y = d.getFullYear()
        if (fmt === 'yyMMdd') return `${String(y).slice(2)}${pad(d.getMonth() + 1)}${pad(d.getDate())}`
        return `${y}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
      },
      base64Encode: (s: string) => Buffer.from(s).toString('base64'),
      getUuid: () => randomUUID(),
      // like Google's: returns SIGNED bytes
      computeHmacSha256Signature: (value: string, key: string) =>
        Array.from(createHmac('sha256', key).update(value).digest()).map((b) => (b > 127 ? b - 256 : b)),
    },
  })
  vm.runInContext(readFileSync(join(process.cwd(), 'apps-script/Code.gs'), 'utf8'), context, {
    filename: 'Code.gs',
  })
  const api = context as unknown as Env['api']

  const parse = (o: Out) => JSON.parse(o.getContent()) as Record<string, unknown>
  const env: Env = {
    api,
    sheet: (n) => sheets.get(n)!,
    mails,
    driveFiles,
    driveBroken: false,
    alerts,
    promptAnswer: '4',
    activeRow: { sheet: 'Orders', row: 2 },
    call: (fn) => (context as unknown as Record<string, () => unknown>)[fn](),
    tabNames: () => [...sheets.keys()],
    cacheKeys: () => [...store.keys()],
    get: (parameter) => parse(api.doGet({ parameter })),
    post: (body) => parse(api.doPost({ postData: { contents: JSON.stringify(body) } })),
    postRaw: (raw) => parse(api.doPost({ postData: { contents: raw } })),
    order: (over = {}) =>
      env.post({
        action: 'order',
        customer: {
          name: 'Ayesha Khan',
          phone: '0300 1234567',
          email: 'ayesha@example.com',
          city: 'Lahore',
          address: 'House 12, Street 4, DHA Phase 5',
          landmark: '',
          notes: '',
        },
        items: [{ variant_sku: 'TT-ABY-001-WHI-58', qty: 1, hijab: false }],
        payment_method: 'cod',
        payment_ref: '',
        website: '',
        // the default city is Lahore, so the default order carries its advance payment
        advance_confirmed: true,
        advance_screenshot: { data: SCREENSHOT },
        ...over,
      }),
    setStock: (sku, stock, backorder = false) => {
      env.sheet('Inventory').set('variant_sku', sku, 'stock', stock)
      env.sheet('Inventory').set('variant_sku', sku, 'allow_backorder', backorder)
    },
    setProperty: (k: string, v: string) => void props.set(k, v),
    setSetting: (key, value) => env.sheet('Settings').set('key', key, 'value', value),
  }
  if (!options.blank) env.setStock('TT-ABY-001-WHI-58', 10) // known baseline for tests
  return env
}
