import { formatDate } from '@/lib/format'
import type { DocRow } from '@/types'

/**
 * Shows only the last 4 letters / digits of a document number; spaces and dashes stay so the shape is familiar:
 * "1234 5678 9012" → "XXXX XXXX 9012", "ABCDE1234F" → "XXXXXX234F".
 */
export function maskNumber(value: string): string {
  const total = [...value].filter((c) => /[\p{L}\p{N}]/u.test(c)).length
  let seen = 0
  return [...value]
    .map((c) => {
      if (!/[\p{L}\p{N}]/u.test(c)) return c
      seen++
      return seen > total - 4 ? c : 'X'
    })
    .join('')
}

export type ExpiryTone = 'expired' | 'soon' | 'ok' | 'none'

/** how close a document is to its expiry date (soon = within `soonDays`) */
export function expiryTone(daysLeft: number | null, soonDays = 30): ExpiryTone {
  if (daysLeft === null || daysLeft === undefined) return 'none'
  if (daysLeft < 0) return 'expired'
  if (daysLeft <= soonDays) return 'soon'
  return 'ok'
}

/** "Expired 3 days ago", "Expires today", "Expires in 20 days", "Valid till 12-03-2027" */
export function expiryText(d: Pick<DocRow, 'days_left' | 'expiry_date'>): string | null {
  if (d.days_left === null || d.days_left === undefined || !d.expiry_date) return null
  const n = d.days_left
  if (n < -1) return `Expired ${-n} days ago`
  if (n === -1) return 'Expired yesterday'
  if (n === 0) return 'Expires today'
  if (n === 1) return 'Expires tomorrow'
  if (n <= 30) return `Expires in ${n} days`
  return `Valid till ${formatDate(d.expiry_date)}`
}

/** a document needs attention: current, and expired or expiring within 30 days */
export const needsAttention = (d: Pick<DocRow, 'status' | 'days_left'>) => d.status === 'current' && d.days_left !== null && d.days_left <= 30

/** route key for the Family (no person) tile */
export const FAMILY = 'family'
export const personKey = (memberId: string | null) => memberId ?? FAMILY
export const personPath = (memberId: string | null) => `/people/${personKey(memberId)}`
