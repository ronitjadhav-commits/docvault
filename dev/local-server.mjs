// LOCAL TESTING ONLY. A stand-in for Supabase (sign up, sign in with email or "Google", 2-step codes, the database
// API over the REAL migrations in PGlite) and a pretend Google (Drive with separate accounts, its own keys).
// Nothing is saved: stopping it forgets everything. Tokens are not signed. Never put real documents in it.
//
//   npm run local                 empty, one demo account
//   npm run local -- --sample     the demo account has a sample family (Ronit, Mom, Dad) in its pretend Drive
//
// Then run the app against it:
//   VITE_SUPABASE_URL=http://localhost:54420 VITE_SUPABASE_PUBLISHABLE_KEY=local-anon \
//   VITE_GOOGLE_CLIENT_ID=local VITE_GOOGLE_API=http://localhost:54420/__google npx vite --port 5210
import http from 'node:http'
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const R = await import(pathToFileURL(join(ROOT, 'src/store/rules.ts')).href)

export const DEMO_EMAIL = 'ronit@example.com'
export const DEMO_PASSWORD = 'DocVault@2026'

// ---------------------------------------------------------------------------------------------------------------------
// TOTP (RFC 6238), as an authenticator app makes it
// ---------------------------------------------------------------------------------------------------------------------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const b32encode = (buf) => {
  let bits = ''
  for (const b of buf) bits += b.toString(2).padStart(8, '0')
  let out = ''
  for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)]
  return out
}
const b32decode = (s) => {
  let bits = ''
  for (const c of s.replace(/=+$/, '').toUpperCase()) bits += B32.indexOf(c).toString(2).padStart(5, '0')
  const out = []
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2))
  return Buffer.from(out)
}
export function totp(secret, at = Date.now()) {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)))
  const h = createHmac('sha1', b32decode(secret)).update(counter).digest()
  const o = h[h.length - 1] & 15
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

// ---------------------------------------------------------------------------------------------------------------------
export async function startLocal({ port = 54420, sample = false, quiet = false } = {}) {
  const base = `http://localhost:${port}`
  // plain dates stay "YYYY-MM-DD", as the real Supabase API sends them
  const db = new PGlite({ parsers: { 1082: (value) => value } })
  await db.exec(readFileSync(join(ROOT, 'supabase/tests/supabase-stubs.sql'), 'utf8'))
  for (const f of readdirSync(join(ROOT, 'supabase/migrations')).filter((x) => x.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(join(ROOT, 'supabase/migrations', f), 'utf8'))
  }
  let chain = Promise.resolve()
  const locked = (fn) => {
    const p = chain.then(fn, fn)
    chain = p.catch(() => {})
    return p
  }
  const svc = (sql, args) => locked(() => db.query(sql, args))

  // ---- tokens (not signed: local only)
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const token = (claims) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600 * 8, ...claims })}.bG9jYWw`
  const claimsOf = (req) => {
    const t = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '') || String(req.headers.apikey ?? '')
    try {
      return JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString())
    } catch {
      return { role: 'anon' }
    }
  }

  // ---- accounts
  const logins = new Map() // id -> { password, provider, last, created }
  async function makeLogin(email, password, fullName, provider = 'email') {
    const u = (await db.query(`insert into auth.users (email, raw_user_meta_data) values ($1, jsonb_build_object('full_name', $2::text)) returning id`, [email, fullName])).rows[0]
    logins.set(u.id, { password, provider, last: null, created: new Date().toISOString() })
    return u.id
  }
  const findLogin = async (email) => (await svc(`select id from auth.users where lower(email) = lower($1)`, [email])).rows[0]?.id ?? null
  const factorsOf = async (id) => (await svc(`select id, friendly_name, factor_type, status, created_at from auth.mfa_factors where user_id = $1 order by created_at`, [id])).rows
  const userObj = async (id) => {
    const u = (await svc(`select id, email, raw_user_meta_data from auth.users where id = $1`, [id])).rows[0]
    const provider = logins.get(id)?.provider ?? 'email'
    return {
      id: u.id,
      aud: 'authenticated',
      role: 'authenticated',
      email: u.email,
      email_confirmed_at: new Date().toISOString(),
      app_metadata: { provider, providers: [provider] },
      user_metadata: u.raw_user_meta_data ?? {},
      identities: [{ id: u.id, provider, identity_data: { email: u.email } }],
      factors: (await factorsOf(id)).map((f) => ({ ...f, created_at: new Date(f.created_at).toISOString(), updated_at: new Date(f.created_at).toISOString() })),
      created_at: logins.get(id)?.created,
      updated_at: new Date().toISOString(),
    }
  }
  const session = async (id, aal) => {
    const u = await userObj(id)
    logins.get(id).last = new Date().toISOString()
    return {
      access_token: token({ sub: id, email: u.email, role: 'authenticated', aud: 'authenticated', aal, amr: [{ method: logins.get(id).provider === 'google' ? 'oauth' : 'password', timestamp: Math.floor(Date.now() / 1000) }], session_id: id }),
      token_type: 'bearer',
      expires_in: 28800,
      expires_at: Math.floor(Date.now() / 1000) + 28800,
      refresh_token: `r.${id}.${aal}`,
      user: u,
    }
  }

  async function asCaller(claims, fn) {
    return locked(async () => {
      await db.exec('begin')
      try {
        if (claims.role === 'authenticated' && claims.sub) {
          await db.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true), set_config('role', 'authenticated', true)`, [claims.sub, JSON.stringify(claims)])
        } else await db.exec(`set local role anon`)
        const r = await fn()
        await db.exec('commit')
        return r
      } catch (e) {
        await db.exec('rollback')
        throw e
      }
    })
  }

  // ---- helpers
  const ident = (s) => {
    if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw Object.assign(new Error(`bad identifier ${s}`), { status: 400 })
    return `"${s}"`
  }
  const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Content-Range' }
  const send = (res, status, body, headers = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json', ...CORS, ...headers })
    res.end(body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body))
  }
  const readBody = (req) =>
    new Promise((ok) => {
      const parts = []
      req.on('data', (c) => parts.push(c))
      req.on('end', () => ok(Buffer.concat(parts)))
    })
  const val = (v) => (v === null || v === undefined ? null : typeof v === 'object' ? JSON.stringify(v) : String(v))

  // every request body that reached DocVault's (pretend) server, for the "nothing leaks" tests
  const seen = []

  function where(params, args) {
    const conds = []
    for (const [k, v] of params) {
      if (['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'].includes(k)) continue
      const m = /^(eq|neq|is|gt|gte|lt|lte)\.(.*)$/s.exec(v)
      if (!m) throw Object.assign(new Error(`unsupported filter ${k}=${v}`), { status: 400 })
      const [, op, raw] = m
      if (op === 'is') conds.push(`${ident(k)} is ${raw === 'null' ? 'null' : raw === 'true' ? 'true' : 'false'}`)
      else {
        args.push(raw)
        conds.push(`${ident(k)} ${{ eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' }[op]} $${args.length}`)
      }
    }
    return conds.length ? ` where ${conds.join(' and ')}` : ''
  }
  const selectList = (s) => (!s || s.trim() === '*' ? '*' : s.split(',').map((c) => ident(c.trim())).join(', '))

  async function rest(req, res, url, claims, raw) {
    const path = url.pathname.replace('/rest/v1/', '')
    const prefer = req.headers.prefer ?? ''
    const single = (req.headers.accept ?? '').includes('vnd.pgrst.object')
    const params = [...url.searchParams.entries()]
    const body = req.method === 'GET' || req.method === 'DELETE' || req.method === 'HEAD' ? null : JSON.parse(raw.toString() || 'null')
    const out = await asCaller(claims, async () => {
      if (path.startsWith('rpc/')) {
        const entries = Object.entries(body ?? {})
        const call = `public.${ident(path.slice(4))}(${entries.map(([k], i) => `${ident(k)} => $${i + 1}`).join(', ')})`
        const r = await db.query(`select ${call} as v`, entries.map(([, v]) => val(v)))
        return { rows: r.rows[0]?.v === undefined ? null : r.rows[0].v, rpc: true }
      }
      const args = []
      if (req.method === 'GET' || req.method === 'HEAD') {
        let sql = `select ${selectList(url.searchParams.get('select'))} from public.${ident(path)}${where(params, args)}`
        const order = url.searchParams.get('order')
        if (order) sql += ' order by ' + order.split(',').map((o) => `${ident(o.split('.')[0])} ${o.includes('.desc') ? 'desc' : 'asc'}`).join(', ')
        if (url.searchParams.get('limit')) sql += ` limit ${Number(url.searchParams.get('limit'))}`
        const rows = (await db.query(sql, args)).rows
        return { rows, count: rows.length }
      }
      const ret = /return=representation/.test(prefer) ? ` returning ${selectList(url.searchParams.get('select'))}` : ''
      if (req.method === 'PATCH') {
        const cols = Object.keys(body)
        const setSql = cols.map((c) => (args.push(val(body[c])), `${ident(c)} = $${args.length}`)).join(', ')
        const r = await db.query(`update public.${ident(path)} set ${setSql}${where(params, args)}${ret}`, args)
        return { rows: r.rows, count: r.affectedRows }
      }
      if (req.method === 'POST') {
        const rows = Array.isArray(body) ? body : [body]
        const cols = Object.keys(rows[0])
        const valuesSql = rows.map((r) => `(${cols.map((c) => (args.push(val(r[c])), `$${args.length}`)).join(', ')})`).join(', ')
        const r = await db.query(`insert into public.${ident(path)} (${cols.map(ident).join(', ')}) values ${valuesSql}${ret}`, args)
        return { rows: r.rows, count: r.affectedRows, created: true }
      }
      if (req.method === 'DELETE') {
        const r = await db.query(`delete from public.${ident(path)}${where(params, args)}${ret}`, args)
        return { rows: r.rows, count: r.affectedRows }
      }
      throw Object.assign(new Error('method'), { status: 405 })
    })
    const headers = /count=exact/.test(prefer) ? { 'Content-Range': `0-${Math.max(0, out.count - 1)}/${out.count}` } : {}
    if (req.method === 'HEAD') return send(res, 200, undefined, headers)
    if (out.rpc) return out.rows === null ? send(res, 204, undefined) : send(res, 200, JSON.stringify(out.rows))
    if (req.method !== 'GET' && !/return=representation/.test(prefer)) return send(res, out.created ? 201 : 204, undefined, headers)
    if (single) {
      if (out.rows.length !== 1) return send(res, 406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `The result contains ${out.rows.length} rows`, hint: null })
      return send(res, 200, out.rows[0], headers)
    }
    return send(res, out.created ? 201 : 200, out.rows, headers)
  }

  // ---- auth (sign up, sign in, "Google", 2-step)
  const pkceCodes = new Map()
  const withSession = (redirectTo, s) => {
    const hash = new URLSearchParams({ access_token: s.access_token, refresh_token: s.refresh_token, expires_in: String(s.expires_in), expires_at: String(s.expires_at), token_type: 'bearer' })
    return `${redirectTo.split('#')[0]}#${hash}`
  }
  async function auth(req, res, url, claims, raw) {
    const p = url.pathname.replace('/auth/v1', '')
    const body = () => JSON.parse(raw.toString() || '{}')
    let m
    if (p === '/signup' && req.method === 'POST') {
      const { email, password, data } = body()
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return send(res, 400, { code: 'validation_failed', msg: 'Unable to validate email address: invalid format' })
      if (!password || password.length < 8) return send(res, 422, { code: 'weak_password', msg: 'Password should be at least 8 characters.' })
      if (await findLogin(email)) return send(res, 422, { code: 'user_already_exists', msg: 'User already registered' })
      const id = await locked(() => makeLogin(email.toLowerCase(), password, data?.full_name ?? null))
      return send(res, 200, await session(id, 'aal1')) // the local copy confirms the email at once
    }
    if (p === '/token' && url.searchParams.get('grant_type') === 'password') {
      const { email, password } = body()
      const id = await findLogin(email)
      const l = id && logins.get(id)
      if (!l || l.password !== password) return send(res, 400, { code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials' })
      return send(res, 200, await session(id, 'aal1'))
    }
    if (p === '/token' && url.searchParams.get('grant_type') === 'pkce') {
      const id = pkceCodes.get(body().auth_code)
      pkceCodes.delete(body().auth_code)
      if (!id) return send(res, 400, { code: 'flow_state_not_found', msg: 'invalid flow state' })
      return send(res, 200, await session(id, 'aal1'))
    }
    if (p === '/token' && url.searchParams.get('grant_type') === 'refresh_token') {
      const [, id, aal] = String(body().refresh_token).split('.')
      if (!logins.has(id)) return send(res, 400, { code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' })
      return send(res, 200, await session(id, aal === 'aal2' ? 'aal2' : 'aal1'))
    }
    // "Continue with Google": a pretend Google account chooser
    if (p === '/authorize') {
      const to = (url.searchParams.get('redirect_to') ?? 'http://localhost:5210/').replace(/"/g, '&quot;')
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      return res.end(`<!doctype html><meta name=viewport content="width=device-width"><title>Pretend Google</title>
<body style="font-family:sans-serif;max-width:360px;margin:60px auto;padding:0 16px"><h2>Pretend Google (local test)</h2><p>Choose an account to continue to DocVault</p>
<form action="/auth/v1/google-done"><input type=hidden name=redirect_to value="${to}"><input type=hidden name=pkce value="${url.searchParams.get('code_challenge') ? '1' : ''}">
<input name=email value="${DEMO_EMAIL}" style="width:100%;padding:8px" id=google-email><br><br><button style="padding:8px 16px" id=google-continue>Continue</button></form></body>`)
    }
    if (p === '/google-done') {
      const email = String(url.searchParams.get('email') ?? '').trim().toLowerCase()
      let id = await findLogin(email)
      if (!id) id = await locked(() => makeLogin(email, randomUUID(), email.split('@')[0], 'google'))
      const to = url.searchParams.get('redirect_to') ?? 'http://localhost:5210/'
      if (url.searchParams.get('pkce')) {
        // the PKCE way: back with ?code=…, which the app exchanges for a session
        const code = randomUUID()
        pkceCodes.set(code, id)
        const back = new URL(to)
        back.searchParams.set('code', code)
        res.writeHead(302, { Location: back.toString() })
        return res.end()
      }
      res.writeHead(302, { Location: withSession(to, await session(id, 'aal1')) })
      return res.end()
    }
    if (p === '/logout') return send(res, 204)
    if (p === '/recover') return send(res, 200, {})
    if (!claims.sub || !logins.has(claims.sub)) return send(res, 401, { code: 'no_authorization', msg: 'This endpoint requires a valid Bearer token' })
    const me = claims.sub
    if (p === '/user' && req.method === 'GET') return send(res, 200, await userObj(me))
    if (p === '/user' && req.method === 'PUT') {
      const b = body()
      if (b.password) {
        if (b.password.length < 8) return send(res, 422, { code: 'weak_password', msg: 'Password should be at least 8 characters.' })
        if (b.password === logins.get(me).password) return send(res, 422, { code: 'same_password', msg: 'New password should be different from the old password.' })
        logins.get(me).password = b.password
      }
      return send(res, 200, await userObj(me))
    }
    if (p === '/factors' && req.method === 'POST') {
      const b = body()
      const secret = b32encode(randomBytes(20))
      const f = (await svc(`insert into auth.mfa_factors (user_id, friendly_name, factor_type, status, secret) values ($1, $2, 'totp', 'unverified', $3) returning id`, [me, b.friendly_name ?? null, secret])).rows[0]
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><rect width="160" height="160" fill="#eee"/><text x="80" y="84" text-anchor="middle" font-size="12">local test: type the key</text></svg>`
      return send(res, 200, { id: f.id, type: 'totp', friendly_name: b.friendly_name ?? null, totp: { qr_code: svg, secret, uri: `otpauth://totp/DocVault?secret=${secret}` } })
    }
    if ((m = /^\/factors\/([^/]+)\/challenge$/.exec(p))) return send(res, 200, { id: randomUUID(), type: 'totp', expires_at: Math.floor(Date.now() / 1000) + 300 })
    if ((m = /^\/factors\/([^/]+)\/verify$/.exec(p))) {
      const { code } = body()
      const f = (await svc(`select id, secret from auth.mfa_factors where id = $1 and user_id = $2`, [m[1], me])).rows[0]
      if (!f) return send(res, 404, { code: 'mfa_factor_not_found', msg: 'Factor not found' })
      const now = Date.now()
      if (![now - 30_000, now, now + 30_000].some((t) => totp(f.secret, t) === String(code ?? '').trim())) return send(res, 422, { code: 'mfa_verification_failed', msg: 'Invalid TOTP code entered' })
      await svc(`update auth.mfa_factors set status = 'verified' where id = $1`, [f.id])
      return send(res, 200, await session(me, 'aal2'))
    }
    if ((m = /^\/factors\/([^/]+)$/.exec(p)) && req.method === 'DELETE') {
      if ((await factorsOf(me)).some((f) => f.status === 'verified') && claims.aal !== 'aal2') return send(res, 403, { code: 'insufficient_aal', msg: 'AAL2 required' })
      await svc(`delete from auth.mfa_factors where id = $1 and user_id = $2`, [m[1], me])
      return send(res, 200, { id: m[1] })
    }
    return send(res, 404, { msg: `no auth route ${req.method} ${p}` })
  }

  // ---- pretend Google Drive: one store per Google account; a key opens only its own account's files
  const g = { files: new Map(), tokens: new Map(), next: 1 }
  const gfile = (account, f) => {
    // byApp: made by DocVault (drive.file sees it); other files only after the user picked them (granted)
    const row = { id: `g${g.next++}`, account, name: f.name, mimeType: f.mimeType ?? 'application/octet-stream', parents: f.parents ?? [], trashed: false, appProperties: f.appProperties ?? {}, data: f.data ?? null, version: 1, byApp: f.byApp ?? true, granted: false, owner: f.owner ?? account }
    g.files.set(row.id, row)
    return row
  }
  const metaOf = (f) => ({ id: f.id, name: f.name, mimeType: f.mimeType, parents: f.parents, trashed: f.trashed, version: String(f.version), size: String(f.data?.length ?? 0), ownedByMe: f.owner === f.account, capabilities: { canEdit: f.owner === f.account, canRename: f.owner === f.account } })
  // a picked folder: assumed here to open what is inside it too (the real Google may not; the app then says so)
  const grantedVia = (f, n = 0) => f.granted || (n < 20 && f.parents.some((pid) => { const pf = g.files.get(pid); return pf && grantedVia(pf, n + 1) }))
  const visible = (f, account) => f.account === account && (f.byApp || grantedVia(f))
  function matches(f, q) {
    const prop = /appProperties has \{ key='([^']+)' and value='([^']+)' \}/.exec(q)
    if (prop && f.appProperties[prop[1]] !== prop[2]) return false
    if (/trashed=false/.test(q) && f.trashed) return false
    const parent = /'([^']+)' in parents/.exec(q)
    if (parent && !f.parents.includes(parent[1])) return false
    return true
  }
  async function google(req, res, url, raw) {
    const p = url.pathname.replace('/__google', '')
    let m
    if (p === '/gis-token') {
      const { hint } = JSON.parse(raw.toString() || '{}')
      const t = `gtok-${randomBytes(8).toString('hex')}`
      g.tokens.set(t, String(hint || 'someone@example.com').toLowerCase())
      return send(res, 200, { access_token: t, expires_in: 3600, scope: 'https://www.googleapis.com/auth/drive.file' })
    }
    // tests: a file the user already has in their Drive (not made by DocVault); sharedBy: someone else owns it
    if (p === '/user-file' && req.method === 'POST') {
      const b = JSON.parse(raw.toString())
      const acc = String(b.account).toLowerCase()
      let home = [...g.files.values()].find((f) => f.account === acc && f.name === 'My Drive' && !f.byApp)
      home ??= gfile(acc, { name: 'My Drive', mimeType: 'application/vnd.google-apps.folder', byApp: false })
      if (b.folder) {
        const folder = [...g.files.values()].find((f) => f.account === acc && f.name === b.folder && !f.byApp && f.parents.includes(home.id))
        home = folder ?? gfile(acc, { name: b.folder, mimeType: 'application/vnd.google-apps.folder', parents: [home.id], byApp: false })
      }
      if (b.mimeType === 'application/vnd.google-apps.folder') return send(res, 200, { id: home.id })
      const f = gfile(acc, { name: b.name, mimeType: b.mimeType, parents: [home.id], data: Buffer.from(b.data ?? '', 'base64'), byApp: false, owner: b.sharedBy ?? acc })
      return send(res, 200, { id: f.id })
    }
    if (p === '/tree') return send(res, 200, [...g.files.values()].map(({ data, ...f }) => ({ ...f, size: data?.length ?? 0 })))
    if (p === '/expire-keys') {
      g.tokens.clear()
      return send(res, 200, {})
    }
    const account = g.tokens.get((req.headers.authorization ?? '').replace(/^Bearer\s+/i, ''))
    if (!account) return send(res, 401, { error: { code: 401, message: 'Invalid Credentials' } })
    // drive.file and one account: for this key, nothing else exists
    const own = (id) => {
      const f = g.files.get(id)
      return f && visible(f, account) ? f : null
    }
    // the pretend file picker (Google's real picker shows the whole Drive; picking grants DocVault those files)
    if (p === '/picker-list') return send(res, 200, [...g.files.values()].filter((f) => f.account === account && !f.byApp && !f.trashed && f.name !== 'My Drive').map(metaOf))
    if (p === '/picker-grant' && req.method === 'POST') {
      for (const id of JSON.parse(raw.toString()).ids ?? []) {
        const f = g.files.get(id)
        if (f && f.account === account) f.granted = true
      }
      return send(res, 200, {})
    }
    if ((m = /^\/drive\/v3\/files\/([^/]+)\/copy$/.exec(p)) && req.method === 'POST') {
      const f = own(decodeURIComponent(m[1]))
      if (!f) return send(res, 404, { error: { message: 'File not found' } })
      const meta = JSON.parse(raw.toString() || '{}')
      if (meta.parents?.some((x) => !own(x))) return send(res, 404, { error: { message: 'File not found' } })
      return send(res, 200, metaOf(gfile(account, { name: meta.name ?? f.name, mimeType: f.mimeType, parents: meta.parents ?? [], data: f.data })))
    }
    if (p === '/drive/v3/about') return send(res, 200, { user: { emailAddress: account, displayName: account.split('@')[0] } })
    if (p === '/drive/v3/files' && req.method === 'GET') {
      const q = url.searchParams.get('q') ?? ''
      return send(res, 200, { files: [...g.files.values()].filter((f) => visible(f, account) && matches(f, q)).map(metaOf) })
    }
    if (p === '/drive/v3/files' && req.method === 'POST') {
      const meta = JSON.parse(raw.toString() || '{}')
      if (meta.parents?.some((x) => !own(x))) return send(res, 404, { error: { message: 'File not found' } })
      return send(res, 200, metaOf(gfile(account, meta)))
    }
    if (p === '/upload/drive/v3/files' && req.method === 'POST') {
      const boundary = /boundary=([^;]+)/.exec(req.headers['content-type'] ?? '')[1]
      const parts = raw.toString('latin1').split(`--${boundary}`).slice(1, -1)
      const meta = JSON.parse(Buffer.from(parts[0].split('\r\n\r\n').slice(1).join('\r\n\r\n').trim(), 'latin1').toString('utf8'))
      if (meta.parents?.some((x) => !own(x))) return send(res, 404, { error: { message: 'File not found' } })
      const head = parts[1].indexOf('\r\n\r\n')
      const data = Buffer.from(parts[1].slice(head + 4, parts[1].length - 2), 'latin1')
      return send(res, 200, metaOf(gfile(account, { ...meta, data })))
    }
    if ((m = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(p)) && req.method === 'PATCH') {
      const f = own(decodeURIComponent(m[1]))
      if (!f) return send(res, 404, { error: { message: 'File not found' } })
      f.data = raw
      f.version++
      return send(res, 200, metaOf(f))
    }
    if ((m = /^\/drive\/v3\/files\/([^/]+)$/.exec(p))) {
      const f = own(decodeURIComponent(m[1]))
      if (!f) return send(res, 404, { error: { message: 'File not found' } })
      if (req.method === 'GET' && url.searchParams.get('alt') === 'media') {
        res.writeHead(200, { 'Content-Type': f.mimeType, ...CORS })
        return res.end(f.data ?? Buffer.alloc(0))
      }
      if (req.method === 'GET') return send(res, 200, metaOf(f))
      if (req.method === 'PATCH') {
        const patch = JSON.parse(raw.toString() || '{}')
        const add = url.searchParams.get('addParents')
        const remove = url.searchParams.get('removeParents')
        if (add && !own(add)) return send(res, 404, { error: { message: 'File not found' } })
        if ((add || remove || patch.name) && f.owner !== f.account) return send(res, 403, { error: { code: 403, message: 'The user does not have sufficient permissions for this file.', errors: [{ reason: 'insufficientFilePermissions' }] } })
        if (patch.trashed !== undefined) f.trashed = patch.trashed
        if (patch.name) f.name = patch.name
        if (remove) f.parents = f.parents.filter((x) => !remove.split(',').includes(x))
        if (add && !f.parents.includes(add)) f.parents.push(add)
        f.version++
        return send(res, 200, metaOf(f))
      }
    }
    return send(res, 404, { error: { message: `pretend Google: no route ${req.method} ${p}` } })
  }

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { ...CORS, 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,HEAD,OPTIONS' })
      return res.end()
    }
    const url = new URL(req.url, base)
    const claims = claimsOf(req)
    try {
      const raw = await readBody(req)
      if (url.pathname.startsWith('/auth/v1/') || url.pathname.startsWith('/rest/v1/')) seen.push({ path: url.pathname + url.search, body: raw.toString('utf8') })
      if (url.pathname.startsWith('/auth/v1/')) return await auth(req, res, url, claims, raw)
      if (url.pathname.startsWith('/rest/v1/')) return await rest(req, res, url, claims, raw)
      if (url.pathname.startsWith('/__google/')) return await google(req, res, url, raw)
      // pretend "send-reminders" function (the real one: supabase/functions/send-reminders, tested in tests/reminders.test.ts)
      if (url.pathname === '/functions/v1/send-reminders' && req.method === 'POST') {
        seen.push({ path: url.pathname, body: raw.toString('utf8') })
        if (!claims?.sub) return send(res, 401, { ok: false, error: 'Please sign in again.' })
        const { action } = JSON.parse(raw.toString() || '{}')
        if (action === 'setup') return send(res, 200, { ok: true, publicKey: 'BLocalPretendKey' + 'A'.repeat(71) })
        if (action === 'test') {
          const start = (await svc(`select reminder_test_start($1) v`, [claims.sub])).rows[0].v
          if (!start.ok) return send(res, 400, { ok: false, error: start.error })
          return send(res, 200, { ok: true, pushed: 0, emailed: !!start.by_email })
        }
        return send(res, 400, { ok: false, error: 'Unknown action.' })
      }
      if (url.pathname === '/__seen') return send(res, 200, seen)
      if (url.pathname === '/__sql' && req.method === 'POST') {
        const { sql, args } = JSON.parse(raw.toString())
        return send(res, 200, (await svc(sql, args)).rows)
      }
      return send(res, 404, { message: `no route ${req.method} ${url.pathname}` })
    } catch (e) {
      if (!quiet) console.error(`${req.method} ${url.pathname}: ${e.message}`)
      return send(res, e.status ?? 400, { message: e.message, code: e.code ?? '', details: e.detail ?? null, hint: null })
    }
  })

  const DEMO = await locked(() => makeLogin(DEMO_EMAIL, DEMO_PASSWORD, 'Ronit Jadhav'))
  await svc(`update profiles set is_admin = true where id = $1`, [DEMO])
  if (sample) {
    buildSample(gfile, DEMO_EMAIL)
    await svc(`update profiles set drive_email = $2 where id = $1`, [DEMO, DEMO_EMAIL])
  }

  await new Promise((ok) => server.listen(port, '127.0.0.1', ok))
  return {
    url: base,
    anonKey: 'local-anon',
    google: g,
    seen,
    sql: svc,
    close: () => new Promise((ok) => server.close(ok)),
  }
}

/** a sample family in the demo account's pretend Drive, made with the app's own rules */
function buildSample(gfile, account) {
  const day = (n) => new Date(Date.parse(`${R.todayIST()}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
  const v = R.emptyVault()
  const cat = (n) => v.categories.find((c) => c.name === n).id
  const type = (n) => v.types.find((t) => t.name === n).id
  const base = { type_id: null, doc_number: null, issue_date: null, expiry_date: null, issued_by: null, amount: null, notes: null }
  const ronit = R.saveMember(v, null, { name: 'Ronit', relation: 'self' })
  const mom = R.saveMember(v, null, { name: 'Mom', relation: 'mother' })
  const dad = R.saveMember(v, null, { name: 'Dad', relation: 'father' })
  const doc = (member, c, t, title, f = {}) => R.createDocument(v, { ...base, member_id: member, category_id: cat(c), type_id: t ? type(t) : null, title, ...f })
  const passport = doc(ronit, 'Identity', 'Passport', 'Passport', { doc_number: 'Z1234567', issue_date: '2017-01-20', expiry_date: day(25), issued_by: 'Passport Office, Pune' })
  doc(ronit, 'Identity', 'Aadhaar', 'Aadhaar', { doc_number: '1234 5678 9012' })
  doc(ronit, 'Identity', 'PAN', 'PAN card', { doc_number: 'ABCDE1234F' })
  doc(ronit, 'Identity', 'Driving Licence', 'Driving Licence', { doc_number: 'MH20 20150012345', expiry_date: day(900), issued_by: 'RTO Aurangabad' })
  doc(ronit, 'Education', 'Degree certificate', 'B.Com degree', { issue_date: '2019-06-15', issued_by: 'Dr. BAMU' })
  doc(ronit, 'Vehicle', 'PUC', 'PUC – MH20 AB 1234', { doc_number: 'PUC-55621', issue_date: day(-170), expiry_date: day(10) })
  doc(ronit, 'Insurance', 'Health insurance', 'Star Health family floater', { doc_number: 'P/211100/01/2026/000123', expiry_date: day(140), amount: 18500, issued_by: 'Star Health' })
  doc(mom, 'Insurance', 'Life insurance', 'LIC Jeevan Anand', { doc_number: '9876543210', expiry_date: day(-4), amount: 24800, issued_by: 'LIC', notes: 'Premium paid every March.' })
  doc(mom, 'Identity', 'Aadhaar', 'Aadhaar', { doc_number: '9876 5432 1098' })
  doc(mom, 'Medical', 'Reports', 'Blood test – Oct 2026', { issue_date: '2026-10-11', issued_by: 'City Lab' })
  doc(dad, 'Identity', 'PAN', 'PAN card', { doc_number: 'PQRSX6789K' })
  doc(dad, 'Bank & Finance', 'FD receipt', 'SBI fixed deposit', { amount: 200000, issue_date: '2025-12-01', expiry_date: day(60), issued_by: 'SBI' })
  const deed = doc(null, 'Property', 'Sale deed', 'Flat sale deed', { issue_date: '2015-04-02', issued_by: 'Sub-registrar, Aurangabad' })
  doc(null, 'Property', 'Property tax receipt', 'Property tax 2026-27', { issue_date: '2026-05-10', amount: 6200 })

  const root = gfile(account, { name: 'DocVault', mimeType: 'application/vnd.google-apps.folder', appProperties: { docvault: 'root' } })
  const folder = (path) => {
    let parent = root.id
    let key = ''
    for (const part of path) {
      key = key ? `${key}/${part}` : part
      if (!v.folders[key]) v.folders[key] = gfile(account, { name: part, mimeType: 'application/vnd.google-apps.folder', parents: [parent] }).id
      parent = v.folders[key]
    }
    return parent
  }
  for (const [d, label, name] of [
    [passport, 'Front', 'passport-front.pdf'],
    [passport, 'Back', 'passport-back.pdf'],
    [deed, null, 'sale-deed.pdf'],
  ]) {
    const place = R.placeFor(v, d, label, name)
    const f = gfile(account, { name: place.name, mimeType: 'application/pdf', parents: [folder(place.path)], data: Buffer.from(`%PDF-1.4\n% sample: ${name}\n`) })
    R.addFile(v, { document_id: d, label, file_name: name, drive_file_id: f.id, url: null, mime_type: 'application/pdf', size_bytes: f.data.length })
  }
  gfile(account, { name: 'DocVault data (do not edit).json', mimeType: 'application/json', parents: [root.id], appProperties: { docvault: 'data' }, data: Buffer.from(JSON.stringify(v)) })
}

// ---------------------------------------------------------------------------------------------------------------------
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const sample = process.argv.includes('--sample')
  const s = await startLocal({ port: Number(process.env.PORT ?? 54420), sample })
  console.log(`DocVault local stand-in on ${s.url}${sample ? ' (demo account has a sample family)' : ''}`)
  console.log(`Demo account: ${DEMO_EMAIL} / ${DEMO_PASSWORD} (also the admin). Anyone can sign up; nothing is kept after stopping.`)
}
