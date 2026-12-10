/*
 * Dates: the database stores real DATE / TIMESTAMPTZ values and the app passes them around
 * as ISO "YYYY-MM-DD". Only what people SEE is formatted, always as DD-MM-YYYY.
 */

const pad = (n: number) => String(n).padStart(2, '0')
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

function isRealDate(y: number, m: number, d: number): boolean {
  return y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= new Date(y, m, 0).getDate()
}

/** True for a full https link (files are Google Drive links: Share → Copy link). */
export function isLink(value: string | null | undefined): value is string {
  return !!value && /^https:\/\/\S+$/.test(value)
}

/** True for a valid ISO calendar date "YYYY-MM-DD". */
export function isIsoDate(value: string | null | undefined): value is string {
  const m = value ? ISO_DATE.exec(value) : null
  return !!m && isRealDate(+m[1], +m[2], +m[3])
}

/**
 * Display format for every date in the app: "2026-07-27" → "27-07-2026".
 * Plain dates are reformatted without a Date object (no time-zone shift);
 * timestamps are shown in the browser's local time zone.
 */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const m = ISO_DATE.exec(value)
  if (m) return `${m[3]}-${m[2]}-${m[1]}`
  const t = new Date(value)
  if (Number.isNaN(t.getTime())) return value
  return `${pad(t.getDate())}-${pad(t.getMonth() + 1)}-${t.getFullYear()}`
}

/** Timestamp → "27-07-2026, 05:30 pm" (local time). */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—'
  const t = new Date(value)
  if (Number.isNaN(t.getTime())) return value
  return `${formatDate(value)}, ${t.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`
}

/**
 * Reads a typed date. Always DAY first: "05-12-2026" (or 05/12/2026, 5.12.2026) = 5 December 2026.
 * Returns ISO "YYYY-MM-DD", or null when it is not a complete, real date.
 */
export function parseDisplayDate(text: string): string | null {
  const m = /^\s*(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\s*$/.exec(text)
  if (!m) return null
  const [d, mo, y] = [+m[1], +m[2], +m[3]]
  return isRealDate(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null
}

/** Today's date in the browser's time zone as YYYY-MM-DD. */
export function todayISO(): string {
  const now = new Date()
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })

/** 190000 → "₹1,90,000". Empty values show as "—". */
export function formatINR(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  const n = Number(value)
  return Number.isFinite(n) ? inr.format(n) : '—'
}

const inrPaise = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** With paise, for bills: 21570.4 → "₹21,570.40". */
export function formatINRPaise(value: number | null | undefined): string {
  return value === null || value === undefined || !Number.isFinite(value) ? '—' : inrPaise.format(value)
}

