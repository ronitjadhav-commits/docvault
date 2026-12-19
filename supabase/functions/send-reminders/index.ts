// Supabase Edge Function "send-reminders": DocVault expiry reminders (docs/step-2-design.md section 1).
//
//   · POST with header x-run-key = the Vault key "reminders_run_key": the hourly run (pg_cron, supabase/setup/
//     reminders-cron.sql). Sends what reminders_due() says is due (first run after 9:00 in each user's time zone) to
//     the user's phones (Web Push) and/or email, and records each step so it is never sent twice.
//   · POST {"action":"setup"} with a signed-in user's token: makes the Web Push keys the first time, returns the
//     public key (the app needs it to turn notifications on).
//   · POST {"action":"test"} with a signed-in user's token: a test reminder to that user's own phones / email.
//
// The server knows only dates and counts, so every message says only that: "2 documents expire on 05-01-2027".
// Deployed with "Verify JWT" OFF: the hourly run has no user; both ways are checked here.
//
// One file on purpose (it can be pasted into the Supabase dashboard). Everything above Deno.serve is plain code that
// the tests (tests/reminders.test.ts) run in Node too.
//
// Secrets (Supabase → Edge Functions → Secrets), never in git:
//   SMTP_PASS  the Gmail app password of the sender (without it, emails are skipped; phone notifications still work)
//   SMTP_USER  the sender address (default docvault8@gmail.com)   APP_URL  the website (default docvault-app.pages.dev)

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Promise<Response>): void } | undefined

// ---------------------------------------------------------------------------------------------------------------------
// the words
// ---------------------------------------------------------------------------------------------------------------------
export interface DueItem {
  expires_on: string // YYYY-MM-DD
  how_many: number
  days_before: number
}
export interface Notice {
  title: string
  body: string
  lines: string[]
  url: string
  tag: string
}

/** 2027-01-05 → 05-01-2027 */
export const ddmmyyyy = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}-${m}-${y}`
}
const when = (days: number) => (days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`)
const docs = (n: number) => (n === 1 ? '1 document' : `${n} documents`)

export function buildNotice(items: DueItem[], localDay: string): Notice {
  const sorted = [...items].sort((a, b) => a.expires_on.localeCompare(b.expires_on))
  const lines = sorted.map((i) =>
    i.days_before === 0 ? `${docs(i.how_many)} ${i.how_many === 1 ? 'expires' : 'expire'} today (${ddmmyyyy(i.expires_on)})` : `${docs(i.how_many)} ${i.how_many === 1 ? 'expires' : 'expire'} on ${ddmmyyyy(i.expires_on)} (${when(i.days_before)})`,
  )
  const total = sorted.reduce((n, i) => n + i.how_many, 0)
  const title =
    sorted.length === 1
      ? `${total === 1 ? 'A document' : `${total} documents`} ${sorted[0].days_before === 0 ? (total === 1 ? 'expires today' : 'expire today') : `${total === 1 ? 'expires' : 'expire'} ${when(sorted[0].days_before)}`}`
      : `${total} documents expiring soon`
  return { title, body: `${lines.join('\n')}\nOpen DocVault to see which.`, lines, url: '/expiring', tag: `docvault-${localDay}` }
}

export function testNotice(): Notice {
  return { title: 'DocVault test reminder', body: 'Reminders work on this device. Real reminders say only the date, never the document.', lines: ['Reminders work. Real reminders say only the date, never the document.'], url: '/settings#reminders', tag: 'docvault-test' }
}

export function emailText(n: Notice, appUrl: string): string {
  return [
    ...n.lines,
    '',
    `See which documents: ${appUrl}/expiring`,
    '',
    '—',
    'You get this because you turned on reminders in DocVault (Settings → Reminders). You can turn them off there at any time.',
    'DocVault never sends document names, numbers or files to its server: this email knows only the dates.',
  ].join('\n')
}

/** rows of reminders_due() → one notice per user */
export interface DueRow extends DueItem {
  user_id: string
  email: string | null
  by_push: boolean
  by_email: boolean
  local_day: string
}
export function groupByUser(rows: DueRow[]) {
  const users = new Map<string, { user_id: string; email: string | null; by_push: boolean; by_email: boolean; local_day: string; items: DueItem[] }>()
  for (const r of rows) {
    const u = users.get(r.user_id) ?? { user_id: r.user_id, email: r.email, by_push: r.by_push, by_email: r.by_email, local_day: String(r.local_day).slice(0, 10), items: [] }
    u.items.push({ expires_on: String(r.expires_on).slice(0, 10), how_many: r.how_many, days_before: r.days_before })
    users.set(r.user_id, u)
  }
  return [...users.values()]
}

// ---------------------------------------------------------------------------------------------------------------------
// Web Push with WebCrypto only: the message is encrypted for the phone (RFC 8291 / 8188 "aes128gcm") and the request is
// signed with the app's VAPID key (RFC 8292). No outside service other than the phone's own push service.
// ---------------------------------------------------------------------------------------------------------------------
export interface PushTarget {
  endpoint: string
  p256dh: string
  auth: string
}
export interface Vapid {
  publicKey: string
  privateKey: string
  subject: string
}
const enc = new TextEncoder()

export function b64u(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export function unb64u(text: string): Uint8Array<ArrayBuffer> {
  const s = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4))
  const out = new Uint8Array(new ArrayBuffer(s.length))
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}
function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(parts.reduce((n, p) => n + p.length, 0)))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
async function hmac(key: Uint8Array<ArrayBuffer>, data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data))
}

/** new Web Push keys: public = 65-byte P-256 point, private = 32-byte scalar (both base64url) */
export async function makeVapidKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
  const publicKey = b64u(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)))
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
  return { publicKey, privateKey: jwk.d! }
}

export async function encryptFor(target: PushTarget, payload: Uint8Array, salt = crypto.getRandomValues(new Uint8Array(16))): Promise<Uint8Array<ArrayBuffer>> {
  const uaPublic = unb64u(target.p256dh)
  const authSecret = unb64u(target.auth)
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error('bad p256dh key')
  if (authSecret.length < 16) throw new Error('bad auth secret')
  if (payload.length > 3800) throw new Error('message too long')
  const local = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey))
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, local.privateKey, 256))
  const prkKey = await hmac(authSecret, shared)
  const ikm = (await hmac(prkKey, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic, new Uint8Array([1])))).slice(0, 32)
  const prk = await hmac(new Uint8Array(salt), ikm)
  const cek = (await hmac(prk, concat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16)
  const nonce = (await hmac(prk, concat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12)
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(payload, new Uint8Array([2]))))
  const header = new Uint8Array(new ArrayBuffer(16 + 4 + 1))
  header.set(salt, 0)
  new DataView(header.buffer).setUint32(16, 4096)
  header[20] = asPublic.length
  return concat(header, asPublic, sealed)
}

export async function vapidHeader(endpoint: string, vapid: Vapid, nowMs = Date.now()): Promise<string> {
  const pub = unb64u(vapid.publicKey)
  if (pub.length !== 65 || pub[0] !== 4) throw new Error('bad VAPID public key')
  const jwk: JsonWebKey = { kty: 'EC', crv: 'P-256', d: vapid.privateKey, x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), ext: true }
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const body = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(nowMs / 1000) + 12 * 3600, sub: vapid.subject })))
  const signature = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${body}`)))
  return `vapid t=${head}.${body}.${b64u(signature)}, k=${vapid.publicKey}`
}

export type PushResult = { ok: true } | { ok: false; gone: boolean; status: number; detail: string }

export async function sendPush(target: PushTarget, message: unknown, vapid: Vapid, fetcher: typeof fetch = fetch): Promise<PushResult> {
  const url = new URL(target.endpoint)
  if (url.protocol !== 'https:') return { ok: false, gone: true, status: 0, detail: 'not https' }
  const r = await fetcher(target.endpoint, {
    method: 'POST',
    headers: { Authorization: await vapidHeader(target.endpoint, vapid), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(20 * 3600), Urgency: 'normal' },
    body: await encryptFor(target, enc.encode(JSON.stringify(message))),
  })
  if (r.status >= 200 && r.status < 300) return { ok: true }
  const detail = (await r.text().catch(() => '')).slice(0, 300)
  return { ok: false, gone: r.status === 404 || r.status === 410, status: r.status, detail }
}

// ---------------------------------------------------------------------------------------------------------------------
// the server function
// ---------------------------------------------------------------------------------------------------------------------
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-run-key',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

interface Device extends PushTarget {
  id: number
  user_id: string
  failures: number
}

function serviceKey(env: (n: string) => string | undefined): string {
  const legacy = env('SUPABASE_SERVICE_ROLE_KEY')
  if (legacy) return legacy
  try {
    const keys = JSON.parse(env('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>
    return keys.default ?? Object.values(keys)[0] ?? ''
  } catch {
    return ''
  }
}

async function handle(req: Request, env: (n: string) => string | undefined): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json(405, { ok: false, error: 'Method not allowed' })
  const base = env('SUPABASE_URL')
  const key = serviceKey(env)
  if (!base || !key) return json(500, { ok: false, error: 'Reminders are not set up on the server.' })
  const appUrl = (env('APP_URL') || 'https://docvault-app.pages.dev').replace(/\/+$/, '')
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }

  const rest = async (path: string, init: RequestInit = {}) => {
    const r = await fetch(`${base}/rest/v1/${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } })
    if (!r.ok) throw new Error(`${path.split('?')[0]}: ${r.status} ${(await r.text()).slice(0, 200)}`)
    const text = await r.text()
    return text ? JSON.parse(text) : null
  }
  const rpc = (name: string, args: unknown) => rest(`rpc/${name}`, { method: 'POST', body: JSON.stringify(args) })
  const secret = async (name: string) => ((await rpc('push_secret', { p_name: name })) as string | null) ?? ''

  const vapidKeys = async (): Promise<Vapid> => {
    let publicKey = await secret('vapid_public_key')
    let privateKey = await secret('vapid_private_key')
    if (!publicKey || !privateKey) {
      const made = await makeVapidKeys()
      await rpc('push_save_keys', { p_public: made.publicKey, p_private: made.privateKey })
      publicKey = await secret('vapid_public_key')
      privateKey = await secret('vapid_private_key')
    }
    return { publicKey, privateKey, subject: appUrl }
  }

  const sendEmail = async (to: string, n: Notice) => {
    const pass = env('SMTP_PASS')
    if (!pass) return false
    const user = env('SMTP_USER') || 'docvault8@gmail.com'
    // Supabase blocks outgoing port 587; Gmail takes SSL on 465
    const nodemailer = (await import('npm:nodemailer@6.9.16')).default
    const mail = nodemailer.createTransport({ host: env('SMTP_HOST') || 'smtp.gmail.com', port: Number(env('SMTP_PORT') || 465), secure: true, auth: { user, pass } })
    await mail.sendMail({ from: `DocVault <${user}>`, to, subject: n.title, text: emailText(n, appUrl) })
    return true
  }

  const pushTo = async (devices: Device[], n: Notice, vapid: Vapid) => {
    let delivered = 0
    for (const d of devices) {
      const r = await sendPush(d, { title: n.title, body: n.body, url: n.url, tag: n.tag }, vapid).catch((e) => ({ ok: false as const, gone: false, status: 0, detail: String(e) }))
      if (r.ok) {
        delivered++
        await rest(`push_devices?id=eq.${d.id}`, { method: 'PATCH', body: JSON.stringify({ last_sent_at: new Date().toISOString(), failures: 0 }) })
      } else if (r.gone || d.failures >= 9) {
        await rest(`push_devices?id=eq.${d.id}`, { method: 'DELETE' })
      } else {
        await rest(`push_devices?id=eq.${d.id}`, { method: 'PATCH', body: JSON.stringify({ failures: d.failures + 1 }) })
      }
    }
    return delivered
  }
  const devicesOf = async (userIds: string[]) =>
    userIds.length ? ((await rest(`push_devices?select=id,user_id,endpoint,p256dh,auth,failures&user_id=in.(${userIds.join(',')})`)) as Device[]) : []

  try {
    const runKey = req.headers.get('x-run-key') ?? ''
    if (runKey) {
      const expected = await secret('reminders_run_key')
      if (!expected || runKey !== expected) return json(401, { ok: false, error: 'Wrong run key.' })
      const users = groupByUser((await rpc('reminders_due', { p_now: new Date().toISOString() })) as DueRow[])
      if (!users.length) return json(200, { ok: true, users: 0 })
      const vapid = await vapidKeys()
      const devices = await devicesOf(users.filter((u) => u.by_push).map((u) => u.user_id))
      let sent = 0
      for (const u of users) {
        const n = buildNotice(u.items, u.local_day)
        const pushed = u.by_push ? await pushTo(devices.filter((d) => d.user_id === u.user_id), n, vapid) : 0
        const emailed = u.by_email && u.email ? await sendEmail(u.email, n).catch((e) => (console.error('email', e), false)) : false
        if (pushed > 0 || emailed) {
          sent++
          await rest('reminders_sent', {
            method: 'POST',
            headers: { Prefer: 'resolution=ignore-duplicates' },
            body: JSON.stringify(u.items.map((i) => ({ user_id: u.user_id, expires_on: i.expires_on, days_before: i.days_before }))),
          })
        }
      }
      return json(200, { ok: true, users: users.length, sent })
    }

    // a signed-in user
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    const who = token.split('.').length === 3 ? await fetch(`${base}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${token}` } }) : null
    const user = who?.ok ? ((await who.json()) as { id?: string }) : null
    if (!user?.id) return json(401, { ok: false, error: 'Please sign in again.' })
    const action = ((await req.json().catch(() => ({}))) as { action?: string }).action

    if (action === 'setup') return json(200, { ok: true, publicKey: (await vapidKeys()).publicKey })
    if (action === 'test') {
      const start = (await rpc('reminder_test_start', { p_user: user.id })) as { ok: boolean; error?: string; by_push?: boolean; by_email?: boolean; email?: string }
      if (!start.ok) return json(400, { ok: false, error: start.error })
      const n = testNotice()
      const devices = start.by_push ? await devicesOf([user.id]) : []
      const pushed = devices.length ? await pushTo(devices, n, await vapidKeys()) : 0
      const emailed = start.by_email && start.email ? await sendEmail(start.email, n).catch((e) => (console.error('email', e), false)) : false
      if (!pushed && !emailed) {
        const why = start.by_push && !devices.length ? 'Notifications are not turned on on any of your devices yet.' : start.by_email && !env('SMTP_PASS') ? 'Email reminders are not set up on the server yet.' : 'The test reminder could not be delivered.'
        return json(400, { ok: false, error: why })
      }
      return json(200, { ok: true, pushed, emailed })
    }
    return json(400, { ok: false, error: 'Unknown action.' })
  } catch (e) {
    console.error(e)
    return json(500, { ok: false, error: 'The reminders could not be sent. Please try again.' })
  }
}

export { handle }
if (typeof Deno !== 'undefined') Deno.serve((req) => handle(req, (n) => Deno!.env.get(n)))
