// Verifies the Supabase migrations in an embedded PostgreSQL (PGlite), without Docker or a Supabase project.
// Run with:  npm run db:verify
//
// The server holds no document data (docs/design-v3.md). These checks prove it: the only tables are profiles and
// error_reports, each user reaches only their own profile, error reports are cleaned and admin-only, and an account
// can delete itself.
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

const here = dirname(fileURLToPath(import.meta.url))
const db = new PGlite()
let passed = 0
let failed = 0
function check(name, ok, detail = '') {
  if (ok) {
    passed++
    console.log(`  ✓ ${name}`)
  } else {
    failed++
    console.log(`  ✗ ${name}${detail ? `\n      ${detail}` : ''}`)
  }
}
const one = async (sql, params) => (await db.query(sql, params)).rows[0]
const all = async (sql, params) => (await db.query(sql, params)).rows
async function expectError(name, fn, pattern) {
  try {
    await fn()
    check(name, false, 'expected an error, but it succeeded')
  } catch (e) {
    const ok = pattern ? pattern.test(e.message) : true
    check(name, ok, ok ? '' : `unexpected error: ${e.message}`)
  }
}
async function as(userId, fn) {
  const claims = JSON.stringify({ sub: userId, role: 'authenticated', aal: 'aal1' })
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${userId}', false), set_config('request.jwt.claims', '${claims}', false);`)
  try {
    return await fn()
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);`)
  }
}
const asAnon = async (fn) => {
  await db.exec(`set role anon`)
  try {
    return await fn()
  } finally {
    await db.exec(`reset role`)
  }
}

console.log('\nApplying migrations')
await db.exec(readFileSync(join(here, 'supabase-stubs.sql'), 'utf8'))
for (const file of readdirSync(join(here, '..', 'migrations')).filter((f) => f.endsWith('.sql')).sort()) {
  try {
    await db.exec(readFileSync(join(here, '..', 'migrations', file), 'utf8'))
  } catch (e) {
    console.log(`  ✗ ${file}: ${e.message}`)
    process.exit(1)
  }
  console.log(`  ✓ ${file}`)
}

// ---------------------------------------------------------------------------
console.log('\nNo document data on the server')
const tables = (await all(`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`)).map((r) => r.table_name)
check('only two tables: error_reports, profiles', tables.join(',') === 'error_reports,profiles', tables.join(','))
const noRls = await all(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`)
check('every table has row rules', noRls.length === 0, noRls.map((r) => r.relname).join(','))
const cols = (await all(`select column_name from information_schema.columns where table_schema = 'public' and table_name = 'profiles' order by ordinal_position`)).map((r) => r.column_name)
check('profiles hold no document fields', cols.join(',') === 'id,display_name,drive_email,is_admin,created_at,updated_at', cols.join(','))

// ---------------------------------------------------------------------------
console.log('\nSign-up and own profile')
const signUp = async (email, meta) => (await one(`insert into auth.users (email, raw_user_meta_data) values ($1, $2::jsonb) returning id`, [email, JSON.stringify(meta ?? {})])).id
const A = await signUp('asha@example.com', { full_name: 'Asha Patil' })
const B = await signUp('bhavesh@example.com', { name: 'Bhavesh K' })
const C = await signUp('chitra@example.com')
check('a profile is made at sign-up, with the name given', (await one(`select display_name from profiles where id = $1`, [A])).display_name === 'Asha Patil')
check('Google sign-up name used too', (await one(`select display_name from profiles where id = $1`, [B])).display_name === 'Bhavesh K')
check('no name: the part of the email before @', (await one(`select display_name from profiles where id = $1`, [C])).display_name === 'chitra')
check('nobody is admin by sign-up', (await one(`select count(*)::int c from profiles where is_admin`)).c === 0)
const seenByA = await as(A, () => all(`select id from profiles`))
check('a user sees only their own profile', seenByA.length === 1 && seenByA[0].id === A)
await as(A, () => db.query(`update profiles set display_name = 'Asha', drive_email = 'asha.docs@example.com' where id = $1`, [A]))
check('a user changes their own name and Drive account', (await one(`select drive_email from profiles where id = $1`, [A])).drive_email === 'asha.docs@example.com')
const other = await as(A, () => db.query(`update profiles set display_name = 'x' where id = $1`, [B]))
check('…but not anyone else’s', other.affectedRows === 0)
await expectError('a user cannot make themselves admin', () => as(A, () => db.query(`update profiles set is_admin = true where id = $1`, [A])), /admin flag/)
await expectError('a user cannot delete profile rows', () => as(A, () => db.query(`delete from profiles where id = $1`, [A])), /permission denied/)
await expectError('signed-out visitors read nothing', () => asAnon(() => db.query(`select * from profiles`)), /permission denied/)

// ---------------------------------------------------------------------------
console.log('\nError reports')
await as(A, () => db.query(`select report_error('/documents/0f8fad5b-d9cb-469f-a165-70867728950e', 'Cannot read Aadhaar 1234 5678 9012 or PAN ABCDE1234F, passport Z1234567, status 404', 'v1', 'Chrome')`))
const rep = await one(`select page, message from error_reports order by id desc limit 1`)
check('page ids are removed', rep.page === '/documents/:id', rep.page)
check('numbers in the error text are masked', !/1234|5678|9012|ABCDE|Z123/.test(rep.message) && /status 404/.test(rep.message), rep.message)
await expectError('nobody writes error reports directly', () => as(A, () => db.query(`insert into error_reports (page, message) values ('x', 'y')`)), /permission denied/)
check('a user cannot read error reports', (await as(A, () => all(`select * from error_reports`))).length === 0)
for (let i = 0; i < 40; i++) await as(B, () => db.query(`select report_error('/', 'loop')`))
check('at most 30 reports an hour per account', (await one(`select count(*)::int c from error_reports where user_id = $1`, [B])).c === 30)
check('signed-out visitors cannot report', await asAnon(() => db.query(`select report_error('/', 'x')`)).then(() => false, () => true))
await db.query(`insert into error_reports (user_id, page, message, occurred_at) values ($1, '/old', 'old', now() - interval '91 days'), ($1, '/recent', 'recent', now() - interval '89 days')`, [A])
await as(A, () => db.query(`select report_error('/', 'new')`))
const kept = (await all(`select page from error_reports where user_id = $1`, [A])).map((r) => r.page)
check('reports older than 90 days are removed', !kept.includes('/old') && kept.includes('/recent') && kept.length === 3, JSON.stringify(kept))
await db.query(`delete from error_reports where user_id = $1 and page in ('/recent', '/')`, [A])

// ---------------------------------------------------------------------------
console.log('\nAdmin page')
await expectError('a normal user cannot see the admin numbers', () => as(A, () => db.query(`select admin_stats()`)), /Only the platform admin/)
await db.query(`update profiles set is_admin = true where id = $1`, [C])
const stats = (await as(C, () => one(`select admin_stats() v`))).v
check('admin sees counts only', stats.accounts === 3 && stats.drive_connected === 1 && stats.new_last_7_days === 3 && stats.errors_last_7_days === 31 && Array.isArray(stats.weeks), JSON.stringify(stats))
check('admin reads the error reports', (await as(C, () => all(`select * from error_reports`))).length === 31)
check('admin still sees only their own profile (no list of users)', (await as(C, () => all(`select id from profiles`))).length === 1)

// ---------------------------------------------------------------------------
console.log('\nDelete my account')
await as(B, () => db.query(`select delete_my_account()`))
check('the login is gone', !(await one(`select 1 x from auth.users where id = $1`, [B])))
check('their profile is gone', !(await one(`select 1 x from profiles where id = $1`, [B])))
check('their error reports are gone', (await one(`select count(*)::int c from error_reports where user_id = $1`, [B])).c === 0)
check('other accounts untouched', (await one(`select count(*)::int c from profiles`)).c === 2)
await expectError('signed out: cannot delete', () => asAnon(() => db.query(`select delete_my_account()`)), /permission denied/)

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
