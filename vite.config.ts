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

export default defineConfig(({ mode }) => ({
  plugins: [supabaseKeyGuard(mode), react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
}))
