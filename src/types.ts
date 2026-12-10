export type Relation = 'self' | 'spouse' | 'father' | 'mother' | 'son' | 'daughter' | 'brother' | 'sister' | 'grandfather' | 'grandmother' | 'other'
export type DocStatus = 'current' | 'old'

/** the account's row on DocVault's server: no document data */
export interface Profile {
  id: string
  display_name: string | null
  /** the Google account whose Drive keeps this DocVault */
  drive_email: string | null
  is_admin: boolean
}

export interface Member {
  id: string
  name: string
  relation: Relation
  date_of_birth: string | null
  phone: string | null
  notes: string | null
  sort_order: number
  is_active: boolean
}

export interface Category {
  id: string
  name: string
  icon: string
  sort_order: number
  is_active: boolean
}

export interface DocType {
  id: string
  category_id: string
  name: string
  has_expiry: boolean
  sort_order: number
  is_active: boolean
}

/** a row of the document_list view */
export interface DocRow {
  id: string
  member_id: string | null
  category_id: string
  type_id: string | null
  title: string
  doc_number: string | null
  issue_date: string | null
  expiry_date: string | null
  issued_by: string | null
  amount: number | string | null
  notes: string | null
  status: DocStatus
  renewed_from: string | null
  created_at: string
  updated_at: string
  member_name: string | null
  category_name: string
  category_icon: string
  type_name: string | null
  file_count: number
  /** days until expiry (negative: expired), null without an expiry date */
  days_left: number | null
}

/** what the document form saves */
export interface DocInput {
  member_id: string | null
  category_id: string
  type_id: string | null
  title: string
  doc_number: string | null
  issue_date: string | null
  expiry_date: string | null
  issued_by: string | null
  amount: number | null
  notes: string | null
}

export interface FileRow {
  id: string
  document_id: string
  label: string | null
  file_name: string
  url: string | null
  drive_file_id: string | null
  mime_type: string | null
  size_bytes: number | null
  uploaded_at: string
}

export interface HistoryRow {
  id: number
  entity: string
  action: string
  summary: string
  actor_id: string | null
  occurred_at: string
  document_id?: string | null
  member_id?: string | null
}
