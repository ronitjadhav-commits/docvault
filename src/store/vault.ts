/*
 * One user's DocVault, kept in their own Google Drive and worked on in their own browser (docs/design-v3.md).
 * Framework-free, so the same code runs in the app and in the tests.
 *
 * Saving: every change reads the newest version first (another phone may have saved meanwhile), applies the change to
 * that, and writes it back; changes from this page run one after another.
 */
import { DATA_NAME, Drive, ROOT_NAME } from './drive.ts'
import * as R from './rules.ts'
import type { VaultData } from './rules.ts'
import type { FileRow } from '@/types'

export class VaultStore {
  data: VaultData | null = null
  private fileId: string | null = null
  private version: string | null = null
  private rootId: string | null = null
  private chain: Promise<unknown> = Promise.resolve()
  private listeners = new Set<() => void>()
  private readonly drive: Drive

  constructor(drive: Drive) {
    this.drive = drive
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  private emit() {
    for (const fn of this.listeners) fn()
  }

  /** Finds this user's DocVault in their Drive, or makes a new one. Returns true when it was just made. */
  async open(): Promise<boolean> {
    const found = await this.drive.findMarked('data')
    if (found) {
      this.fileId = found.id
      this.rootId = found.parents?.[0] ?? null
      await this.load()
      return false
    }
    const root = (await this.drive.findMarked('root'))?.id ?? (await this.drive.createFolder(ROOT_NAME, null, 'root'))
    const fresh = R.emptyVault()
    const put = await this.drive.upload(new Blob([JSON.stringify(fresh)], { type: 'application/json' }), DATA_NAME, 'application/json', root, 'data')
    this.rootId = root
    this.fileId = put.id
    this.version = put.version ?? (await this.drive.meta(put.id))?.version ?? null
    this.data = fresh
    this.emit()
    return true
  }

  /** reads the data file; the version is read before and after, so a save from another device in between is noticed */
  private async load(): Promise<void> {
    for (let i = 0; i < 3; i++) {
      const before = await this.drive.meta(this.fileId!)
      if (!before || before.trashed) throw new Error('Your DocVault data file is no longer in Google Drive. If it was deleted by mistake, restore it from the Drive bin.')
      const text = await (await this.drive.download(this.fileId!)).text()
      const after = await this.drive.meta(this.fileId!)
      if (after?.version === before.version) {
        this.data = R.parseVault(text)
        this.version = before.version ?? null
        this.emit()
        return
      }
    }
    throw new Error('Your DocVault is being changed on another device right now. Please try again in a moment.')
  }

  /** forgets everything in memory (lock, sign-out) */
  close() {
    this.data = null
    this.fileId = null
    this.version = null
    this.rootId = null
    this.emit()
  }

  /** applies a change on the newest data and saves it to Drive */
  apply<T>(change: (draft: VaultData) => T): Promise<T> {
    const run = async () => {
      if (!this.data || !this.fileId) throw new Error('Your DocVault is locked. Open it again.')
      const remote = await this.drive.meta(this.fileId)
      if (!remote || remote.trashed) throw new Error('Your DocVault data file is no longer in Google Drive. If it was deleted by mistake, restore it from the Drive bin.')
      if (remote.version !== this.version) await this.load()
      const draft = structuredClone(this.data) as VaultData
      const result = change(draft)
      draft.updated_at = new Date().toISOString()
      this.version = await this.drive.replace(this.fileId, new Blob([JSON.stringify(draft)], { type: 'application/json' }), 'application/json')
      this.data = draft
      this.emit()
      return result
    }
    const p = this.chain.then(run, run)
    this.chain = p.catch(() => {})
    return p
  }

  /** the folder for a path below DocVault/, made when missing (or deleted in Drive); remembered in the data file */
  private async folder(path: string[], folders: Record<string, string>): Promise<string> {
    if (!this.rootId || !(await this.alive(this.rootId))) {
      this.rootId = (await this.drive.findMarked('root'))?.id ?? (await this.drive.createFolder(ROOT_NAME, null, 'root'))
      for (const k of Object.keys(folders)) delete folders[k]
    }
    let parent = this.rootId
    let key = ''
    for (const part of path) {
      key = key ? `${key}/${part}` : part
      let id: string | undefined = folders[key]
      if (!id || !(await this.alive(id))) {
        id = await this.drive.createFolder(part, parent)
        for (const k of Object.keys(folders)) if (k.startsWith(`${key}/`)) delete folders[k]
        folders[key] = id
      }
      parent = id
    }
    return parent
  }
  private async alive(id: string) {
    const m = await this.drive.meta(id)
    return !!m && !m.trashed
  }

  /** uploads a file into the document's folder in Drive and adds it to the document */
  async uploadFile(documentId: string, file: File | Blob, label: string | null, fileName?: string): Promise<void> {
    if (!this.data) throw new Error('Your DocVault is locked. Open it again.')
    const name = (fileName ?? (file as File).name ?? 'file').trim() || 'file'
    const place = R.placeFor(this.data, documentId, label, name)
    const folders = { ...this.data.folders }
    const folder = await this.folder(place.path, folders)
    const mime = file.type || 'application/octet-stream'
    const put = await this.drive.upload(file, place.name, mime, folder)
    try {
      await this.apply((d) => {
        d.folders = { ...d.folders, ...folders }
        R.addFile(d, { document_id: documentId, label, file_name: name, drive_file_id: put.id, url: null, mime_type: file.type || null, size_bytes: file.size })
      })
    } catch (e) {
      await this.drive.trash(put.id).catch(() => null)
      throw e
    }
  }

  /** the file's bytes, to show or save (straight from Drive into this page) */
  openFile(file: FileRow): Promise<Blob> {
    if (!file.drive_file_id) throw new Error('This file is a link: open it directly.')
    return this.drive.download(file.drive_file_id)
  }

  /** removes a file from the document; a Drive file goes to Drive's bin. Returns a warning, if any. */
  async removeFile(id: string): Promise<string | null> {
    const row = await this.apply((d) => R.removeFile(d, id))
    if (!row?.drive_file_id) return null
    try {
      await this.drive.trash(row.drive_file_id)
      return null
    } catch {
      return 'Removed from DocVault, but Google Drive could not be reached, so the file is still in your DocVault folder.'
    }
  }

  /** deletes a document; with trashFiles its Drive files go to Drive's bin, otherwise they stay in the folder */
  async deleteDocument(id: string, trashFiles: boolean): Promise<string | null> {
    const driveIds = await this.apply((d) => R.deleteDocument(d, id))
    if (!trashFiles || !driveIds.length) return null
    try {
      for (const f of driveIds) await this.drive.trash(f)
      return null
    } catch {
      return 'Deleted from DocVault, but Google Drive could not be reached, so its files are still in your DocVault folder.'
    }
  }

  /** puts files where they belong now (after a document moved person / category or was renamed); all when no id */
  async tidy(documentId?: string): Promise<{ moved: number; missing: number }> {
    if (!this.data) throw new Error('Your DocVault is locked. Open it again.')
    const folders = { ...this.data.folders }
    const result = { moved: 0, missing: 0 }
    for (const f of this.data.files.filter((x) => x.drive_file_id && (!documentId || x.document_id === documentId))) {
      const place = R.placeFor(this.data, f.document_id, f.label, f.file_name)
      const folder = await this.folder(place.path, folders)
      const m = await this.drive.meta(f.drive_file_id!)
      if (!m || m.trashed) {
        result.missing++
        continue
      }
      if ((m.parents ?? []).length === 1 && m.parents![0] === folder && m.name === place.name) continue
      await this.drive.move(f.drive_file_id!, place.name, folder, m.parents ?? [])
      result.moved++
    }
    if (JSON.stringify(folders) !== JSON.stringify(this.data.folders)) await this.apply((d) => void (d.folders = { ...d.folders, ...folders }))
    return result
  }

  /** Delete my account: the whole DocVault folder goes to Drive's bin (restorable there for 30 days) */
  async trashEverything(): Promise<void> {
    const root = this.rootId ?? (await this.drive.findMarked('root'))?.id
    if (root) await this.drive.trash(root)
    this.close()
  }
}
