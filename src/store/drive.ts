/*
 * Google Drive, straight from the user's browser (docs/design-v3.md): DocVault's server never sees the Drive key or
 * any file. Permission "drive.file": Google lets DocVault see only the files and folders DocVault itself created.
 *
 *   DocVault/                                   (folder, appProperties docvault=root)
 *     DocVault data (do not edit).json          (appProperties docvault=data)
 *     <Person or Family>/<Category>/<files>
 */

export const ROOT_NAME = 'DocVault'
export const DATA_NAME = 'DocVault data (do not edit).json'
const FOLDER = 'application/vnd.google-apps.folder'

/** Google's key for this browser has run out (or was withdrawn): ask the person to continue with Google again. */
export class NeedGoogle extends Error {
  constructor() {
    super('Google needs you to confirm again. Press Continue to keep going.')
  }
}
export class DriveFull extends Error {
  constructor() {
    super('Your Google Drive is full. Free some space in Google Drive, then try again.')
  }
}

export interface DriveFileMeta {
  id: string
  name?: string
  version?: string
  parents?: string[]
  trashed?: boolean
  size?: string
}

export class Drive {
  /** apiBase: "https://www.googleapis.com" (the local test copy uses a pretend Google) */
  private readonly apiBase: string
  private readonly token: () => string | null
  constructor(apiBase: string, token: () => string | null) {
    this.apiBase = apiBase
    this.token = token
  }

  private async call(path: string, init: RequestInit = {}): Promise<Response> {
    const t = this.token()
    if (!t) throw new NeedGoogle()
    let r: Response
    try {
      r = await fetch(`${this.apiBase}${path}`, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${t}` } })
    } catch {
      throw new Error('Could not reach Google Drive. Check your internet connection and try again.')
    }
    if (r.status === 401) throw new NeedGoogle()
    if (r.status === 403) {
      const body = (await r.clone().json().catch(() => ({}))) as { error?: { message?: string; errors?: { reason?: string }[] } }
      if (/quota|storage/i.test(body.error?.message ?? '') || body.error?.errors?.some((e) => /storageQuotaExceeded/.test(e.reason ?? ''))) throw new DriveFull()
    }
    return r
  }
  private async json<T>(path: string, init: RequestInit = {}, what = 'Google Drive'): Promise<T> {
    const r = await this.call(path, init)
    if (!r.ok) throw new Error(`${what} did not answer as expected (${r.status}). Please try again.`)
    return (await r.json()) as T
  }

  /** which Google account this is */
  async about(): Promise<{ email: string; name: string | null }> {
    const a = await this.json<{ user?: { emailAddress?: string; displayName?: string } }>('/drive/v3/about?fields=user(emailAddress,displayName)')
    return { email: a.user?.emailAddress ?? '', name: a.user?.displayName ?? null }
  }

  /** DocVault's own files with this mark (only files DocVault created can be found at all) */
  async findMarked(mark: 'root' | 'data'): Promise<DriveFileMeta | null> {
    const q = `appProperties has { key='docvault' and value='${mark}' } and trashed=false`
    const r = await this.json<{ files?: DriveFileMeta[] }>(`/drive/v3/files?q=${encodeURIComponent(q)}&fields=${encodeURIComponent('files(id,name,version,parents)')}&spaces=drive&pageSize=10`)
    return r.files?.[0] ?? null
  }

  async createFolder(name: string, parent: string | null, mark?: 'root'): Promise<string> {
    const f = await this.json<{ id: string }>(
      '/drive/v3/files?fields=id',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, mimeType: FOLDER, ...(parent ? { parents: [parent] } : {}), ...(mark ? { appProperties: { docvault: mark } } : {}) }),
      },
      'Creating the folder in Google Drive',
    )
    return f.id
  }

  async meta(id: string): Promise<DriveFileMeta | null> {
    const r = await this.call(`/drive/v3/files/${encodeURIComponent(id)}?fields=${encodeURIComponent('id,name,version,parents,trashed')}`)
    if (r.status === 404) return null
    if (!r.ok) throw new Error(`Google Drive did not answer as expected (${r.status}). Please try again.`)
    return (await r.json()) as DriveFileMeta
  }

  /** uploads bytes as a new file in a folder */
  async upload(content: Blob, name: string, mime: string, parent: string, mark?: 'data'): Promise<{ id: string; version?: string; size: number }> {
    const boundary = `dv${crypto.randomUUID().replace(/-/g, '')}`
    const meta = JSON.stringify({ name, parents: [parent], mimeType: mime, ...(mark ? { appProperties: { docvault: mark } } : {}) })
    const body = new Blob([`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`, content, `\r\n--${boundary}--`])
    const r = await this.json<{ id: string; version?: string; size?: string }>(
      '/upload/drive/v3/files?uploadType=multipart&fields=id,version,size',
      { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body },
      'Google Drive (upload)',
    )
    return { id: r.id, version: r.version, size: Number(r.size ?? content.size) }
  }

  /** replaces a file's content (the data file); gives the new version */
  async replace(id: string, content: Blob, mime: string): Promise<string> {
    const r = await this.json<{ version?: string }>(
      `/upload/drive/v3/files/${encodeURIComponent(id)}?uploadType=media&fields=id,version`,
      { method: 'PATCH', headers: { 'Content-Type': mime }, body: content },
      'Saving to Google Drive',
    )
    return String(r.version ?? '')
  }

  async download(id: string): Promise<Blob> {
    const r = await this.call(`/drive/v3/files/${encodeURIComponent(id)}?alt=media`)
    if (r.status === 404) throw new Error('This file is no longer in your Google Drive (it may have been deleted there).')
    if (!r.ok) throw new Error(`Google Drive did not send the file (${r.status}). Please try again.`)
    return r.blob()
  }

  /** renames and / or moves a file into another folder */
  async move(id: string, name: string, toFolder: string, fromFolders: string[]): Promise<void> {
    const q = new URLSearchParams({ addParents: toFolder, fields: 'id' })
    const old = fromFolders.filter((p) => p !== toFolder)
    if (old.length) q.set('removeParents', old.join(','))
    const r = await this.call(`/drive/v3/files/${encodeURIComponent(id)}?${q}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) })
    if (!r.ok) throw new Error(`Google Drive did not move “${name}”. Please try again.`)
  }

  /** what is inside a folder the user picked (Import); empty when Google does not let DocVault see inside */
  async children(folderId: string): Promise<{ id: string; name: string; mimeType: string; size: number | null }[]> {
    if (!/^[\w-]+$/.test(folderId)) return []
    const out: { id: string; name: string; mimeType: string; size: number | null }[] = []
    let page: string | undefined
    do {
      const q = new URLSearchParams({ q: `'${folderId}' in parents and trashed=false`, fields: 'nextPageToken,files(id,name,mimeType,size)', pageSize: '200', spaces: 'drive' })
      if (page) q.set('pageToken', page)
      const r = await this.call(`/drive/v3/files?${q}`)
      if (r.status === 403 || r.status === 404) return out
      if (!r.ok) throw new Error(`Google Drive did not answer as expected (${r.status}). Please try again.`)
      const b = (await r.json()) as { nextPageToken?: string; files?: { id: string; name: string; mimeType: string; size?: string }[] }
      for (const f of b.files ?? []) out.push({ id: f.id, name: f.name, mimeType: f.mimeType, size: f.size ? Number(f.size) : null })
      page = b.nextPageToken
    } while (page && out.length < 1000)
    return out
  }

  /** a file the user picked (Import): whether DocVault may move it, or only copy it (someone else's file) */
  async picked(id: string): Promise<{ id: string; name: string; mimeType: string; parents: string[]; size: number | null; movable: boolean; trashed: boolean } | null> {
    const r = await this.call(`/drive/v3/files/${encodeURIComponent(id)}?fields=${encodeURIComponent('id,name,mimeType,parents,size,trashed,ownedByMe,capabilities(canEdit,canRename)')}`)
    if (r.status === 404 || r.status === 403) return null
    if (!r.ok) throw new Error(`Google Drive did not answer as expected (${r.status}). Please try again.`)
    const f = (await r.json()) as { id: string; name: string; mimeType: string; parents?: string[]; size?: string; trashed?: boolean; ownedByMe?: boolean; capabilities?: { canEdit?: boolean; canRename?: boolean } }
    return {
      id: f.id,
      name: f.name,
      mimeType: f.mimeType,
      parents: f.parents ?? [],
      size: f.size ? Number(f.size) : null,
      trashed: !!f.trashed,
      movable: f.ownedByMe !== false && f.capabilities?.canEdit !== false && f.capabilities?.canRename !== false,
    }
  }

  /** a copy of a file in another folder (Import, for a file DocVault may not move); gives the new file's id */
  async copy(id: string, name: string, toFolder: string): Promise<string> {
    const f = await this.json<{ id: string }>(
      `/drive/v3/files/${encodeURIComponent(id)}/copy?fields=id`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, parents: [toFolder] }) },
      'Google Drive (copy)',
    )
    return f.id
  }

  /** moves and renames a file; false when Google does not allow it (the caller then copies instead) */
  async tryMove(id: string, name: string, toFolder: string, fromFolders: string[]): Promise<boolean> {
    try {
      await this.move(id, name, toFolder, fromFolders)
      return true
    } catch (e) {
      if (e instanceof NeedGoogle || e instanceof DriveFull) throw e
      return false
    }
  }

  /** to Drive's bin (restorable there for 30 days) */
  async trash(id: string): Promise<void> {
    const r = await this.call(`/drive/v3/files/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) })
    if (!r.ok && r.status !== 404) throw new Error('Google Drive did not delete the file. Please try again.')
  }
}
