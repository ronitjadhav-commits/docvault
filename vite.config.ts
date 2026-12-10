import { copyFileSync, mkdirSync, readdirSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * Everything prefixed VITE_ is shipped to the browser. Refuse to build with a Supabase secret / service_role key,
 * and refuse a production build without the Supabase URL and publishable key (the app would only show setup steps).
 */
function supabaseKeyGuard(mode: string): Plugin {
  return {
    name: 'supabase-key-guard',
    apply: 'build',
    config() {
      const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env }
      const key = env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ''
      const jwtRole = (() => {
        const part = key.split('.')[1]
        if (!part) return null
        try {
          return (JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as { role?: string }).role ?? null
        } catch {
          return null
        }
      })()
      if (key.startsWith('sb_secret_') || jwtRole === 'service_role') {
        throw new Error('VITE_SUPABASE_PUBLISHABLE_KEY holds a SECRET / service_role key. Use the publishable (anon) key; the secret key must never reach the browser.')
      }
      if (mode === 'production' && (!env.VITE_SUPABASE_URL || !key)) {
        throw new Error('Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY for the production build (Cloudflare Pages → Settings → Variables and Secrets).')
      }
    },
  }
}

/**
 * Import from Drive reads files on the user's own device. The reading software (Tesseract: worker, engine, English
 * data; PDF.js image decoders) is served from DocVault's own website, never from an outside address: copied from
 * node_modules into public/ocr (not kept in git) for both the dev server and the build.
 */
function ocrFiles(): Plugin {
  const from = (p: string) => fileURLToPath(new URL(`./node_modules/${p}`, import.meta.url))
  const to = fileURLToPath(new URL('./public/ocr/', import.meta.url))
  return {
    name: 'docvault-ocr-files',
    config() {
      mkdirSync(`${to}pdfjs-wasm`, { recursive: true })
      copyFileSync(from('tesseract.js/dist/worker.min.js'), `${to}worker.min.js`)
      for (const v of ['lstm', 'simd-lstm', 'relaxedsimd-lstm']) copyFileSync(from(`tesseract.js-core/tesseract-core-${v}.wasm.js`), `${to}tesseract-core-${v}.wasm.js`)
      copyFileSync(from('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'), `${to}eng.traineddata.gz`)
      for (const f of readdirSync(from('pdfjs-dist/wasm')).filter((n) => (/\.(wasm|js)$/.test(n) || n.startsWith('LICENSE')) && !/quickjs/i.test(n))) copyFileSync(from(`pdfjs-dist/wasm/${f}`), `${to}pdfjs-wasm/${f}`)
    },
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [supabaseKeyGuard(mode), ocrFiles(), react(), tailwindcss()],
  // never pack files into the page as data: addresses (the strict browser rules allow fonts only from DocVault itself)
  build: { assetsInlineLimit: 0 },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
}))
