import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { reminderDates, type VaultData } from '@/store/rules'

/*
 * Expiry reminders (opt-in, docs/step-2-design.md section 1).
 *   · Settings → Reminders saves on/off, days before, phone and/or email (public.reminder_settings_save).
 *   · While they are on, every time the DocVault opens or changes, the app sends ONLY the expiry dates with a count
 *     (rules.reminderDates) to public.reminder_dates_save. Never ids, names, types, people or numbers.
 *   · Phone notifications: public/sw.js + this device's push address (public.push_subscribe). On an iPhone only in
 *     the app added to the Home Screen (iOS 16.4 or newer).
 *   · The server function "send-reminders" sends them every morning after 9:00 in the user's time zone.
 */

export interface ReminderSettings {
  enabled: boolean
  days_before: number[]
  by_push: boolean
  by_email: boolean
  time_zone: string
  devices: number
  dates: number
}
export const DAY_CHOICES: { days: number; label: string }[] = [
  { days: 30, label: '30 days before' },
  { days: 15, label: '15 days before' },
  { days: 7, label: '7 days before' },
  { days: 3, label: '3 days before' },
  { days: 1, label: '1 day before' },
  { days: 0, label: 'On the day' },
]

// what this browser already knows (cleared when another person signs in)
let cache: { user: string; settings: ReminderSettings } | null = null
let lastSent: { user: string; key: string } | null = null

const currentUser = async () => (await supabase.auth.getSession()).data.session?.user.id ?? null
const timeZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata'
  } catch {
    return 'Asia/Kolkata'
  }
}

export async function loadReminderSettings(force = false): Promise<ReminderSettings | null> {
  const user = await currentUser()
  if (!user) return null
  if (!force && cache?.user === user) return cache.settings
  const { data, error } = await supabase.rpc('reminder_settings_get')
  if (error) throw new Error(error.message)
  cache = { user, settings: data as ReminderSettings }
  return cache.settings
}

export async function saveReminderSettings(s: Pick<ReminderSettings, 'enabled' | 'days_before' | 'by_push' | 'by_email'>): Promise<void> {
  const { error } = await supabase.rpc('reminder_settings_save', { p_enabled: s.enabled, p_days_before: s.days_before, p_by_push: s.by_push, p_by_email: s.by_email, p_time_zone: timeZone() })
  if (error) throw new Error(error.message)
  lastSent = null
  cache = null
}

/** While reminders are on: sends the expiry dates (and only those) when they changed. */
export async function syncReminderDates(v: VaultData): Promise<void> {
  const user = await currentUser()
  if (!user) return
  const s = await loadReminderSettings()
  if (!s?.enabled) return
  const list = reminderDates(v)
  const key = JSON.stringify(list)
  if (lastSent?.user === user && lastSent.key === key) return
  const { error } = await supabase.rpc('reminder_dates_save', { p_dates: list })
  if (error) throw new Error(error.message)
  lastSent = { user, key }
  if (cache?.user === user) cache.settings = { ...cache.settings, dates: list.length }
}

// ---------------------------------------------------------------------------------------------------------------------
// this device
// ---------------------------------------------------------------------------------------------------------------------
export type PushState = 'unsupported' | 'install' | 'blocked' | 'off' | 'on'

const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

export async function pushState(): Promise<PushState> {
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  if (!supported) return isIos() && !standalone() ? 'install' : 'unsupported'
  if (Notification.permission === 'denied') return 'blocked'
  const reg = await navigator.serviceWorker.getRegistration('/')
  const sub = await reg?.pushManager.getSubscription()
  return sub && Notification.permission === 'granted' ? 'on' : 'off'
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const s = atob(base64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (base64url.length % 4)) % 4))
  const out = new Uint8Array(new ArrayBuffer(s.length))
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

function deviceName(): string {
  const ua = navigator.userAgent
  const os = /android/i.test(ua) ? 'Android' : isIos() ? 'iPhone / iPad' : /windows/i.test(ua) ? 'Windows' : /mac os/i.test(ua) ? 'Mac' : /linux/i.test(ua) ? 'Linux' : 'Device'
  const browser = /edg\//i.test(ua) ? 'Edge' : /chrome|crios/i.test(ua) ? 'Chrome' : /firefox|fxios/i.test(ua) ? 'Firefox' : /safari/i.test(ua) ? 'Safari' : 'browser'
  return `${os} · ${browser}`
}

async function callFunction<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('send-reminders', { body })
  if (error) {
    let message: string | undefined
    if (error instanceof FunctionsHttpError) message = ((await (error.context as Response).json().catch(() => null)) as { error?: string } | null)?.error
    throw new Error(message || 'Reminders could not be reached on the server. Please try again.')
  }
  const r = data as { ok?: boolean; error?: string } & T
  if (!r?.ok) throw new Error(r?.error || 'Something went wrong. Please try again.')
  return r
}

/** Asks permission (call straight from a button press) and saves this device for notifications. */
export async function turnOnPush(): Promise<void> {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error(permission === 'denied' ? 'Notifications are blocked. Allow them for DocVault in the browser or phone settings, then try again.' : 'Allow notifications to get reminders on this device.')
  const { data: saved, error } = await supabase.rpc('push_public_key')
  if (error) throw new Error(error.message)
  const publicKey = (saved as string | null) ?? (await callFunction<{ publicKey: string }>({ action: 'setup' })).publicKey
  const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
  await navigator.serviceWorker.ready
  let sub = await reg.pushManager.getSubscription()
  const want = keyBytes(publicKey)
  const have = sub?.options.applicationServerKey ? new Uint8Array(sub.options.applicationServerKey) : null
  if (sub && have && (have.length !== want.length || have.some((b, i) => b !== want[i]))) {
    await sub.unsubscribe()
    sub = null
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: want })
  const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } }
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) throw new Error('This browser did not give a notification address. Try Chrome.')
  const { error: saveError } = await supabase.rpc('push_subscribe', { p_endpoint: json.endpoint, p_p256dh: json.keys.p256dh, p_auth: json.keys.auth, p_device: deviceName() })
  if (saveError) throw new Error(saveError.message)
  cache = null
}

/** Stops notifications on this device (also before signing out). */
export async function turnOffPush(): Promise<void> {
  if (!('serviceWorker' in navigator)) return
  const reg = await navigator.serviceWorker.getRegistration('/')
  const sub = await reg?.pushManager.getSubscription()
  if (!sub) return
  await supabase.rpc('push_unsubscribe', { p_endpoint: sub.endpoint })
  await sub.unsubscribe()
  cache = null
}

/** A test reminder to this person's devices and/or email. */
export async function sendTestReminder(): Promise<{ pushed: number; emailed: boolean }> {
  return callFunction<{ pushed: number; emailed: boolean }>({ action: 'test' })
}
