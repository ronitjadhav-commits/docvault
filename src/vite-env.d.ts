/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string
  /** Google OAuth client id for Drive access in the browser ('local' = the pretend Google of dev/local-server.mjs) */
  readonly VITE_GOOGLE_CLIENT_ID?: string
  /** Google API address; only the local test copy changes it */
  readonly VITE_GOOGLE_API?: string
  /** public Google API key for the file picker (Import from Drive), restricted to DocVault's website + Picker API */
  readonly VITE_GOOGLE_PICKER_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
