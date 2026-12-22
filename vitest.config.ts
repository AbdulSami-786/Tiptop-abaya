import { defineConfig } from 'vitest/config'
import { fileURLToPath, URL } from 'node:url'

// Tests are plain logic (pricing, filters, the Apps Script harness): no React plugin or DOM needed.
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
})
