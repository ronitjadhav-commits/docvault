/*
 * Import from Drive (docs/import-design.md): from the text read out of a file, guess what the document is, whose it
 * is, its number and its dates. Pure functions (no browser, no network), so the tests run them on sample texts.
 * Nothing here is ever sent anywhere: it runs on the user's own device.
 */
import type { VaultData } from '../store/rules.ts'

export type Confidence = 'sure' | 'check' | 'none'

export interface Guess {
  /** names as in the starting lists; resolved to the user's own lists by resolve() */
  category: string
  type: string | null
  title: string
  doc_number: string | null
  issue_date: string | null
  expiry_date: string | null
  issued_by: string | null
  /** Front / Back when the page says which side it is */
  side: 'Front' | 'Back' | null
  /** a person-level document (an ID card) or one for the whole family (a sale deed) */
  family: boolean
}

interface Rule {
  category: string
  type: string
  /** any of these words means this type (checked on the cleaned, upper-case text) */
  any: RegExp[]
  /** but not when one of these is there */
  not?: RegExp[]
  family?: boolean
  number?: (t: string) => string | null
  title?: (t: string, number: string | null) => string
  side?: (t: string) => 'Front' | 'Back' | null
  issuedBy?: string
}

const first = (t: string, re: RegExp, group = 1) => re.exec(t)?.[group]?.replace(/\s+/g, ' ').trim() ?? null
const VEHICLE_NO = /\b([A-Z]{2})[\s-]?(\d{1,2})[\s-]?([A-Z]{1,3})[\s-]?(\d{4})\b/
const vehicleNo = (t: string) => {
  const m = VEHICLE_NO.exec(t)
  return m ? `${m[1]}${m[2].padStart(2, '0')}${m[3]}${m[4]}` : null
}
const policyNo = (t: string) => first(t, /POLICY\s*(?:NO|NUMBER|#)\.?\s*[:\-]?\s*([A-Z0-9][A-Z0-9/\-]{5,30})/)
const AADHAAR_NO = /(?<![\d])(\d{4})\s?(\d{4})\s?(\d{4})(?![\d])/

/** Aadhaar: only the last 4 digits are kept (UIDAI's advice; the owner's choice 10-12-2026) */
export const maskAadhaar = (n: string | null) => (n ? `XXXX XXXX ${n.replace(/\D/g, '').slice(-4)}` : null)

/** order matters: the more specific rules come first (an ITR mentions the Income Tax Department too) */
const RULES: Rule[] = [
  { category: 'Bank & Finance', type: 'Form 16', any: [/\bFORM\s*(?:NO\.?\s*)?16\b/] },
  { category: 'Bank & Finance', type: 'ITR', any: [/\bITR[\s-]?V\b/, /INCOME\s*TAX\s*RETURN/, /ACKNOWLEDGEMENT\s*NUMBER/], number: (t) => first(t, /ACKNOWLEDGEMENT\s*NUMBER\s*[:\-]?\s*(\d{10,20})/) },
  {
    category: 'Identity',
    type: 'PAN',
    any: [/PERMANENT\s*ACCOUNT\s*NUMBER/, /INCOME\s*TAX\s*DEPARTMENT/, /आयकर\s*विभाग/],
    number: (t) => first(t, /\b([A-Z]{5}[0-9]{4}[A-Z])\b/),
    title: () => 'PAN card',
    issuedBy: 'Income Tax Department',
  },
  {
    category: 'Identity',
    type: 'Aadhaar',
    any: [/\bAADHAAR\b/, /\bAADHAR\b/, /UNIQUE\s*IDENTIFICATION/, /\bUIDAI\b/, /आधार/],
    number: (t) => {
      // the 16-digit Virtual ID is not the Aadhaar number
      const clean = t.replace(/\bVID\s*[:\-]?\s*[\d\s]{16,20}/g, ' ')
      const m = AADHAAR_NO.exec(clean)
      return m ? maskAadhaar(m[0]) : null
    },
    title: () => 'Aadhaar',
    side: (t) => (/ADDRESS|पत्ता|S\/O|D\/O|W\/O|C\/O/.test(t) && !/\bDOB\b|DATE\s*OF\s*BIRTH|जन्म/.test(t) ? 'Back' : /\bDOB\b|DATE\s*OF\s*BIRTH|YEAR\s*OF\s*BIRTH|\bMALE\b|\bFEMALE\b/.test(t) ? 'Front' : null),
    issuedBy: 'UIDAI',
  },
  {
    category: 'Identity',
    type: 'Passport',
    any: [/\bP<IND/, /REPUBLIC\s*OF\s*INDIA[\s\S]{0,80}PASSPORT|PASSPORT[\s\S]{0,80}REPUBLIC\s*OF\s*INDIA/, /\bPASSPORT\s*NO\b/],
    number: (t) => first(t, /P<IND[A-Z<]+\s+([A-Z][0-9]{7})/) ?? first(t, /PASSPORT\s*NO\.?\s*[:\-]?\s*([A-Z][0-9]{7})/) ?? first(t, /\b([A-Z][0-9]{7})\b/),
    title: () => 'Passport',
    side: (t) => (/\bP<IND/.test(t) || /DATE\s*OF\s*EXPIRY/.test(t) ? 'Front' : /NAME\s*OF\s*FATHER|NAME\s*OF\s*MOTHER|FILE\s*NO|OLD\s*PASSPORT/.test(t) ? 'Back' : null),
  },
  {
    category: 'Identity',
    type: 'Driving Licence',
    any: [/DRIVING\s*LICEN[CS]E/, /\bDL\s*NO\b/, /TRANSPORT\s*DEPARTMENT/, /LICEN[CS]ING\s*AUTHORITY/],
    not: [/REGISTRATION\s*CERTIFICATE/],
    number: (t) => {
      const m = /\b([A-Z]{2})[\s-]?(\d{2})[\s-]?((?:19|20)\d{2})\s?(\d{7})\b/.exec(t)
      return m ? `${m[1]}${m[2]} ${m[3]}${m[4]}` : null
    },
    title: () => 'Driving Licence',
  },
  { category: 'Identity', type: 'Voter ID', any: [/ELECTION\s*COMMISSION/, /\bELECTOR/, /EPIC\s*NO/], number: (t) => first(t, /\b([A-Z]{3}[0-9]{7})\b/), title: () => 'Voter ID', issuedBy: 'Election Commission of India' },
  { category: 'Identity', type: 'Birth certificate', any: [/BIRTH\s*CERTIFICATE/, /CERTIFICATE\s*OF\s*BIRTH/, /जन्म\s*प्रमाण/], title: () => 'Birth certificate' },
  {
    category: 'Vehicle',
    type: 'PUC',
    any: [/POLLUTION\s*UNDER\s*CONTROL/, /\bPUC\s*C?ERTIFICATE\b/, /\bPUCC\b/],
    number: (t) => first(t, /CERTIFICATE\s*(?:SL\.?\s*)?NO\.?\s*[:\-]?\s*([A-Z0-9\-/]{5,25})/),
    title: (t) => (vehicleNo(t) ? `PUC ${vehicleNo(t)}` : 'PUC'),
  },
  {
    category: 'Insurance',
    type: 'Vehicle insurance',
    any: [/(MOTOR|TWO\s*WHEELER|PRIVATE\s*CAR|VEHICLE|COMMERCIAL\s*VEHICLE)[\s\S]{0,200}(POLICY|INSURANCE)/, /(POLICY|INSURANCE)[\s\S]{0,200}(MOTOR|TWO\s*WHEELER|PRIVATE\s*CAR)/],
    number: policyNo,
    title: (t) => (vehicleNo(t) ? `Vehicle insurance ${vehicleNo(t)}` : 'Vehicle insurance'),
  },
  { category: 'Vehicle', type: 'Purchase invoice', any: [/(TAX\s*INVOICE|INVOICE)[\s\S]{0,400}(CHASSIS|ENGINE\s*NO|EX-?SHOWROOM)/], title: (t) => (vehicleNo(t) ? `Vehicle invoice ${vehicleNo(t)}` : 'Vehicle purchase invoice') },
  {
    category: 'Vehicle',
    type: 'RC',
    any: [/REGISTRATION\s*CERTIFICATE/, /CHASSIS\s*NO/, /ENGINE\s*NO/, /\bREGN\.?\s*NO/],
    number: vehicleNo,
    title: (t) => (vehicleNo(t) ? `RC ${vehicleNo(t)}` : 'RC'),
  },
  { category: 'Vehicle', type: 'FASTag', any: [/\bFASTAG\b/], title: (t) => (vehicleNo(t) ? `FASTag ${vehicleNo(t)}` : 'FASTag') },
  { category: 'Insurance', type: 'Health insurance', any: [/(HEALTH|MEDICLAIM|HOSPITALI[SZ]ATION|FAMILY\s*FLOATER)[\s\S]{0,300}(POLICY|INSURANCE)/, /(POLICY|INSURANCE)[\s\S]{0,300}(HEALTH|MEDICLAIM|FAMILY\s*FLOATER)/], number: policyNo, title: () => 'Health insurance' },
  { category: 'Insurance', type: 'Life insurance', any: [/LIFE\s*INSURANCE/, /\bLIC\b[\s\S]{0,200}POLICY/, /JEEVAN/, /TERM\s*(?:LIFE\s*)?PLAN/, /SUM\s*ASSURED/], number: policyNo, title: () => 'Life insurance' },
  { category: 'Insurance', type: 'Home insurance', any: [/(HOME|HOUSEHOLD|FIRE|DWELLING|BHARAT\s*GRIHA)[\s\S]{0,200}(POLICY|INSURANCE)/], family: true, number: policyNo, title: () => 'Home insurance' },
  { category: 'Education', type: '12th marksheet', any: [/HIGHER\s*SECONDARY\s*(?:SCHOOL\s*)?CERTIFICATE/, /\bH\.?\s?S\.?\s?C\.?\b/, /CLASS\s*XII\b/, /\b12TH\b/], title: () => '12th marksheet' },
  { category: 'Education', type: '10th marksheet', any: [/SECONDARY\s*SCHOOL\s*CERTIFICATE/, /\bS\.?\s?S\.?\s?C\.?\b/, /CLASS\s*X\b/, /\b10TH\b/], title: () => '10th marksheet' },
  { category: 'Education', type: 'Degree certificate', any: [/DEGREE\s*OF/, /\bBACHELOR\s*OF/, /\bMASTER\s*OF/, /CONVOCATION/, /HAS\s*BEEN\s*CONFERRED/], title: () => 'Degree certificate' },
  { category: 'Education', type: 'Leaving certificate', any: [/LEAVING\s*CERTIFICATE/, /TRANSFER\s*CERTIFICATE/, /शाळा\s*सोडल्याचा/], title: () => 'Leaving certificate' },
  { category: 'Education', type: 'Marksheets', any: [/STATEMENT\s*OF\s*MARKS/, /MARK\s*SHEET|MARKSHEET|MARKS\s*MEMO/, /GRADE\s*CARD/, /SEMESTER/], title: () => 'Marksheet' },
  { category: 'Property', type: 'Rent agreement', any: [/LEAVE\s*AND\s*LICEN[CS]E/, /RENT(AL)?\s*AGREEMENT/, /\bLICENSOR\b/], family: true, title: () => 'Rent agreement' },
  { category: 'Property', type: 'Index II', any: [/INDEX\s*[-–]?\s*(II|2)\b/, /सूची\s*क्र/], family: true, title: () => 'Index II' },
  { category: 'Property', type: '7/12 extract', any: [/\b7\s*\/\s*12\b/, /सातबारा/, /७\s*\/\s*१२/], family: true, title: () => '7/12 extract' },
  { category: 'Property', type: 'Society share certificate', any: [/SHARE\s*CERTIFICATE[\s\S]{0,200}(SOCIETY|CO-?\s?OPERATIVE)/, /CO-?\s?OPERATIVE\s*HOUSING\s*SOCIETY[\s\S]{0,200}SHARE/], family: true, title: () => 'Society share certificate' },
  { category: 'Property', type: 'Sale deed', any: [/SALE\s*DEED/, /AGREEMENT\s*FOR\s*SALE/, /DEED\s*OF\s*CONVEYANCE/, /CONVEYANCE\s*DEED/], family: true, title: () => 'Sale deed' },
  { category: 'Property', type: 'Property card', any: [/PROPERTY\s*CARD/, /मिळकत\s*पत्रिका/], family: true, title: () => 'Property card' },
  { category: 'Property', type: 'Property tax receipt', any: [/PROPERTY\s*TAX/, /मालमत्ता\s*कर/], family: true, title: () => 'Property tax receipt' },
  { category: 'Property', type: 'Electricity bill', any: [/ELECTRICITY/, /\bMSEDCL\b/, /MAHAVITARAN/, /UNITS\s*CONSUMED/, /CONSUMER\s*NO/], family: true, title: () => 'Electricity bill' },
  { category: 'Bank & Finance', type: 'FD receipt', any: [/FIXED\s*DEPOSIT/, /TERM\s*DEPOSIT/, /\bFDR\b/], title: () => 'Fixed deposit' },
  { category: 'Bank & Finance', type: 'Loan papers', any: [/LOAN\s*AGREEMENT/, /SANCTION\s*LETTER/, /\bEMI\b[\s\S]{0,100}LOAN|LOAN[\s\S]{0,100}\bEMI\b/], title: () => 'Loan papers' },
  { category: 'Bank & Finance', type: 'Investment statement', any: [/MUTUAL\s*FUND/, /CONSOLIDATED\s*ACCOUNT\s*STATEMENT/, /\bFOLIO\b/, /\bNSDL\b|\bCDSL\b/], title: () => 'Investment statement' },
  { category: 'Bank & Finance', type: 'Passbook', any: [/PASSBOOK|PASS\s*BOOK/, /SAVINGS?\s*(BANK\s*)?ACCOUNT/, /\bIFSC\b/], title: () => 'Passbook' },
  { category: 'Medical', type: 'Health card', any: [/AYUSHMAN/, /\bABHA\b/, /HEALTH\s*(ID\s*)?CARD/], title: () => 'Health card' },
  { category: 'Medical', type: 'Vaccination record', any: [/VACCIN/, /\bCOWIN\b/, /IMMUNI[SZ]ATION/], title: () => 'Vaccination record' },
  { category: 'Medical', type: 'Prescriptions', any: [/PRESCRIPTION/, /\bRX\b/], title: () => 'Prescription' },
  { category: 'Medical', type: 'Reports', any: [/LABORATORY|PATHOLOGY|DIAGNOSTIC/, /TEST\s*REPORT/, /H(A)?EMOGLOBIN/, /REFERENCE\s*(RANGE|INTERVAL)/, /\bX-?RAY\b|\bMRI\b|\bCT\s*SCAN\b|ULTRASO(UND|NOGRAPHY)/], title: () => 'Medical report' },
  { category: 'Bills & Warranties', type: 'Warranty card', any: [/WARRANTY/, /GUARANTEE\s*CARD/], title: () => 'Warranty card' },
  { category: 'Bills & Warranties', type: 'Purchase bill', any: [/TAX\s*INVOICE/, /\bINVOICE\s*(NO|NUMBER|DATE)/, /\bBILL\s*NO/, /\bGSTIN\b/], family: true, title: () => 'Purchase bill' },
]

// ---------------------------------------------------------------------------------------------------------------------
// dates
// ---------------------------------------------------------------------------------------------------------------------
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const iso = (y: number, m: number, d: number) => {
  if (y < 100) y += y < 60 ? 2000 : 1900
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2100) return null
  const s = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  return new Date(`${s}T00:00:00Z`).toISOString().startsWith(s) ? s : null
}
/** a date written the Indian way (day first): 12/03/2031, 12-03-31, 12.03.2031, 12 Mar 2031, 12-MAR-2031 */
const DATE = /\b(\d{1,2})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{4}|\d{2})\b|\b(\d{1,2})[\s\-]*(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*[\s\-,]*(\d{4})\b/gi
export function datesIn(text: string): { at: number; iso: string }[] {
  const out: { at: number; iso: string }[] = []
  for (const m of text.matchAll(DATE)) {
    const d = m[1] ? iso(+m[3], +m[2], +m[1]) : iso(+m[6], MONTHS.indexOf(m[5].toUpperCase()) + 1, +m[4])
    if (d) out.push({ at: m.index ?? 0, iso: d })
  }
  return out
}
/** the first date written within a short distance after one of the labels */
function dateAfter(text: string, labels: RegExp): string | null {
  const dates = datesIn(text)
  for (const m of text.matchAll(new RegExp(labels.source, 'g'))) {
    const at = (m.index ?? 0) + m[0].length
    const d = dates.find((x) => x.at >= at && x.at - at < 60)
    if (d) return d.iso
  }
  return null
}
const EXPIRY_LABELS = /DATE\s*OF\s*EXPIRY|EXPIRY\s*DATE|VALID\s*(?:TILL|UP\s*TO|UPTO|UNTIL)|VALIDITY(?:\s*\((?:NT|TR)\))?|EXPIRES?\s*(?:ON)?|REGN\.?\s*VALIDITY|PERIOD\s*OF\s*INSURANCE[\s\S]{0,40}?\bTO\b|POLICY\s*END\s*DATE|END\s*DATE|MATURITY\s*DATE|\bVALID\s*TO\b/
const ISSUE_LABELS = /DATE\s*OF\s*ISSUE|ISSUE\s*DATE|ISSUED\s*ON|DATE\s*OF\s*REGISTRATION|REGN\.?\s*DATE|POLICY\s*START\s*DATE|START\s*DATE|PERIOD\s*OF\s*INSURANCE\s*:?\s*(?:FROM)?|\bVALID\s*FROM\b|\bDATED\b/

/** the date in a passport's machine-readable line: expiry yymmdd after the sex letter */
function passportExpiry(text: string): string | null {
  const m = /([A-Z][0-9]{7})<?\d[A-Z<]{3}(\d{6})\d[MF<](\d{6})\d/.exec(text.replace(/\s+/g, ''))
  return m ? iso(+m[3].slice(0, 2), +m[3].slice(2, 4), +m[3].slice(4, 6)) : null
}

// ---------------------------------------------------------------------------------------------------------------------
// the guess
// ---------------------------------------------------------------------------------------------------------------------
/** upper case, one space, common OCR slips in key words fixed */
export function cleanText(text: string): string {
  return text
    .normalize('NFKC')
    .toUpperCase()
    .replace(/[|]/g, 'I')
    .replace(/[“”"'`]/g, '')
    .replace(/[ \t]+/g, ' ')
}

const HAS_EXPIRY = new Set(['Passport', 'Driving Licence', 'Rent agreement', 'Life insurance', 'Health insurance', 'Vehicle insurance', 'Home insurance', 'RC', 'PUC', 'FD receipt', 'Health card', 'Warranty card'])

export function guessDocument(raw: string): Guess | null {
  const t = cleanText(raw)
  if (t.replace(/\W/g, '').length < 8) return null
  const rule = RULES.find((r) => r.any.some((re) => re.test(t)) && !r.not?.some((re) => re.test(t)))
  if (!rule) return { category: 'Other', type: 'Other', title: 'Document', doc_number: null, issue_date: null, expiry_date: null, issued_by: null, side: null, family: false }
  const number = rule.number?.(t) ?? null
  let expiry = HAS_EXPIRY.has(rule.type) ? (dateAfter(t, EXPIRY_LABELS) ?? (rule.type === 'Passport' ? passportExpiry(t) : null)) : null
  let issue = dateAfter(t, ISSUE_LABELS)
  // insurance, PUC, FD, warranty: no birth date on them, so the latest date written is the end date
  if (!expiry && HAS_EXPIRY.has(rule.type) && !['Passport', 'Driving Licence', 'RC'].includes(rule.type)) {
    const all = datesIn(t).map((d) => d.iso).sort()
    if (all.length >= 2 && all[all.length - 1] > all[0]) expiry = all[all.length - 1]
  }
  if (issue && expiry && expiry <= issue) [issue, expiry] = rule.type === 'Passport' ? [issue, null] : [null, expiry]
  if (issue && expiry === issue) issue = null
  return {
    category: rule.category,
    type: rule.type,
    title: rule.title?.(t, number) ?? rule.type,
    doc_number: number,
    issue_date: issue,
    expiry_date: expiry,
    issued_by: rule.issuedBy ?? null,
    side: rule.side?.(t) ?? null,
    family: !!rule.family,
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// whose document: the names of the people in this DocVault, looked for in the text (spelling-tolerant)
// ---------------------------------------------------------------------------------------------------------------------
const lev = (a: string, b: string) => {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]
    d[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = d[j]
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = tmp
    }
  }
  return d[b.length]
}
/** how well a person's name appears in the text: 0 (not at all) to 1 (every part found) */
export function nameScore(text: string, name: string): number {
  const words = new Set(cleanText(text).split(/[^A-Zऀ-ॿ]+/).filter((w) => w.length >= 3))
  const parts = cleanText(name).split(/[^A-Zऀ-ॿ]+/).filter((w) => w.length >= 3)
  if (!parts.length) return 0
  let found = 0
  for (const p of parts) {
    if (words.has(p)) found++
    else if (p.length >= 5 && [...words].some((w) => Math.abs(w.length - p.length) <= 1 && lev(w, p) <= 1)) found += 0.8
  }
  return found / parts.length
}

export function guessPerson(text: string, members: { id: string; name: string; is_active?: boolean }[]): { id: string | null; sure: boolean } {
  const scored = members
    .filter((m) => m.is_active !== false)
    .map((m) => ({ id: m.id, score: nameScore(text, m.name) }))
    .filter((x) => x.score >= 0.5)
    .sort((a, b) => b.score - a.score)
  if (!scored.length) return { id: null, sure: false }
  if (scored.length > 1 && scored[0].score - scored[1].score < 0.3) return { id: scored[0].id, sure: false }
  return { id: scored[0].id, sure: scored[0].score >= 0.99 }
}

// ---------------------------------------------------------------------------------------------------------------------
// the check list rows
// ---------------------------------------------------------------------------------------------------------------------
export interface PickedFile {
  driveId: string
  name: string
  mime: string
  size: number | null
  /** chosen on this phone / computer instead of in Drive: uploaded into DocVault when filed */
  local?: File
}
export interface ReadFile extends PickedFile {
  text: string
  /** the file could not be read (format, size or a reading error) */
  unreadable: string | null
  /** a small picture for the check list (data: URL), when one could be made */
  preview: string | null
}
export interface ImportRow {
  key: string
  skip: boolean
  confidence: Confidence
  member_id: string | null
  category_id: string
  type_id: string | null
  title: string
  doc_number: string | null
  issue_date: string | null
  expiry_date: string | null
  issued_by: string | null
  files: (ReadFile & { label: string | null })[]
  /** why it is not "sure" (shown on the row) */
  notes: string[]
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** the guess in this user's own lists (categories and types may have been renamed or hidden) */
export function resolve(v: Pick<VaultData, 'categories' | 'types'>, g: Pick<Guess, 'category' | 'type'>): { category_id: string; type_id: string | null } {
  const cats = v.categories.filter((c) => c.is_active)
  const cat = cats.find((c) => same(c.name, g.category)) ?? cats.find((c) => same(c.name, 'Other')) ?? cats[0] ?? v.categories[0]
  const type = g.type ? v.types.find((t) => t.is_active && t.category_id === cat?.id && same(t.name, g.type!)) : null
  return { category_id: cat?.id ?? '', type_id: type?.id ?? null }
}

let seq = 0
/** one check-list row per file, then files that are clearly the same document (front + back) are joined */
export function buildRows(v: Pick<VaultData, 'categories' | 'types' | 'members'>, files: ReadFile[]): ImportRow[] {
  const rows: (ImportRow & { side: 'Front' | 'Back' | null; typeName: string | null; number: string | null })[] = files.map((f) => {
    const g = f.unreadable ? null : guessDocument(f.text)
    const where = resolve(v, g ?? { category: 'Other', type: 'Other' })
    const who = g?.family ? { id: null, sure: true } : guessPerson(f.text, v.members)
    const notes: string[] = []
    if (f.unreadable) notes.push(f.unreadable)
    else if (!g || g.type === 'Other') notes.push('Could not tell what this document is.')
    if (g && !g.family && !who.sure) notes.push(who.id ? 'Check the person.' : 'Choose the person.')
    const confidence: Confidence = !g || g.type === 'Other' ? 'none' : notes.length ? 'check' : 'sure'
    return {
      key: `r${++seq}`,
      skip: false,
      confidence,
      member_id: who.id,
      category_id: where.category_id,
      type_id: where.type_id,
      title: g?.title ?? f.name.replace(/\.[a-z0-9]{2,5}$/i, '').slice(0, 150),
      doc_number: g?.doc_number ?? null,
      issue_date: g?.issue_date ?? null,
      expiry_date: g?.expiry_date ?? null,
      issued_by: g?.issued_by ?? null,
      files: [{ ...f, label: null }],
      notes,
      side: g?.side ?? null,
      typeName: g && g.type !== 'Other' ? g.type : null,
      number: g?.doc_number ?? null,
    }
  })

  // join: same type and same number; or a back side without a number next to the one front of that type
  const out: typeof rows = []
  for (const r of rows) {
    const partner = r.typeName
      ? out.find((o) => o.typeName === r.typeName && o.files.length < 2 && ((r.number && o.number === r.number) || (!r.number !== !o.number && (r.side ?? 'Back') !== (o.side ?? 'Front') && (o.member_id === r.member_id || !r.member_id || !o.member_id))))
      : null
    if (!partner) {
      out.push(r)
      continue
    }
    const back = r.side === 'Front' ? partner : r
    const front = back === r ? partner : r
    partner.files = [
      { ...front.files[0], label: 'Front' },
      { ...back.files[0], label: 'Back' },
    ]
    partner.member_id ??= r.member_id
    partner.doc_number ??= r.doc_number
    partner.number ??= r.number
    partner.issue_date ??= r.issue_date
    partner.expiry_date ??= r.expiry_date
    if (r.confidence === 'sure' && partner.member_id === r.member_id) partner.notes = partner.notes.filter((n) => !/person/.test(n))
    partner.confidence = partner.notes.length ? 'check' : partner.confidence === 'none' ? 'none' : 'sure'
  }
  return out.map(({ side: _s, typeName: _t, number: _n, ...row }) => row)
}

/** splits a joined row back into one row per file */
export function splitRow(row: ImportRow): ImportRow[] {
  return row.files.map((f) => ({ ...row, key: `r${++seq}`, files: [{ ...f, label: null }] }))
}
