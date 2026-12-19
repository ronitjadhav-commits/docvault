/*
 * The rules of a DocVault, run in the user's own browser on the data kept in their own Google Drive
 * ("DocVault data (do not edit).json"). Nothing here talks to a server. docs/design-v3.md.
 *
 * Every change is a function that edits a copy of the data (a "draft") and may return a result; the store saves the
 * draft to Drive. The same rules as the database rules of the earlier version: names unique, a type must belong to
 * the category, expiry not before issue, renew keeps the old copy, history in plain words (never a document number).
 */
import type { Category, DocInput, DocRow, DocType, FileRow, HistoryRow, Member, Relation } from '@/types'

export const DATA_FORMAT = 'docvault/1'
export const HISTORY_LIMIT = 3000

export interface StoredDoc extends DocInput {
  id: string
  status: 'current' | 'old'
  renewed_from: string | null
  created_at: string
  updated_at: string
}

export interface VaultData {
  format: typeof DATA_FORMAT
  created_at: string
  updated_at: string
  members: Member[]
  categories: Category[]
  types: DocType[]
  documents: StoredDoc[]
  files: FileRow[]
  history: HistoryRow[]
  /** Drive folder ids by path ("Ronit/Identity"), so folders are found again without searching */
  folders: Record<string, string>
}

const RELATIONS: Relation[] = ['self', 'spouse', 'father', 'mother', 'son', 'daughter', 'brother', 'sister', 'grandfather', 'grandmother', 'other']
const uid = () => crypto.randomUUID()
const nowIso = () => new Date().toISOString()
const clean = (s: string | null | undefined) => {
  const t = (s ?? '').trim()
  return t === '' ? null : t
}
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
const isIso = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s)
const fmt = (d: string | null) => (d ? `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}` : '(empty)')
const statusLabel = (s: string) => (s === 'old' ? 'Old copy' : 'Current')

/** today in India as YYYY-MM-DD */
export function todayIST(at = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
}
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

// ---------------------------------------------------------------------------------------------------------------------
// a new DocVault: the standard categories and types ("*" = has an expiry date)
// ---------------------------------------------------------------------------------------------------------------------
const STARTING: [string, string, string[]][] = [
  ['Identity', 'id-card', ['Aadhaar', 'PAN', 'Passport *', 'Voter ID', 'Driving Licence *', 'Birth certificate']],
  ['Education', 'graduation-cap', ['10th marksheet', '12th marksheet', 'Degree certificate', 'Marksheets', 'Leaving certificate', 'Other certificate']],
  ['Property', 'house', ['Sale deed', '7/12 extract', 'Property card', 'Index II', 'Property tax receipt', 'Electricity bill', 'Rent agreement *', 'Society share certificate']],
  ['Insurance', 'shield-check', ['Life insurance *', 'Health insurance *', 'Vehicle insurance *', 'Home insurance *']],
  ['Vehicle', 'car', ['RC *', 'PUC *', 'FASTag', 'Purchase invoice']],
  ['Bank & Finance', 'landmark', ['Passbook', 'FD receipt *', 'Loan papers', 'ITR', 'Form 16', 'Investment statement']],
  ['Medical', 'heart-pulse', ['Reports', 'Prescriptions', 'Vaccination record', 'Health card *']],
  ['Bills & Warranties', 'receipt', ['Purchase bill', 'Warranty card *']],
  ['Other', 'folder', ['Other']],
]

export function emptyVault(): VaultData {
  const at = nowIso()
  const categories: Category[] = []
  const types: DocType[] = []
  STARTING.forEach(([name, icon, list], i) => {
    const id = uid()
    categories.push({ id, name, icon, sort_order: (i + 1) * 10, is_active: true })
    list.forEach((t, j) => types.push({ id: uid(), category_id: id, name: t.replace(/ \*$/, ''), has_expiry: t.endsWith('*'), sort_order: (j + 1) * 10, is_active: true }))
  })
  return { format: DATA_FORMAT, created_at: at, updated_at: at, members: [], categories, types, documents: [], files: [], history: [], folders: {} }
}

/** Reads a data file; refuses anything that is not a DocVault data file (so a wrong file is never overwritten). */
export function parseVault(text: string): VaultData {
  let v: VaultData
  try {
    v = JSON.parse(text) as VaultData
  } catch {
    throw new Error('The DocVault data file in your Google Drive could not be read. It may have been edited by hand.')
  }
  if (!v || v.format !== DATA_FORMAT || !Array.isArray(v.documents) || !Array.isArray(v.members)) {
    throw new Error('The DocVault data file in your Google Drive is not in the expected format.')
  }
  v.files ??= []
  v.history ??= []
  v.folders ??= {}
  v.types ??= []
  v.categories ??= []
  return v
}

// ---------------------------------------------------------------------------------------------------------------------
// reading
// ---------------------------------------------------------------------------------------------------------------------
export function memberName(v: VaultData, id: string | null): string {
  return id ? (v.members.find((m) => m.id === id)?.name ?? '?') : 'Family'
}

/** documents with person / category / type names, file count and days until expiry */
export function documentList(v: VaultData, today = todayIST()): DocRow[] {
  const cats = new Map(v.categories.map((c) => [c.id, c]))
  const types = new Map(v.types.map((t) => [t.id, t]))
  const members = new Map(v.members.map((m) => [m.id, m]))
  const files = new Map<string, number>()
  for (const f of v.files) files.set(f.document_id, (files.get(f.document_id) ?? 0) + 1)
  return v.documents.map((d) => ({
    ...d,
    member_name: d.member_id ? (members.get(d.member_id)?.name ?? null) : null,
    category_name: cats.get(d.category_id)?.name ?? '?',
    category_icon: cats.get(d.category_id)?.icon ?? 'folder',
    type_name: d.type_id ? (types.get(d.type_id)?.name ?? null) : null,
    file_count: files.get(d.id) ?? 0,
    days_left: d.expiry_date ? daysBetween(today, d.expiry_date) : null,
  }))
}

/** current documents expired or expiring within `days`, soonest first */
export function expiring(v: VaultData, days = 30, today = todayIST()): DocRow[] {
  return documentList(v, today)
    .filter((d) => d.status === 'current' && d.days_left !== null && d.days_left <= Math.max(days, 0))
    .sort((a, b) => (a.expiry_date ?? '').localeCompare(b.expiry_date ?? '') || a.title.localeCompare(b.title))
}

/**
 * Reminders (opt-in, docs/step-2-design.md): what the server may know: the expiry dates of current documents from
 * today on, each with how many documents expire that day. No ids, names, types, people or numbers.
 */
export function reminderDates(v: VaultData, today = todayIST()): { d: string; n: number }[] {
  const counts = new Map<string, number>()
  for (const doc of v.documents) {
    if (doc.status === 'current' && doc.expiry_date && doc.expiry_date >= today) counts.set(doc.expiry_date, (counts.get(doc.expiry_date) ?? 0) + 1)
  }
  return [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([d, n]) => ({ d, n }))
}

// ---------------------------------------------------------------------------------------------------------------------
// history
// ---------------------------------------------------------------------------------------------------------------------
function log(v: VaultData, entry: { entity: string; action: string; summary: string; document_id?: string | null; member_id?: string | null }) {
  v.history.unshift({ id: Date.now() * 1000 + Math.floor(Math.random() * 1000), actor_id: null, occurred_at: nowIso(), ...entry })
  if (v.history.length > HISTORY_LIMIT) v.history.length = HISTORY_LIMIT
}
export const historyFor = (v: VaultData, documentId?: string) =>
  documentId ? v.history.filter((h) => h.document_id === documentId) : v.history

// ---------------------------------------------------------------------------------------------------------------------
// family members
// ---------------------------------------------------------------------------------------------------------------------
export function saveMember(v: VaultData, id: string | null, m: Partial<Member>): string {
  const name = clean(m.name ?? (id ? v.members.find((x) => x.id === id)?.name : null))
  if (!name) throw new Error('Enter the name.')
  if (name.length > 80) throw new Error('The name can have at most 80 characters.')
  if (v.members.some((x) => x.id !== id && same(x.name, name))) throw new Error('A family member with this name already exists.')
  if (m.relation && !RELATIONS.includes(m.relation)) throw new Error('Choose the relation from the list.')
  if (m.date_of_birth && !isIso(m.date_of_birth)) throw new Error('Type the date of birth as DD-MM-YYYY.')
  if (!id) {
    const row: Member = {
      id: uid(),
      name,
      relation: m.relation ?? 'other',
      date_of_birth: m.date_of_birth ?? null,
      phone: clean(m.phone),
      notes: clean(m.notes),
      sort_order: m.sort_order ?? (v.members.length + 1) * 10,
      is_active: true,
    }
    v.members.push(row)
    log(v, { entity: 'member', action: 'created', member_id: row.id, summary: `Family member "${name}" added` })
    return row.id
  }
  const row = v.members.find((x) => x.id === id)
  if (!row) throw new Error('That family member was not found.')
  const before = { ...row }
  Object.assign(row, { ...m, name, phone: m.phone === undefined ? row.phone : clean(m.phone), notes: m.notes === undefined ? row.notes : clean(m.notes) })
  if (before.is_active !== row.is_active) log(v, { entity: 'member', action: 'updated', member_id: id, summary: `Family member "${name}" ${row.is_active ? 'shown again' : 'hidden'}` })
  else if (before.name !== row.name) log(v, { entity: 'member', action: 'updated', member_id: id, summary: `Family member "${before.name}" renamed to "${name}"` })
  return id
}

export function deleteMember(v: VaultData, id: string) {
  const row = v.members.find((x) => x.id === id)
  if (!row) return
  if (v.documents.some((d) => d.member_id === id)) throw new Error('This person has documents, so they cannot be deleted. Hide them instead.')
  v.members = v.members.filter((x) => x.id !== id)
  log(v, { entity: 'member', action: 'deleted', summary: `Family member "${row.name}" deleted` })
}

/** a new order for members, categories or the types of one category: sort_order 10, 20, 30… */
export function reorder(v: VaultData, list: 'members' | 'categories' | 'types', ids: string[]) {
  const rows = v[list] as { id: string; sort_order: number }[]
  ids.forEach((id, i) => {
    const r = rows.find((x) => x.id === id)
    if (r) r.sort_order = (i + 1) * 10
  })
}

// ---------------------------------------------------------------------------------------------------------------------
// categories and document types
// ---------------------------------------------------------------------------------------------------------------------
export function saveCategory(v: VaultData, id: string | null, c: Partial<Category>): string {
  const name = clean(c.name ?? (id ? v.categories.find((x) => x.id === id)?.name : null))
  if (!name) throw new Error('Enter a name.')
  if (name.length > 60) throw new Error('The name can have at most 60 characters.')
  if (v.categories.some((x) => x.id !== id && same(x.name, name))) throw new Error('A category with this name already exists.')
  if (!id) {
    const row: Category = { id: uid(), name, icon: c.icon ?? 'folder', sort_order: c.sort_order ?? (v.categories.length + 1) * 10, is_active: true }
    v.categories.push(row)
    log(v, { entity: 'category', action: 'created', summary: `Category "${name}" added` })
    return row.id
  }
  const row = v.categories.find((x) => x.id === id)
  if (!row) throw new Error('That category was not found.')
  const before = { ...row }
  Object.assign(row, { ...c, name })
  if (before.is_active !== row.is_active) log(v, { entity: 'category', action: 'updated', summary: `Category "${name}" ${row.is_active ? 'shown again' : 'hidden'}` })
  else if (before.name !== name) log(v, { entity: 'category', action: 'updated', summary: `Category "${before.name}" renamed to "${name}"` })
  return id
}

export function deleteCategory(v: VaultData, id: string) {
  const row = v.categories.find((x) => x.id === id)
  if (!row) return
  if (v.documents.some((d) => d.category_id === id)) throw new Error('This category has documents, so it cannot be deleted. Hide it instead.')
  v.categories = v.categories.filter((x) => x.id !== id)
  v.types = v.types.filter((t) => t.category_id !== id)
  log(v, { entity: 'category', action: 'deleted', summary: `Category "${row.name}" deleted` })
}

export function saveType(v: VaultData, id: string | null, t: Partial<DocType>): string {
  const existing = id ? v.types.find((x) => x.id === id) : null
  if (id && !existing) throw new Error('That document type was not found.')
  const categoryId = existing?.category_id ?? t.category_id
  if (!categoryId || !v.categories.some((c) => c.id === categoryId)) throw new Error('Choose the category.')
  const name = clean(t.name ?? existing?.name)
  if (!name) throw new Error('Enter a name.')
  if (name.length > 60) throw new Error('The name can have at most 60 characters.')
  if (v.types.some((x) => x.id !== id && x.category_id === categoryId && same(x.name, name))) throw new Error('This category already has a document type with this name.')
  if (!existing) {
    const row: DocType = { id: uid(), category_id: categoryId, name, has_expiry: !!t.has_expiry, sort_order: t.sort_order ?? (v.types.filter((x) => x.category_id === categoryId).length + 1) * 10, is_active: true }
    v.types.push(row)
    log(v, { entity: 'document_type', action: 'created', summary: `Document type "${name}" added` })
    return row.id
  }
  const before = { ...existing }
  Object.assign(existing, { ...t, name, category_id: categoryId })
  if (before.is_active !== existing.is_active) log(v, { entity: 'document_type', action: 'updated', summary: `Document type "${name}" ${existing.is_active ? 'shown again' : 'hidden'}` })
  else if (before.name !== name) log(v, { entity: 'document_type', action: 'updated', summary: `Document type "${before.name}" renamed to "${name}"` })
  return existing.id
}

export function deleteType(v: VaultData, id: string) {
  const row = v.types.find((x) => x.id === id)
  if (!row) return
  if (v.documents.some((d) => d.type_id === id)) throw new Error('Documents use this type, so it cannot be deleted. Hide it instead.')
  v.types = v.types.filter((x) => x.id !== id)
  log(v, { entity: 'document_type', action: 'deleted', summary: `Document type "${row.name}" deleted` })
}

// ---------------------------------------------------------------------------------------------------------------------
// documents
// ---------------------------------------------------------------------------------------------------------------------
function checkDoc(v: VaultData, d: DocInput): DocInput {
  const title = clean(d.title)
  if (!title) throw new Error('Give the document a name.')
  if (title.length > 150) throw new Error('The name can have at most 150 characters.')
  if (d.member_id && !v.members.some((m) => m.id === d.member_id)) throw new Error('That family member was not found.')
  if (!v.categories.some((c) => c.id === d.category_id)) throw new Error('Choose the category.')
  if (d.type_id && !v.types.some((t) => t.id === d.type_id && t.category_id === d.category_id)) throw new Error('The document type does not belong to this category.')
  for (const [label, date] of [
    ['issue date', d.issue_date],
    ['expiry date', d.expiry_date],
  ] as const)
    if (date && !isIso(date)) throw new Error(`The ${label} is not a complete date. Type it as DD-MM-YYYY.`)
  if (d.issue_date && d.expiry_date && d.expiry_date < d.issue_date) throw new Error('The expiry date cannot be before the issue date.')
  if (d.amount !== null && d.amount !== undefined && (!Number.isFinite(d.amount) || d.amount < 0)) throw new Error('The amount cannot be negative.')
  const number = clean(d.doc_number)
  if (number && number.length > 100) throw new Error('The number can have at most 100 characters.')
  const notes = clean(d.notes)
  if (notes && notes.length > 2000) throw new Error('The notes can have at most 2000 characters.')
  return {
    member_id: d.member_id ?? null,
    category_id: d.category_id,
    type_id: d.type_id ?? null,
    title,
    doc_number: number,
    issue_date: d.issue_date || null,
    expiry_date: d.expiry_date || null,
    issued_by: clean(d.issued_by),
    amount: d.amount ?? null,
    notes,
  }
}

/** checks a document's details without saving (Import checks before it moves any file) */
export function validateDocument(v: VaultData, input: DocInput): void {
  checkDoc(v, input)
}

export function createDocument(v: VaultData, input: DocInput, renewedFrom: string | null = null): string {
  const d = checkDoc(v, input)
  const at = nowIso()
  const row: StoredDoc = { ...d, id: uid(), status: 'current', renewed_from: renewedFrom, created_at: at, updated_at: at }
  v.documents.push(row)
  if (!renewedFrom) log(v, { entity: 'document', action: 'created', document_id: row.id, member_id: row.member_id, summary: `Document "${row.title}" added for ${memberName(v, row.member_id)}` })
  return row.id
}

export function updateDocument(v: VaultData, id: string, input: DocInput) {
  const row = v.documents.find((x) => x.id === id)
  if (!row) throw new Error('That document was not found.')
  const d = checkDoc(v, input)
  const changes: string[] = []
  const name = (table: 'categories' | 'types', i: string | null) => (i ? (v[table] as { id: string; name: string }[]).find((x) => x.id === i)?.name ?? '?' : '(none)')
  if (d.title !== row.title) changes.push(`name "${row.title}" → "${d.title}"`)
  if (d.member_id !== row.member_id) changes.push(`person ${memberName(v, row.member_id)} → ${memberName(v, d.member_id)}`)
  if (d.category_id !== row.category_id) changes.push(`category ${name('categories', row.category_id)} → ${name('categories', d.category_id)}`)
  if (d.type_id !== row.type_id) changes.push(`type ${name('types', row.type_id)} → ${name('types', d.type_id)}`)
  if (d.doc_number !== row.doc_number) changes.push('number changed')
  if (d.issue_date !== row.issue_date) changes.push(`issue date ${fmt(row.issue_date)} → ${fmt(d.issue_date)}`)
  if (d.expiry_date !== row.expiry_date) changes.push(`expiry ${fmt(row.expiry_date)} → ${fmt(d.expiry_date)}`)
  if (d.issued_by !== row.issued_by) changes.push(`issued by "${row.issued_by ?? ''}" → "${d.issued_by ?? ''}"`)
  if (d.amount !== row.amount) changes.push(`amount ${row.amount ?? '(empty)'} → ${d.amount ?? '(empty)'}`)
  if (d.notes !== row.notes) changes.push('notes changed')
  Object.assign(row, d, { updated_at: nowIso() })
  if (changes.length) log(v, { entity: 'document', action: 'updated', document_id: id, member_id: row.member_id, summary: `Document "${row.title}" of ${memberName(v, row.member_id)} changed: ${changes.join('; ')}` })
}

/** a new current copy with these details (same person, category, type); the earlier copy becomes "Old copy" */
export function renewDocument(v: VaultData, oldId: string, input: Omit<DocInput, 'member_id' | 'category_id' | 'type_id'>): string {
  const old = v.documents.find((x) => x.id === oldId)
  if (!old) throw new Error('That document was not found.')
  if (old.status !== 'current') throw new Error('Only the current copy of a document can be renewed.')
  const id = createDocument(v, { ...input, member_id: old.member_id, category_id: old.category_id, type_id: old.type_id, title: clean(input.title) ?? old.title }, old.id)
  const fresh = v.documents.find((x) => x.id === id)!
  log(v, {
    entity: 'document',
    action: 'renewed',
    document_id: id,
    member_id: fresh.member_id,
    summary: `Document "${fresh.title}" of ${memberName(v, fresh.member_id)} renewed${fresh.expiry_date ? `, valid till ${fmt(fresh.expiry_date)}` : ''}`,
  })
  old.status = 'old'
  old.updated_at = nowIso()
  log(v, { entity: 'document', action: 'updated', document_id: old.id, member_id: old.member_id, summary: `Document "${old.title}" of ${memberName(v, old.member_id)} changed: Current → Old copy` })
  return id
}

export function setDocumentStatus(v: VaultData, id: string, status: 'current' | 'old') {
  const row = v.documents.find((x) => x.id === id)
  if (!row || row.status === status) return
  log(v, { entity: 'document', action: 'updated', document_id: id, member_id: row.member_id, summary: `Document "${row.title}" of ${memberName(v, row.member_id)} changed: ${statusLabel(row.status)} → ${statusLabel(status)}` })
  row.status = status
  row.updated_at = nowIso()
}

/** removes a document and its file rows; returns the Drive ids of its files (the caller decides what to do in Drive) */
export function deleteDocument(v: VaultData, id: string): string[] {
  const row = v.documents.find((x) => x.id === id)
  if (!row) return []
  const driveIds = v.files.filter((f) => f.document_id === id && f.drive_file_id).map((f) => f.drive_file_id as string)
  v.files = v.files.filter((f) => f.document_id !== id)
  v.documents = v.documents.filter((x) => x.id !== id)
  for (const d of v.documents) if (d.renewed_from === id) d.renewed_from = null
  log(v, { entity: 'document', action: 'deleted', document_id: id, member_id: row.member_id, summary: `Document "${row.title}" of ${memberName(v, row.member_id)} deleted` })
  return driveIds
}

// ---------------------------------------------------------------------------------------------------------------------
// files (the bytes live in Drive; these rows say which document they belong to)
// ---------------------------------------------------------------------------------------------------------------------
export function addFile(v: VaultData, f: Omit<FileRow, 'id' | 'uploaded_at'>): string {
  const doc = v.documents.find((d) => d.id === f.document_id)
  if (!doc) throw new Error('That document was not found.')
  const name = clean(f.file_name)
  if (!name) throw new Error('Give the file a name.')
  if ((f.url ? 1 : 0) + (f.drive_file_id ? 1 : 0) !== 1) throw new Error('A file is either in Google Drive or a link.')
  if (f.url && !/^https:\/\/\S+$/.test(f.url)) throw new Error('Paste the full link, starting with https:// (in Google Drive: Share → Copy link).')
  const row: FileRow = { ...f, id: uid(), file_name: name.slice(0, 200), label: clean(f.label)?.slice(0, 60) ?? null, uploaded_at: nowIso() }
  v.files.push(row)
  log(v, { entity: 'file', action: 'created', document_id: doc.id, member_id: doc.member_id, summary: `File "${row.file_name}" added to "${doc.title}" of ${memberName(v, doc.member_id)}` })
  return row.id
}

export function removeFile(v: VaultData, id: string): FileRow | null {
  const row = v.files.find((f) => f.id === id)
  if (!row) return null
  const doc = v.documents.find((d) => d.id === row.document_id)
  v.files = v.files.filter((f) => f.id !== id)
  if (doc) log(v, { entity: 'file', action: 'deleted', document_id: doc.id, member_id: doc.member_id, summary: `File "${row.file_name}" removed from "${doc.title}" of ${memberName(v, doc.member_id)}` })
  return row
}

/** Drive folder path and file name for a document's file: <Person or Family>/<Category>, "<Title> (<label>) - <name>" */
export function placeFor(v: VaultData, documentId: string, label: string | null, fileName: string): { path: string[]; name: string } {
  return placeOf(v, v.documents.find((d) => d.id === documentId) ?? null, label, fileName)
}
/** the same, for a document that is about to be made (Import moves its files first) */
export function placeOf(v: VaultData, doc: Pick<DocInput, 'member_id' | 'category_id' | 'title'> | null, label: string | null, fileName: string): { path: string[]; name: string } {
  const tidy = (s: string) => s.replace(/[\\/]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Unnamed'
  const person = doc?.member_id ? memberName(v, doc.member_id) : 'Family'
  const category = v.categories.find((c) => c.id === doc?.category_id)?.name ?? 'Other'
  return { path: [tidy(person), tidy(category)], name: `${tidy(doc?.title ?? 'Document')}${label ? ` (${tidy(label)})` : ''} - ${tidy(fileName)}`.slice(0, 250) }
}
