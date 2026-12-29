import { waitUntil } from '@vercel/functions'
import { handleStore } from '../server/store.js'

/** /api/store on Vercel. Everything it does is in server/store.ts (imports need ".js" here: Node runs these files). */
export const GET = (req: Request) => handleStore(req, waitUntil)
export const POST = GET
