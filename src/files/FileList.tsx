import { useRef, useState, type FormEvent } from 'react'
import { ExternalLink, FileText, HardDrive, Image, Link2, LoaderCircle, Plus, Trash2, Upload, X } from 'lucide-react'
import Modal from '@/components/ui/Modal'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import { Alert, DialogButtons, Field } from '@/components/ui/bits'
import { MAX_UPLOAD_MB, addLink, deleteLink, fetchFiles, openDriveFile, removeDriveFile, uploadFile } from '@/data/api'
import { formatDate, isLink } from '@/lib/format'
import { useLoad } from '@/lib/useLoad'
import type { FileRow } from '@/types'

export const LABELS = ['Front', 'Back', 'Full document', 'Page 1', 'Page 2', 'Receipt', 'Photo']
const sizeText = (n: number | null) => (n == null ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)

/** a file chosen on the device, waiting to be uploaded, with its label (Front, Back…) */
export interface PendingFile {
  key: string
  file: File
  label: string
}

/** Uploads chosen files one after another; returns the names that failed (with the reason). */
export async function uploadAll(documentId: string, files: PendingFile[], onProgress?: (done: number) => void): Promise<string[]> {
  const failed: string[] = []
  for (let i = 0; i < files.length; i++) {
    try {
      await uploadFile(documentId, files[i].file, files[i].label || null)
    } catch (e) {
      failed.push(`${files[i].file.name}: ${(e as Error).message}`)
    }
    onProgress?.(i + 1)
  }
  return failed
}

/** Choose files (or take photos on a phone) and give each a label. Used in the document form and in "Upload files". */
export function FilePicker({ files, onChange, disabled }: { files: PendingFile[]; onChange: (f: PendingFile[]) => void; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const [tooBig, setTooBig] = useState<string | null>(null)
  const add = (list: FileList | null) => {
    if (!list) return
    const chosen = [...list]
    const big = chosen.filter((f) => f.size > MAX_UPLOAD_MB * 1024 * 1024)
    setTooBig(big.length ? `${big.map((f) => f.name).join(', ')}: larger than ${MAX_UPLOAD_MB} MB, left out.` : null)
    const ok = chosen.filter((f) => f.size <= MAX_UPLOAD_MB * 1024 * 1024)
    const start = files.length
    onChange([
      ...files,
      ...ok.map((file, i) => ({
        key: `${Date.now()}-${i}-${file.name}`,
        file,
        // two files at once are usually the front and the back
        label: ok.length === 2 && start === 0 ? (i === 0 ? 'Front' : 'Back') : '',
      })),
    ])
    if (input.current) input.current.value = ''
  }
  return (
    <div data-testid="file-picker">
      {files.length > 0 && (
        <ul className="mb-2 space-y-2">
          {files.map((f) => (
            <li key={f.key} className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 px-3 py-2">
              {f.file.type.startsWith('image/') ? <Image className="size-4 shrink-0 text-slate-400" /> : <FileText className="size-4 shrink-0 text-slate-400" />}
              <span className="min-w-0 flex-1 truncate text-sm text-slate-800">
                {f.file.name} <span className="text-xs text-slate-400">({sizeText(f.file.size)})</span>
              </span>
              <input
                list="file-labels"
                value={f.label}
                onChange={(e) => onChange(files.map((x) => (x.key === f.key ? { ...x, label: e.target.value.slice(0, 60) } : x)))}
                placeholder="Label (Front, Back…)"
                aria-label={`Label for ${f.file.name}`}
                className="h-9 w-40 rounded-lg border border-slate-200 px-2.5 text-sm focus:border-brand-500 focus:outline-none"
                disabled={disabled}
              />
              <button type="button" className="icon-btn size-8" aria-label={`Leave out ${f.file.name}`} onClick={() => onChange(files.filter((x) => x.key !== f.key))} disabled={disabled}>
                <X className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <datalist id="file-labels">
        {LABELS.map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>
      <input ref={input} type="file" multiple accept="application/pdf,image/*,.doc,.docx,.xls,.xlsx" className="sr-only" id="file-pick" onChange={(e) => add(e.target.files)} disabled={disabled} data-testid="file-input" />
      <label htmlFor="file-pick" className="btn-secondary h-9 cursor-pointer px-3 text-sm">
        <Plus className="size-4" /> {files.length ? 'Add more files' : 'Choose files or take a photo'}
      </label>
      <p className="mt-1.5 text-xs text-slate-500">PDF or photos, up to {MAX_UPLOAD_MB} MB each. Saved straight into the DocVault folder of your own Google Drive.</p>
      {tooBig && (
        <div className="mt-2">
          <Alert tone="warning">{tooBig}</Alert>
        </div>
      )}
    </div>
  )
}

/** Opens a file: a pasted link directly, a Drive file through DocVault (5-minute link). */
function FileName({ file, onError }: { file: FileRow; onError: (m: string) => void }) {
  const [opening, setOpening] = useState(false)
  const cls = 'inline-flex max-w-full items-center gap-1.5 text-left text-sm font-medium text-brand-700 hover:underline'
  const text = file.label ? `${file.label} · ${file.file_name}` : file.file_name
  // checked again when shown: the data file lives in the user's Drive and could have been changed outside DocVault
  if (file.url && !/^https:\/\/\S+$/i.test(file.url)) return <span className="text-sm text-slate-500">{text} (link not shown: it does not start with https://)</span>
  if (file.url)
    return (
      <a href={file.url} target="_blank" rel="noopener noreferrer" className={cls}>
        <span className="truncate">{text}</span>
        <ExternalLink className="size-3.5 shrink-0" />
      </a>
    )
  return (
    <button
      type="button"
      className={cls}
      disabled={opening}
      onClick={async () => {
        setOpening(true)
        try {
          await openDriveFile(file)
        } catch (e) {
          onError((e as Error).message)
        } finally {
          setOpening(false)
        }
      }}
    >
      <span className="truncate">{text}</span>
      {opening ? <LoaderCircle className="size-3.5 shrink-0 animate-spin" /> : <ExternalLink className="size-3.5 shrink-0" />}
    </button>
  )
}

/** The files of one document: open, upload more, paste a link, remove. */
export default function FileList({ documentId, canEdit, onChanged }: { documentId: string; canEdit: boolean; onChanged?: () => void }) {
  const files = useLoad(() => fetchFiles(documentId), [documentId])
  const [adding, setAdding] = useState<'upload' | 'link' | null>(null)
  const [removing, setRemoving] = useState<FileRow | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const changed = async () => {
    await files.reload()
    onChanged?.()
  }

  return (
    <div data-testid="files">
      {error && (
        <div className="mb-2">
          <Alert>{error}</Alert>
        </div>
      )}
      {notice && (
        <div className="mb-2">
          <Alert tone="info">{notice}</Alert>
        </div>
      )}
      {!files.data ? (
        files.error ? <Alert>{files.error}</Alert> : <p className="text-sm text-slate-500">Loading…</p>
      ) : files.data.length === 0 ? (
        <p className="text-sm text-slate-500">No files yet{canEdit ? ': upload a scan or photo of the document.' : '.'}</p>
      ) : (
        <ul className="divide-y divide-slate-100" data-testid="file-list">
          {files.data.map((a) => (
            <li key={a.id} className="flex items-center gap-3 py-2.5">
              {a.mime_type?.startsWith('image/') ? <Image className="size-4 shrink-0 text-slate-400" /> : <FileText className="size-4 shrink-0 text-slate-400" />}
              <div className="min-w-0 flex-1">
                <FileName file={a} onError={setError} />
                <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500">
                  <span>{formatDate(a.uploaded_at)}</span>
                  {a.drive_file_id ? (
                    <span className="inline-flex items-center gap-1" title="Kept in the DocVault folder of Google Drive">
                      · <HardDrive className="size-3" /> In Drive{a.size_bytes != null && `, ${sizeText(a.size_bytes)}`}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      · <Link2 className="size-3" /> Link
                    </span>
                  )}
                </p>
              </div>
              {canEdit && (
                <button type="button" className="icon-btn" aria-label={`Remove ${a.file_name}`} onClick={() => setRemoving(a)}>
                  <Trash2 className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="btn-secondary h-9 px-3 text-sm" onClick={() => setAdding('upload')}>
            <Upload className="size-4" /> Upload files
          </button>
          <button type="button" className="btn-secondary h-9 px-3 text-sm" onClick={() => setAdding('link')}>
            <Link2 className="size-4" /> Paste link
          </button>
        </div>
      )}
      {adding === 'upload' && (
        <UploadDialog
          documentId={documentId}
          onClose={() => setAdding(null)}
          onDone={async (failed) => {
            setAdding(null)
            setNotice(null)
            setError(failed.length ? `Not uploaded: ${failed.join(' · ')}` : null)
            await changed()
          }}
        />
      )}
      {adding === 'link' && (
        <LinkDialog
          documentId={documentId}
          onClose={() => setAdding(null)}
          onSaved={async () => {
            setAdding(null)
            setError(null)
            await changed()
          }}
        />
      )}
      <ConfirmDialog
        open={!!removing}
        title={removing?.drive_file_id ? 'Delete this file?' : 'Remove this link?'}
        message={
          removing?.drive_file_id ? (
            <p>“{removing?.file_name}” is removed from DocVault and moved to the bin in Google Drive (it can be restored from there for 30 days).</p>
          ) : (
            <p>The link to “{removing?.file_name}” is removed. The file itself stays where it is.</p>
          )
        }
        confirmLabel={removing?.drive_file_id ? 'Delete' : 'Remove'}
        tone="danger"
        busy={busy}
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing) return
          setBusy(true)
          setError(null)
          setNotice(null)
          try {
            if (removing.drive_file_id) {
              const warning = await removeDriveFile(removing.id)
              if (warning) setNotice(warning)
            } else await deleteLink(removing.id)
            setRemoving(null)
            await changed()
          } catch (e) {
            setError((e as Error).message)
            setRemoving(null)
          } finally {
            setBusy(false)
          }
        }}
      />
    </div>
  )
}

function UploadDialog({ documentId, onClose, onDone }: { documentId: string; onClose: () => void; onDone: (failed: string[]) => void }) {
  const [files, setFiles] = useState<PendingFile[]>([])
  const [done, setDone] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const busy = done !== null
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!files.length) return setError('Choose at least one file.')
    setDone(0)
    onDone(await uploadAll(documentId, files, setDone))
  }
  return (
    <Modal
      open
      title="Upload files"
      onClose={busy ? () => {} : onClose}
      footer={<DialogButtons form="upload-form" label={busy ? `Uploading ${done} of ${files.length}…` : 'Upload'} busy={busy} onCancel={onClose} />}
    >
      <form id="upload-form" onSubmit={submit} className="space-y-3">
        <FilePicker files={files} onChange={setFiles} disabled={busy} />
        {error && <Alert>{error}</Alert>}
      </form>
    </Modal>
  )
}

function LinkDialog({ documentId, onClose, onSaved }: { documentId: string; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!name.trim()) return setError('Give the file a name, for example "Passport scan".')
    if (!isLink(url.trim())) return setError('Paste the full link, starting with https:// (in Google Drive: Share → Copy link).')
    setBusy(true)
    try {
      await addLink(documentId, name.trim(), url.trim(), label.trim() || null)
      onSaved()
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }
  return (
    <Modal open size="sm" title="Paste a link" onClose={busy ? () => {} : onClose} footer={<DialogButtons form="link-form" label="Add" busy={busy} onCancel={onClose} />}>
      <form id="link-form" onSubmit={submit} className="space-y-4">
        <Field label="Name" htmlFor="l-name">
          <input id="l-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} placeholder="e.g. Passport scan" className="field-input" />
        </Field>
        <Field label="Link" htmlFor="l-url" hint="For a file already in Google Drive or elsewhere: Share → Copy link.">
          <input id="l-url" value={url} onChange={(e) => setUrl(e.target.value)} inputMode="url" placeholder="https://drive.google.com/file/d/…" className="field-input" />
        </Field>
        <Field label="Label (optional)" htmlFor="l-label">
          <input id="l-label" list="file-labels-link" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} placeholder="Front, Back…" className="field-input" />
          <datalist id="file-labels-link">
            {LABELS.map((l) => (
              <option key={l} value={l} />
            ))}
          </datalist>
        </Field>
        {error && <Alert>{error}</Alert>}
      </form>
    </Modal>
  )
}
