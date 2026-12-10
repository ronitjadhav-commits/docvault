import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

/** False until .env.local holds the project URL and publishable key; the app then shows setup steps. */
export const isSupabaseConfigured = Boolean(url && key)

/**
 * Browser client. It uses the publishable (anon) key, so everything it can do is limited by the Row-Level Security
 * policies in supabase/migrations. Placeholders keep the import safe when unconfigured; App never calls it then.
 */
export const supabase = createClient(url || 'http://localhost:54321', key || 'not-configured')
