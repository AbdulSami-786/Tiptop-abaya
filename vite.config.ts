import { fileURLToPath, URL } from 'node:url'
import react from '@vitejs/plugin-react'
import { existsSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import type { ServerResponse } from 'node:http'
import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite'
import { handleStore } from './server/store'

/** The only environment variables that end up in the browser. Everything else (tokens!) stays on the server. */
const PUBLIC_ENV = [
  'NEXT_PUBLIC_API_URL',
  'NEXT_PUBLIC_SITE_URL',
  'NEXT_PUBLIC_META_PIXEL_ID',
  'VERCEL_PROJECT_PRODUCTION_URL',
]

/** /api/store on this computer, for `npm run dev` and `npm start` (on Vercel it is api/store.ts). */
function localApi(): Plugin {
  const answer = async (req: Connect.IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk as Buffer)
    const reply = await handleStore(
      new Request(`http://${req.headers.host}${req.originalUrl}`, {
        method: req.method,
        headers: Object.entries(req.headers).map(([k, v]) => [k, String(v)] as [string, string]),
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      }),
      (work) => void work,
    )
    res.statusCode = reply.status
    reply.headers.forEach((value, key) => res.setHeader(key, value))
    res.end(await reply.text())
  }
  const route = (req: Connect.IncomingMessage, res: ServerResponse, next: Connect.NextFunction) =>
    void answer(req, res).catch(next)
  return {
    name: 'local-api',
    configureServer: ({ middlewares }) => void middlewares.use('/api/store', route),
    configurePreviewServer: ({ middlewares }) => {
      middlewares.use('/api/store', route)
      middlewares.use(pageFiles)
    },
  }
}

/** `npm start` finds the HTML file of an address like Vercel does (see "rewrites" in vercel.json). */
const pageFiles: Connect.NextHandleFunction = (req, res, next) => {
  const [path = '/', query] = (req.url ?? '/').split('?')
  if (extname(path)) return next()
  const file = [
    `${path}/index.html`,
    path.replace(/^\/order\/[^/]+$/, '/order/_/index.html'),
    path.replace(/^\/(products|collections)\/[^/]+$/, '/app/index.html'),
  ].find((f) => extname(f) && existsSync(join('dist', f)))
  if (!file) {
    res.statusCode = 404
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    return void res.end(readFileSync('dist/404.html'))
  }
  req.url = file.replace(/\/+/g, '/') + (query ? `?${query}` : '')
  next()
}

export default defineConfig(({ mode, isPreview, isSsrBuild }) => {
  // .env files are for this computer; on Vercel the variables are already set
  Object.assign(process.env, { ...loadEnv(mode, process.cwd(), ''), ...process.env })
  return {
    plugins: [react(), localApi()],
    // `npm start` shows the built files as they are, "page not found" included
    appType: isPreview ? 'mpa' : 'spa',
    server: { port: 3000 },
    preview: { port: 3000 },
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    define: Object.fromEntries(
      PUBLIC_ENV.map((key) => [
        `process.env.${key}`,
        process.env[key] === undefined ? 'undefined' : JSON.stringify(process.env[key]),
      ]),
    ),
    build: { manifest: true, target: 'es2022', copyPublicDir: !isSsrBuild },
  }
})
