// Expiry reminders: what the app sends (dates only), the words of the messages, Web Push encryption, and the server
// function end to end with a pretend database and push service. Run: node tests/reminders.test.ts
import { b64u, buildNotice, ddmmyyyy, emailText, encryptFor, groupByUser, handle, makeVapidKeys, testNotice, unb64u, vapidHeader, type DueRow } from '../supabase/functions/send-reminders/index.ts'
import { emptyVault, reminderDates } from '../src/store/rules.ts'

let passed = 0
let failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++
  else failed++
  console.log(`  ${ok ? '✓' : '✗'} ${name}${ok || detail === undefined ? '' : `  → ${JSON.stringify(detail)}`}`)
}
const enc = new TextEncoder()

// ---------------------------------------------------------------------------------------------------------------------
console.log('What the app sends')
const v = emptyVault()
const doc = (id: string, expiry: string | null, status = 'current', title = 'Passport of Ronit') => ({ id, title, status, expiry_date: expiry, doc_number: 'Z1234567' })
v.documents.push(...([doc('a', '2027-01-05'), doc('b', '2027-01-05', 'current', 'LIC policy'), doc('c', '2027-03-01'), doc('d', '2027-02-01', 'old'), doc('e', null), doc('f', '2026-12-01')] as never[]))
const sent = reminderDates(v, '2026-12-20')
check('current documents from today on: date + count, sorted', JSON.stringify(sent) === JSON.stringify([{ d: '2027-01-05', n: 2 }, { d: '2027-03-01', n: 1 }]), sent)
check('nothing else: no ids, titles or numbers', !/Passport|LIC|Z123|"a"|"b"/.test(JSON.stringify(sent)) && sent.every((x) => Object.keys(x).join() === 'd,n'))
check('old copies and documents without expiry are left out', !sent.some((x) => x.d === '2027-02-01'))

// ---------------------------------------------------------------------------------------------------------------------
console.log('The words')
check('dates as DD-MM-YYYY', ddmmyyyy('2027-01-05') === '05-01-2027')
const one = buildNotice([{ expires_on: '2027-01-05', how_many: 1, days_before: 7 }], '2026-12-29')
check('one document, 7 days', one.title === 'A document expires in 7 days' && one.lines[0] === '1 document expires on 05-01-2027 (in 7 days)' && one.url === '/expiring' && one.tag === 'docvault-2026-12-29', one)
const today = buildNotice([{ expires_on: '2027-01-05', how_many: 2, days_before: 0 }], '2027-01-05')
check('two documents, today', today.title === '2 documents expire today' && today.lines[0] === '2 documents expire today (05-01-2027)', today)
const tomorrow = buildNotice([{ expires_on: '2027-01-06', how_many: 1, days_before: 1 }], '2027-01-05')
check('tomorrow', tomorrow.title === 'A document expires tomorrow', tomorrow)
const many = buildNotice([{ expires_on: '2027-02-04', how_many: 1, days_before: 30 }, { expires_on: '2027-01-06', how_many: 2, days_before: 1 }], '2027-01-05')
check('several dates: soonest first, total in the title', many.title === '3 documents expiring soon' && many.lines[0].includes('06-01-2027') && many.lines[1].includes('04-02-2027 (in 30 days)'), many)
const mail = emailText(many, 'https://docvault-app.pages.dev')
check('email: the dates, a link to the Expiring list, how to turn off', mail.includes('https://docvault-app.pages.dev/expiring') && mail.includes('Settings → Reminders') && mail.includes('04-02-2027'))
check('test message says what real ones contain', /never the document/.test(testNotice().body))
const grouped = groupByUser([
  { user_id: 'u1', email: 'a@example.com', by_push: true, by_email: false, local_day: '2027-01-05', expires_on: '2027-01-06', how_many: 1, days_before: 1 },
  { user_id: 'u2', email: 'b@example.com', by_push: false, by_email: true, local_day: '2027-01-05', expires_on: '2027-01-05', how_many: 1, days_before: 0 },
  { user_id: 'u1', email: 'a@example.com', by_push: true, by_email: false, local_day: '2027-01-05', expires_on: '2027-02-04', how_many: 3, days_before: 30 },
])
check('one message per user', grouped.length === 2 && grouped[0].items.length === 2 && grouped[1].items.length === 1)

// ---------------------------------------------------------------------------------------------------------------------
console.log('Web Push encryption')
async function hmac(key: Uint8Array, data: Uint8Array) {
  const k = await crypto.subtle.importKey('raw', key as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data as BufferSource))
}
const cat = (...p: Uint8Array[]) => {
  const out = new Uint8Array(p.reduce((n, x) => n + x.length, 0))
  let i = 0
  for (const x of p) (out.set(x, i), (i += x.length))
  return out
}
/** a pretend phone: its keys, and how it opens a message (RFC 8291, receiver side) */
async function makePhone() {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  const auth = crypto.getRandomValues(new Uint8Array(16))
  return {
    p256dh: b64u(pub),
    auth: b64u(auth),
    async open(body: Uint8Array) {
      const salt = body.slice(0, 16)
      const idLen = body[20]
      const asPub = body.slice(21, 21 + idLen)
      const asKey = await crypto.subtle.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
      const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, pair.privateKey, 256))
      const ikm = (await hmac(await hmac(auth, shared), cat(enc.encode('WebPush: info\0'), pub, asPub, new Uint8Array([1])))).slice(0, 32)
      const prk = await hmac(salt, ikm)
      const cek = (await hmac(prk, cat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16)
      const nonce = (await hmac(prk, cat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12)
      const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt'])
      const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, body.slice(21 + idLen)))
      return new TextDecoder().decode(plain.slice(0, plain.lastIndexOf(2)))
    },
  }
}
const phone = await makePhone()
const sealed = await encryptFor({ endpoint: 'https://push.example.com/x', p256dh: phone.p256dh, auth: phone.auth }, enc.encode('{"title":"hello"}'))
check('the phone opens the message', (await phone.open(sealed)) === '{"title":"hello"}')
const keys = await makeVapidKeys()
check('new Web Push keys: 65-byte public, 32-byte private', unb64u(keys.publicKey).length === 65 && unb64u(keys.privateKey).length === 32)
const header = await vapidHeader('https://fcm.googleapis.com/fcm/send/abc', { ...keys, subject: 'https://docvault-app.pages.dev' })
const [, token, k] = /^vapid t=([^,]+), k=(.+)$/.exec(header)!
const [h, b, s] = token.split('.')
const pubKey = await crypto.subtle.importKey('raw', unb64u(k), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
const signedOk = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pubKey, unb64u(s), enc.encode(`${h}.${b}`))
const claims = JSON.parse(new TextDecoder().decode(unb64u(b)))
check('the sender signature checks out, for the push service only', signedOk && claims.aud === 'https://fcm.googleapis.com' && claims.sub === 'https://docvault-app.pages.dev')

// ---------------------------------------------------------------------------------------------------------------------
console.log('The server function (pretend database and push service)')
const secrets: Record<string, string> = { reminders_run_key: 'run-key-123' }
const calls: { url: string; method: string; body: string; headers: Record<string, string> }[] = []
let due: DueRow[] = []
const devices = [{ id: 1, user_id: 'u1', endpoint: 'https://push.example.com/phone1', p256dh: phone.p256dh, auth: phone.auth, failures: 0 }, { id: 2, user_id: 'u1', endpoint: 'https://push.example.com/gone', p256dh: phone.p256dh, auth: phone.auth, failures: 0 }]
const delivered: string[] = []
const realFetch = globalThis.fetch
globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = String(input)
  const body = init.body instanceof Uint8Array ? '' : String(init.body ?? '')
  calls.push({ url, method: init.method ?? 'GET', body, headers: (init.headers ?? {}) as Record<string, string> })
  const ok = (x: unknown) => new Response(x === null ? '' : JSON.stringify(x), { status: 200 })
  if (url.includes('/rpc/push_secret')) return ok(secrets[JSON.parse(body).p_name] ?? null)
  if (url.includes('/rpc/push_save_keys')) {
    const a = JSON.parse(body)
    secrets.vapid_public_key ??= a.p_public
    secrets.vapid_private_key ??= a.p_private
    return ok(null)
  }
  if (url.includes('/rpc/reminders_due')) return ok(due)
  if (url.includes('/rpc/reminder_test_start')) return ok({ ok: true, by_push: true, by_email: true, email: 'a@example.com' })
  if (url.includes('/rest/v1/push_devices?select')) return ok(devices)
  if (url.includes('/rest/v1/')) return ok(null)
  if (url.includes('/auth/v1/user')) return (init.headers as Record<string, string>).Authorization === 'Bearer a.b.c' ? ok({ id: 'u1' }) : new Response('{}', { status: 401 })
  if (url === 'https://push.example.com/phone1') {
    delivered.push(await phone.open(init.body as Uint8Array))
    return new Response('', { status: 201 })
  }
  if (url === 'https://push.example.com/gone') return new Response('', { status: 410 })
  return new Response('not found', { status: 404 })
}) as typeof fetch
const env = (n: string) => ({ SUPABASE_URL: 'https://db.example.com', SUPABASE_SERVICE_ROLE_KEY: 'service-key' })[n]
const post = (headers: Record<string, string>, body: unknown = {}) => handle(new Request('https://fn.example.com', { method: 'POST', headers, body: JSON.stringify(body) }), env)

check('wrong run key refused', (await post({ 'x-run-key': 'nope' })).status === 401)
check('nothing due: nothing sent', (await (await post({ 'x-run-key': 'run-key-123' })).json()).users === 0 && delivered.length === 0)
due = [
  { user_id: 'u1', email: 'a@example.com', by_push: true, by_email: false, local_day: '2027-01-05', expires_on: '2027-01-12', how_many: 2, days_before: 7 },
  { user_id: 'u2', email: 'b@example.com', by_push: false, by_email: true, local_day: '2027-01-05', expires_on: '2027-01-05', how_many: 1, days_before: 0 },
]
calls.length = 0
const run = await (await post({ 'x-run-key': 'run-key-123' })).json()
const msg = JSON.parse(delivered[0] ?? '{}')
check('hourly run: the phone gets the dates only', run.ok && msg.title === '2 documents expire in 7 days' && msg.body.includes('12-01-2027') && msg.url === '/expiring', [run, msg])
check('Web Push keys made once, on first use', !!secrets.vapid_public_key && calls.some((c) => c.url.includes('push_save_keys')))
check('a phone that is gone is forgotten', calls.some((c) => c.url.includes('push_devices?id=eq.2') && c.method === 'DELETE'))
const recorded = calls.find((c) => c.url.endsWith('/rest/v1/reminders_sent'))
check('the step is recorded so it is not sent again', !!recorded && JSON.parse(recorded.body)[0].days_before === 7 && JSON.parse(recorded.body).length === 1, recorded?.body)
check('email skipped without the Gmail password; that step stays unsent', run.sent === 1)
check('signed-in actions need a real sign-in', (await post({ Authorization: 'Bearer x.y.z' }, { action: 'setup' })).status === 401)
const setup = await (await post({ Authorization: 'Bearer a.b.c' }, { action: 'setup' })).json()
check('setup gives the app the public key', setup.publicKey === secrets.vapid_public_key)
delivered.length = 0
const test = await (await post({ Authorization: 'Bearer a.b.c' }, { action: 'test' })).json()
check('test reminder reaches the user’s phone', test.ok && test.pushed === 1 && JSON.parse(delivered[0]).title === 'DocVault test reminder', test)
globalThis.fetch = realFetch

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
