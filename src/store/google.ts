/*
 * Google's permission for Drive, asked in the browser (Google Identity Services). The key Google gives lasts about an
 * hour and is kept only in this page's memory: never stored, never sent to DocVault's server.
 *
 * requestDriveAccess() must be called straight from a button press (Google shows its own small window).
 * The local test copy (VITE_GOOGLE_CLIENT_ID=local) uses a pretend Google instead.
 */
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file'
const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? ''
export const GOOGLE_API = (import.meta.env.VITE_GOOGLE_API ?? 'https://www.googleapis.com').replace(/\/+$/, '')
export const isLocalGoogle = CLIENT_ID === 'local'
export const googleConfigured = !!CLIENT_ID

export interface DriveAccess {
  token: string
  /** when Google's key runs out (ms since 1970) */
  expiresAt: number
}

interface TokenResponse {
  access_token?: string
  expires_in?: number | string
  error?: string
  error_description?: string
  scope?: string
}
interface TokenClient {
  requestAccessToken(o?: { prompt?: string; login_hint?: string }): void
}
declare global {
  interface Window {
    google?: { accounts: { oauth2: { initTokenClient(c: Record<string, unknown>): TokenClient; revoke(token: string, done?: () => void): void } } }
  }
}

let gisLoading: Promise<void> | null = null
/** loads Google's sign-in script once (call early, e.g. when the lock screen shows) */
export function preloadGoogle(): Promise<void> {
  if (isLocalGoogle || !CLIENT_ID) return Promise.resolve()
  if (window.google?.accounts?.oauth2) return Promise.resolve()
  gisLoading ??= new Promise((ok, fail) => {
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.async = true
    s.onload = () => ok()
    s.onerror = () => {
      gisLoading = null
      fail(new Error('Google could not be reached. Check your internet connection and try again.'))
    }
    document.head.appendChild(s)
  })
  return gisLoading
}

/** Asks Google for Drive access (shows Google's window). hint: the Google account to suggest. */
export function requestDriveAccess(hint?: string | null): Promise<DriveAccess> {
  if (isLocalGoogle) {
    return fetch(`${GOOGLE_API}/gis-token`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hint: hint ?? null }) })
      .then((r) => r.json() as Promise<TokenResponse>)
      .then((t) => ({ token: String(t.access_token), expiresAt: Date.now() + Number(t.expires_in ?? 3600) * 1000 }))
  }
  if (!CLIENT_ID) return Promise.reject(new Error('Google is not set up for this DocVault yet (VITE_GOOGLE_CLIENT_ID).'))
  const oauth2 = window.google?.accounts?.oauth2
  if (!oauth2) return Promise.reject(new Error('Google is still loading. Please press the button again in a moment.'))
  return new Promise((ok, fail) => {
    const client = oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: DRIVE_SCOPE,
      callback: (t: TokenResponse) => {
        if (t.error || !t.access_token) return fail(new Error(t.error === 'access_denied' ? 'Google Drive access was not allowed.' : 'Google did not finish. Please try again.'))
        if (t.scope && !String(t.scope).split(' ').includes(DRIVE_SCOPE)) return fail(new Error('Please allow DocVault to use Google Drive (tick the Drive box on Google’s screen).'))
        ok({ token: t.access_token, expiresAt: Date.now() + Number(t.expires_in ?? 3600) * 1000 })
      },
      error_callback: (e: { type?: string }) => fail(new Error(e?.type === 'popup_closed' ? 'The Google window was closed before finishing.' : 'Google’s window could not open. Allow pop-ups for DocVault and try again.')),
    })
    // straight from the button press, so the browser allows Google's window
    client.requestAccessToken({ prompt: '', ...(hint ? { login_hint: hint } : {}) })
  })
}

/** withdraws DocVault's Drive permission for this Google account (Settings → Disconnect, Delete my account) */
export function revokeDriveAccess(token: string): Promise<void> {
  if (isLocalGoogle || !window.google?.accounts?.oauth2) return Promise.resolve()
  return new Promise((ok) => window.google!.accounts.oauth2.revoke(token, () => ok()))
}
