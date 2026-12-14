/*
 * What the screens call. Everything works on the user's own DocVault in their own Google Drive, through the open
 * VaultStore (src/store/vault.ts). Nothing here talks to DocVault's server.
 */
import { NeedGoogle } from '@/store/drive.ts'
import * as R from '@/store/rules.ts'
import type { ImportPlan, VaultStore } from '@/store/vault.ts'
import type { Category, DocInput, DocRow, DocType, FileRow, HistoryRow, Member } from '@/types'

let active: VaultStore | null = null
/** set by VaultProvider when the DocVault is opened / locked */
export function setActiveVault(store: VaultStore | null) {
  active = store
}
function vault(): VaultStore {
  if (!active?.data) throw new Error('Your DocVault is locked. Open it again.')
  return active
}
const data = () => vault().data!

/** a Google key that ran out mid-way: the app locks and asks to continue with Google */
async function run<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (e) {
    if (e instanceof NeedGoogle) queueMicrotask(() => Promise.reject(e))
    throw e
  }
}
const change = <T,>(fn: (d: R.VaultData) => T) => run(() => vault().apply(fn))

// lists ----------------------------------------------------------------------------------------------------------
const byOrder = <T extends { sort_order: number; name: string }>(rows: T[]) => [...rows].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
export const fetchMembers = async (): Promise<Member[]> => byOrder(data().members)
export const fetchCategories = async (): Promise<Category[]> => byOrder(data().categories)
export const fetchTypes = async (): Promise<DocType[]> => byOrder(data().types)

export const saveMember = (id: string | null, m: Partial<Member>) => change((d) => void R.saveMember(d, id, m))
export const deleteMember = (id: string) => change((d) => R.deleteMember(d, id))
export const saveCategory = (id: string | null, c: Partial<Category>) => change((d) => void R.saveCategory(d, id, c))
export const deleteCategory = (id: string) => change((d) => R.deleteCategory(d, id))
export const saveType = (id: string | null, t: Partial<DocType>) => change((d) => void R.saveType(d, id, t))
export const deleteType = (id: string) => change((d) => R.deleteType(d, id))
export const saveOrder = (table: 'members' | 'categories' | 'document_types', ids: string[]) => change((d) => R.reorder(d, table === 'document_types' ? 'types' : table, ids))

// documents ------------------------------------------------------------------------------------------------------
export const fetchDocuments = async (): Promise<DocRow[]> => R.documentList(data()).sort((a, b) => a.title.localeCompare(b.title))
export const fetchDocument = async (id: string): Promise<DocRow | null> => R.documentList(data()).find((d) => d.id === id) ?? null
export const fetchExpiring = async (days = 30): Promise<DocRow[]> => R.expiring(data(), days)

/** the earlier copies of a document (newest first) and the copy that replaced it, if any */
export async function fetchCopies(doc: DocRow): Promise<{ older: DocRow[]; newer: DocRow | null }> {
  const list = R.documentList(data())
  const older: DocRow[] = []
  let from = doc.renewed_from
  for (let i = 0; from && i < 50; i++) {
    const d = list.find((x) => x.id === from)
    if (!d) break
    older.push(d)
    from = d.renewed_from
  }
  return { older, newer: list.find((x) => x.renewed_from === doc.id) ?? null }
}

export const createDocument = (input: DocInput) => change((d) => R.createDocument(d, input))
export const updateDocument = (id: string, input: DocInput) => change((d) => R.updateDocument(d, id, input))
export const renewDocument = (oldId: string, input: DocInput) => change((d) => R.renewDocument(d, oldId, input))
export const setDocumentStatus = (id: string, status: 'current' | 'old') => change((d) => R.setDocumentStatus(d, id, status))
/** with trashFiles its Drive files go to Drive's bin; returns a warning, if any */
export const deleteDocument = (id: string, trashFiles: boolean) => run(() => vault().deleteDocument(id, trashFiles))
/** after a document moved person / category or was renamed: its files in Drive follow */
export const tidyDocumentFiles = (id?: string) => run(() => vault().tidy(id))

// files and history ----------------------------------------------------------------------------------------------
export const MAX_UPLOAD_MB = 20
export const fetchFiles = async (documentId: string): Promise<FileRow[]> => data().files.filter((f) => f.document_id === documentId)
export const addLink = (documentId: string, fileName: string, url: string, label: string | null) =>
  change((d) => void R.addFile(d, { document_id: documentId, file_name: fileName, url, label, drive_file_id: null, mime_type: null, size_bytes: null }))
export const deleteLink = (id: string) => change((d) => void R.removeFile(d, id))
export async function uploadFile(documentId: string, file: File, label: string | null): Promise<void> {
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) throw new Error(`“${file.name}” is larger than ${MAX_UPLOAD_MB} MB.`)
  await run(() => vault().uploadFile(documentId, file, label))
}
/** removes a file; a Drive file goes to Drive's bin. Returns a warning, if any. */
export const removeDriveFile = (id: string) => run(() => vault().removeFile(id))

/**
 * Kinds of file the browser may show inside DocVault's own address. Anything else (web pages, SVG pictures, Office
 * files…) is saved to the device instead: a file that can carry its own code must never run as part of DocVault.
 */
const SHOW_INLINE = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'image/avif', 'image/bmp', 'text/plain'])

/** Opens a Drive file in a new tab, straight from the user's Drive. The tab is opened first so phones allow it. */
export async function openDriveFile(file: FileRow): Promise<void> {
  const declared = (file.mime_type ?? '').toLowerCase().split(';')[0].trim()
  const inline = SHOW_INLINE.has(declared)
  const tab = inline ? window.open('', '_blank') : null
  // the new tab gets no handle back to this page (it holds the open DocVault and Google's key)
  if (tab) tab.opener = null
  try {
    const blob = await run(() => vault().openFile(file))
    const url = URL.createObjectURL(new Blob([blob], { type: inline ? declared : 'application/octet-stream' }))
    if (!inline) {
      const a = document.createElement('a')
      a.href = url
      a.download = file.file_name || 'file'
      a.rel = 'noopener'
      a.click()
    } else if (tab) tab.location.href = url
    else window.location.assign(url)
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } catch (e) {
    tab?.close()
    throw e
  }
}

// import from Drive ------------------------------------------------------------------------------------------------
/** the bytes of a file the user picked in Google's picker (read on this device, never sent to DocVault's server) */
export const readPickedFile = (driveId: string) => run(() => vault().readPicked(driveId))
/** the photos and PDFs inside a folder the user picked (empty when Google does not let DocVault see inside) */
export const filesInPickedFolder = (folderId: string) => run(() => vault().filesInFolder(folderId))
/** Drive files that DocVault already keeps */
export const knownDriveIds = () => vault().knownDriveIds()
/** one checked row of the Import list: the document is made, its files renamed and moved (or copied) into place */
export const importDocument = (plan: ImportPlan) => run(() => vault().importDocument(plan))

export const fetchHistory = async (filter: { documentId?: string; limit?: number }): Promise<HistoryRow[]> => R.historyFor(data(), filter.documentId).slice(0, filter.limit ?? 100)

/** Settings → Download a copy: the whole data file (people, details, history) as JSON */
export function downloadCopy() {
  const blob = new Blob([JSON.stringify(data(), null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `DocVault copy ${R.todayIST()}.json`
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
