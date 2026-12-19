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
const asService = async (fn) => {
  await db.exec(`set role service_role`)
  try {
    return await fn()
  } finally {
    await db.exec(`reset role`)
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
check('only these tables: accounts, error reports, reminders (dates only)', tables.join(',') === 'error_reports,profiles,push_devices,reminder_dates,reminder_settings,reminders_sent', tables.join(','))
const dateCols = (await all(`select column_name from information_schema.columns where table_schema = 'public' and table_name = 'reminder_dates' order by ordinal_position`)).map((r) => r.column_name)
check('reminder dates hold a date and a count, nothing else', dateCols.join(',') === 'user_id,expires_on,how_many', dateCols.join(','))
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
console.log('\nReminders (dates only)')
const defaults = (await as(A, () => one(`select reminder_settings_get() v`))).v
check('off until the user turns them on', defaults.enabled === false && defaults.days_before.join() === '30,7,1,0' && defaults.dates === 0, JSON.stringify(defaults))
const saveDates = (who, list) => as(who, () => one(`select reminder_dates_save($1::jsonb) v`, [JSON.stringify(list)])).then((r) => r.v)
check('while off, no dates are kept', (await saveDates(A, [{ d: '2030-01-05', n: 1 }])) === 0 && (await one(`select count(*)::int c from reminder_dates`)).c === 0)
await expectError('on with neither phone nor email is refused', () => as(A, () => db.query(`select reminder_settings_save(true, '[7]', false, false, 'Asia/Kolkata')`)), /phone notification, email or both/)
await expectError('unknown "days before" refused', () => as(A, () => db.query(`select reminder_settings_save(true, '[10]', true, true, 'Asia/Kolkata')`)), /when to be reminded/)
await as(A, () => db.query(`select reminder_settings_save(true, '[30,7,7,1,0]', true, true, 'Not/AZone')`))
const sA = await one(`select * from reminder_settings where user_id = $1`, [A])
check('saved: days without repeats, unknown time zone → India', sA.enabled && sA.days_before.join() === '30,7,1,0' && sA.time_zone === 'Asia/Kolkata', JSON.stringify(sA))
const today = (await one(`select current_date::text d`)).d
const plus = async (n) => (await one(`select (current_date + $1::int)::text d`, [n])).d
const keptDates = await saveDates(A, [{ d: await plus(7), n: 1 }, { d: await plus(7), n: 2 }, { d: await plus(30), n: 1 }, { d: '2001-01-01', n: 1 }])
check('dates saved, same day added up, long-past dates dropped', keptDates === 2 && (await one(`select how_many from reminder_dates where user_id = $1 and expires_on = $2`, [A, await plus(7)])).how_many === 3)
check('saving again replaces the list', (await saveDates(A, [{ d: await plus(1), n: 1 }, { d: await plus(7), n: 1 }])) === 2 && (await one(`select count(*)::int c from reminder_dates where user_id = $1`, [A])).c === 2)
await expectError('more than 1000 dates refused', () => saveDates(A, Array.from({ length: 1001 }, () => ({ d: today, n: 1 }))), /Too many dates/)
await as(B, () => db.query(`select reminder_settings_save(true, '[0]', false, true, 'Europe/London')`))
await saveDates(B, [{ d: today, n: 1 }])
check('each user sees only their own dates', (await as(A, () => all(`select user_id from reminder_dates`))).every((r) => r.user_id === A))
await expectError('nobody changes dates directly', () => as(A, () => db.query(`insert into reminder_dates values ($1, current_date, 1)`, [A])), /permission denied/)
await expectError('signed-out visitors cannot save dates', () => asAnon(() => db.query(`select reminder_dates_save('[]')`)), /permission denied/)

const p256dh = 'B' + 'x'.repeat(86)
await as(A, () => db.query(`select push_subscribe('https://push.example.com/a1', $1, 'authsecret1234567890', 'Android · Chrome')`, [p256dh]))
for (let i = 0; i < 11; i++) await as(B, () => db.query(`select push_subscribe($1, $2, 'authsecret1234567890', 'x')`, [`https://push.example.com/b${i}`, p256dh]))
check('a phone is saved for its user', (await as(A, () => all(`select endpoint from push_devices`))).length === 1)
check('at most 10 devices per account', (await one(`select count(*)::int c from push_devices where user_id = $1`, [B])).c === 10)
await expectError('a push address must be https', () => as(A, () => db.query(`select push_subscribe('http://x', $1, 'authsecret1234567890', 'x')`, [p256dh])), /check/)

await db.query(`select vault.create_secret('run-key-xyz', 'reminders_run_key')`)
await expectError('a user cannot read the reminder keys', () => as(A, () => db.query(`select push_secret('reminders_run_key')`)), /permission denied/)
check('no public key until the function makes one', (await as(A, () => one(`select push_public_key() v`))).v === null)
await asService(() => db.query(`select push_save_keys('PUBLIC1', 'PRIVATE1')`))
await asService(() => db.query(`select push_save_keys('PUBLIC2', 'PRIVATE2')`))
check('keys are made once and never replaced', (await asService(() => one(`select push_secret('vapid_private_key') v`))).v === 'PRIVATE1')
check('the app gets only the public key', (await as(A, () => one(`select push_public_key() v`))).v === 'PUBLIC1')
await expectError('a user cannot save keys', () => as(A, () => db.query(`select push_save_keys('a', 'b')`)), /permission denied/)

// A is in India (9:00 IST = 03:30 UTC), B in London
const at = async (utcHour) => (await one(`select (current_date + make_interval(hours => $1::int))::timestamptz v`, [utcHour])).v
const due = (when) => asService(() => all(`select * from reminders_due($1)`, [when]))
check('nothing before 9:00 in the user’s time zone', (await due(await at(2))).length === 0)
const dueIndia = (await due(await at(4))).filter((r) => r.user_id === A)
check('India after 9:00: the 7-day and 1-day steps', dueIndia.map((r) => r.days_before).join() === '1,7' && dueIndia[0].email === 'asha@example.com' && dueIndia[0].local_day.toISOString().slice(0, 10) === today, JSON.stringify(dueIndia))
check('London not yet at 04:00 UTC', !(await due(await at(4))).some((r) => r.user_id === B))
check('London after 9:00: due today', (await due(await at(10))).some((r) => r.user_id === B && r.days_before === 0 && r.by_push === false))
const at10 = await at(10)
await asService(() => db.query(`insert into reminders_sent (user_id, expires_on, days_before) select user_id, expires_on, days_before from reminders_due($1) where user_id = $2`, [at10, A]))
check('a step is sent only once', !(await due(await at(11))).some((r) => r.user_id === A))
await expectError('a user cannot ask what is due', () => as(A, () => db.query(`select * from reminders_due()`)), /permission denied/)

const t1 = (await asService(() => one(`select reminder_test_start($1) v`, [A]))).v
const t2 = (await asService(() => one(`select reminder_test_start($1) v`, [A]))).v
check('test message: where to send it, then wait a minute', t1.ok && t1.email === 'asha@example.com' && t1.by_push && !t2.ok, JSON.stringify([t1, t2]))
check('test message: not while reminders are off', (await asService(() => one(`select reminder_test_start($1) v`, [C]))).v.ok === false)

await as(A, () => db.query(`select reminder_settings_save(false, '[30]', true, true, 'Asia/Kolkata')`))
const leftA = await one(`select (select count(*) from reminder_dates where user_id = $1)::int d, (select count(*) from push_devices where user_id = $1)::int p, (select count(*) from reminders_sent where user_id = $1)::int s`, [A])
check('turning off removes their dates, devices and sent steps', leftA.d === 0 && leftA.p === 0 && leftA.s === 0, JSON.stringify(leftA))

// ---------------------------------------------------------------------------
console.log('\nDelete my account')
await as(B, () => db.query(`select delete_my_account()`))
check('the login is gone', !(await one(`select 1 x from auth.users where id = $1`, [B])))
check('their profile is gone', !(await one(`select 1 x from profiles where id = $1`, [B])))
check('their error reports are gone', (await one(`select count(*)::int c from error_reports where user_id = $1`, [B])).c === 0)
check('their reminder dates, settings and devices are gone', (await one(`select (select count(*) from reminder_dates where user_id = $1) + (select count(*) from reminder_settings where user_id = $1) + (select count(*) from push_devices where user_id = $1) c`, [B])).c == 0)
check('other accounts untouched', (await one(`select count(*)::int c from profiles`)).c === 2)
await expectError('signed out: cannot delete', () => asAnon(() => db.query(`select delete_my_account()`)), /permission denied/)

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
