import { supabase } from '@/lib/supabase'

/*
 * Error reports for the admin page: what broke and where, never what the user stores. Quoted text (document names),
 * e-mail addresses and long numbers are removed here, and numbers again on the server (report_error).
 */
const VERSION = '2026.12.10'
let sent = 0

export function cleanErrorText(text: string): string {
  return text
    .replace(/[“"'‘][^“”"'‘’]{0,200}[”"'’]/g, '"…"')
    .replace(/[^\s@]+@[^\s@]+/g, '…@…')
    .replace(/\b[A-Za-z]{0,5}\d[\d\s-]{2,}\d[A-Za-z]?\b/g, '####')
    .slice(0, 400)
}

export function reportError(error: unknown) {
  if (sent >= 20) return // per page load
  const name = (error as { name?: string })?.name ?? 'Error'
  if (name === 'NeedGoogle' || (error as { constructor?: { name?: string } })?.constructor?.name === 'NeedGoogle') return
  sent++
  const message = cleanErrorText(`${name}: ${(error as Error)?.message ?? String(error)}`)
  void supabase.rpc('report_error', {
    p_page: window.location.pathname,
    p_message: message,
    p_version: VERSION,
    p_browser: navigator.userAgent.slice(0, 150),
  })
}

export function installErrorReports() {
  window.addEventListener('error', (e) => reportError(e.error ?? e.message))
  window.addEventListener('unhandledrejection', (e) => reportError(e.reason))
}
