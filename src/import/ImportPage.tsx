import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { CheckCircle2, Eye, EyeOff, FileText, FolderInput, LoaderCircle, ShieldCheck, Smartphone, Split, Undo2, UserPlus, XCircle } from 'lucide-react'
import DateInput from '@/components/ui/DateInput'
import PageHeader from '@/components/ui/PageHeader'
import { Alert, Field, Panel } from '@/components/ui/bits'
import { fetchMembers, filesInPickedFolder, importDocument, knownDriveIds, readPickedFile, saveMember } from '@/data/api'
import { useReference } from '@/data/ReferenceProvider'
import { cn } from '@/lib/cn'
import { FAMILY } from '@/lib/docs'
import { isIsoDate } from '@/lib/format'
import { plural } from '@/lib/labels'
import { NeedGoogle } from '@/store/drive'
import { GOOGLE_API, isLocalGoogle } from '@/store/google'
import { useVault } from '@/store/VaultProvider'
import type { ImportResult } from '@/store/vault'
import { buildRows, splitRow, type ImportRow, type PickedFile, type ReadFile } from './guess'
import { FOLDER_TYPE, MAX_PICK, PICK_TYPES, pickFromDrive, pickerReady, preloadPicker } from './picker'
import { readFile, stopReader } from './reader'

type Phase = 'start' | 'reading' | 'review' | 'importing' | 'done'
interface Outcome {
  row: ImportRow
  result?: ImportResult
  error?: string
}
const LABELS = ['Front', 'Back', 'Page 1', 'Page 2', 'Page 3', 'Page 4']

/**
 * Import from Drive (docs/import-design.md): pick files in Google's picker → read on this device → check the list →
 * each document is made and its files are renamed and moved into DocVault/<Person>/<Category>.
 */
export default function ImportPage() {
  const { data, driveToken, keepOpen, lock } = useVault()
  const [phase, setPhase] = useState<Phase>('start')
  const [rows, setRows] = useState<ImportRow[]>([])
  const [progress, setProgress] = useState({ done: 0, total: 0, name: '' })
  const [outcomes, setOutcomes] = useState<Outcome[]>([])
  const [skippedKnown, setSkippedKnown] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [localPick, setLocalPick] = useState(false)
  const stop = useRef(false)

  useEffect(() => {
    void preloadPicker().catch(() => null)
    return () => {
      stop.current = true
      void stopReader()
    }
  }, [])

  const google = (e: unknown) => {
    if (e instanceof NeedGoogle) {
      lock('google')
      return true
    }
    return false
  }

  async function choose() {
    setError(null)
    if (isLocalGoogle) return setLocalPick(true)
    const token = driveToken()
    if (!token) return lock('google')
    try {
      const picked = await pickFromDrive(token)
      if (picked?.length) await read(picked)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  /** files chosen with this phone's / computer's own chooser (gallery, Files, and on Android also Google Drive) */
  function chooseLocal(list: FileList | null) {
    setError(null)
    const all = [...(list ?? [])]
    if (!all.length) return
    const ok = all.filter((f) => f.type === 'application/pdf' || f.type.startsWith('image/'))
    if (!ok.length) return setError('Choose photos or PDFs of your documents.')
    if (all.length > MAX_PICK) setError(`Only the first ${MAX_PICK} files are read this time; run Import again for the rest.`)
    void read(ok.map((f, i) => ({ driveId: `local-${Date.now()}-${i}`, name: f.name, mime: f.type, size: f.size, local: f })))
  }

  async function read(picked: PickedFile[]) {
    // a picked folder: the photos and PDFs inside it (and its sub-folders)
    const files: PickedFile[] = []
    for (const p of picked) {
      if (p.mime !== FOLDER_TYPE) {
        files.push(p)
        continue
      }
      try {
        const inside = await filesInPickedFolder(p.driveId)
        if (!inside.length) {
          setError(`No photos or PDFs could be opened inside the folder “${p.name}”. Open the folder in Google’s window and tick the files instead.`)
          continue
        }
        files.push(...inside)
      } catch (e) {
        if (google(e)) return
        setError((e as Error).message)
      }
    }
    const known = knownDriveIds()
    const fresh = files.filter((p) => p.local || !known.has(p.driveId))
    setSkippedKnown(files.length - fresh.length)
    if (fresh.length > MAX_PICK) setError(`Only the first ${MAX_PICK} files are read this time; run Import again for the rest.`)
    fresh.splice(MAX_PICK)
    if (!fresh.length) {
      if (files.length) setError('All the files you picked are already in DocVault.')
      return
    }
    stop.current = false
    setPhase('reading')
    const out: ReadFile[] = []
    for (const [i, p] of fresh.entries()) {
      if (stop.current) break
      keepOpen()
      setProgress({ done: i, total: fresh.length, name: p.name })
      try {
        const blob = p.local ?? (await readPickedFile(p.driveId))
        const { text, preview } = await readFile(blob, p.mime)
        out.push({ ...p, text, preview, unreadable: text.replace(/\s/g, '').length < 8 ? 'No words could be read from this file. Fill in the details yourself.' : null })
      } catch (e) {
        if (google(e)) return
        out.push({ ...p, text: '', preview: null, unreadable: (e as Error).message })
      }
    }
    void stopReader()
    if (!out.length || !data) return setPhase('start')
    setRows(buildRows(data, out))
    setPhase('review')
  }

  function problems(r: ImportRow): string | null {
    if (!r.title.trim()) return 'Give the document a name.'
    if (!r.category_id) return 'Choose the category.'
    for (const [label, v] of [
      ['issue date', r.issue_date],
      ['expiry date', r.expiry_date],
    ] as const)
      if (v && !isIsoDate(v)) return `The ${label} is not a complete date. Type it as DD-MM-YYYY.`
    if (r.issue_date && r.expiry_date && r.expiry_date < r.issue_date) return 'The expiry date cannot be before the issue date.'
    return null
  }

  async function doImport() {
    setError(null)
    const todo = rows.filter((r) => !r.skip)
    const bad = todo.find((r) => problems(r))
    if (bad) {
      setError(`“${bad.title || bad.files[0].name}”: ${problems(bad)}`)
      document.getElementById(bad.key)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return
    }
    setPhase('importing')
    const done: Outcome[] = []
    for (const [i, r] of todo.entries()) {
      keepOpen()
      setProgress({ done: i, total: todo.length, name: r.title })
      try {
        const result = await importDocument({
          doc: {
            member_id: r.member_id,
            category_id: r.category_id,
            type_id: r.type_id,
            title: r.title.trim(),
            doc_number: r.doc_number?.trim() || null,
            issue_date: r.issue_date || null,
            expiry_date: r.expiry_date || null,
            issued_by: r.issued_by,
            amount: null,
            notes: null,
          },
          files: r.files.map((f) => ({ driveId: f.driveId, name: f.name, label: f.label, file: f.local })),
        })
        done.push({ row: r, result })
      } catch (e) {
        if (google(e)) return
        done.push({ row: r, error: (e as Error).message })
      }
    }
    setOutcomes(done)
    setPhase('done')
  }

  const update = (key: string, patch: Partial<ImportRow>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  if (phase === 'reading' || phase === 'importing')
    return (
      <div className="mx-auto max-w-xl space-y-6">
        <PageHeader title="Import from Drive" />
        <Panel>
          <div className="space-y-4 text-sm" data-testid="import-progress">
            <p className="flex items-center gap-2 font-medium text-slate-900">
              <LoaderCircle className="size-4 animate-spin text-brand-700" />
              {phase === 'reading' ? `Reading ${progress.done + 1} of ${progress.total}…` : `Filing ${progress.done + 1} of ${progress.total}…`}
            </p>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${Math.round(((progress.done + 0.5) / Math.max(1, progress.total)) * 100)}%` }} />
            </div>
            <p className="truncate text-slate-500">{progress.name}</p>
            <p className="flex items-start gap-2 text-xs text-slate-500">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" />
              {phase === 'reading' ? 'Read on this device only. Nothing is sent to DocVault’s server.' : 'Renaming and moving the files in your Google Drive.'}
            </p>
            {phase === 'reading' && (
              <button type="button" className="btn-secondary" onClick={() => (stop.current = true)}>
                Stop and check what was read
              </button>
            )}
          </div>
        </Panel>
      </div>
    )

  if (phase === 'done') {
    const made = outcomes.filter((o) => o.result?.documentId)
    const moved = outcomes.reduce((n, o) => n + (o.result?.moved ?? 0), 0)
    const copied = outcomes.reduce((n, o) => n + (o.result?.copied ?? 0), 0)
    const uploaded = outcomes.reduce((n, o) => n + (o.result?.uploaded ?? 0), 0)
    return (
      <div className="mx-auto max-w-2xl space-y-6">
        <PageHeader title="Import finished" />
        <Panel>
          <div className="space-y-4 text-sm" data-testid="import-done">
            <Alert tone="success">
              {plural(made.length, 'document')} added.
              {moved ? ` ${plural(moved, 'file')} renamed and moved into your DocVault folder.` : ''}
              {uploaded ? ` ${plural(uploaded, 'file')} from this device saved into your DocVault folder.` : ''}
              {copied ? ` ${plural(copied, 'file')} copied (someone else owns the original).` : ''}
            </Alert>
            <ul className="divide-y divide-slate-100">
              {outcomes.map((o) => (
                <li key={o.row.key} className="flex items-start gap-2 py-2">
                  {o.result?.documentId ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-rose-600" />}
                  <span className="min-w-0 flex-1">
                    {o.result?.documentId ? (
                      <Link to={`/documents/${o.result.documentId}`} className="font-medium text-brand-700 hover:underline">
                        {o.row.title}
                      </Link>
                    ) : (
                      <span className="font-medium text-slate-900">{o.row.title}</span>
                    )}
                    <span className="block text-xs text-slate-500">
                      {o.error ??
                        [
                          o.result?.copied ? 'copied' : null,
                          o.result?.missing.length ? `not found in Drive: ${o.result.missing.join(', ')}` : null,
                          o.result?.already.length ? `already in DocVault: ${o.result.already.join(', ')}` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setRows([])
                  setOutcomes([])
                  setPhase('start')
                }}
              >
                <FolderInput className="size-4" /> Import more
              </button>
              <Link to="/" className="btn-primary">
                Go to Home
              </Link>
            </div>
          </div>
        </Panel>
      </div>
    )
  }

  if (phase === 'review') {
    const active = rows.filter((r) => !r.skip)
    const count = (c: ImportRow['confidence']) => active.filter((r) => r.confidence === c).length
    return (
      <div className="space-y-5">
        <PageHeader title="Check before filing" description="DocVault read your files on this device and filled in what it could. Check each one, change what is wrong, then file them." />
        <div className="flex flex-wrap gap-2 text-xs">
          <Badge c="sure" text={`${count('sure')} look right`} />
          <Badge c="check" text={`${count('check')} please check`} />
          <Badge c="none" text={`${count('none')} could not be read`} />
          {skippedKnown > 0 && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">{plural(skippedKnown, 'file')} already in DocVault, left out</span>}
        </div>
        <div className="space-y-4" data-testid="import-rows">
          {rows.map((r) => (
            <RowCard key={r.key} row={r} onChange={(p) => update(r.key, p)} onSplit={() => setRows((rs) => rs.flatMap((x) => (x.key === r.key ? splitRow(x) : [x])))} />
          ))}
        </div>
        {error && <Alert>{error}</Alert>}
        {/* above the phone's bottom menu bar (lg: no bar) */}
        <div className="sticky bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-40 flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white/95 p-3 shadow-lg backdrop-blur lg:bottom-3">
          <p className="w-full text-sm text-slate-600 sm:w-auto sm:flex-1">
            {plural(active.length, 'document')} with {plural(active.reduce((n, r) => n + r.files.length, 0), 'file')} will be filed. Skipped files stay where they are.
          </p>
          <button type="button" className="btn-secondary flex-1 sm:flex-none" onClick={() => setPhase('start')}>
            Cancel
          </button>
          <button type="button" className="btn-primary flex-[2] sm:flex-none" disabled={!active.length} onClick={() => void doImport()} data-testid="import-all">
            <FolderInput className="size-4" /> File {plural(active.length, 'document')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="Import from Drive" description="Bring the documents you already keep in Google Drive into DocVault." />
      <Panel>
        <div className="space-y-4 text-sm text-slate-700">
          <ol className="list-decimal space-y-2 pl-5">
            <li>
              <span className="font-medium text-slate-900">Pick</span> photos or PDFs of your documents in Google’s file picker (up to {MAX_PICK} at a time).
            </li>
            <li>
              <span className="font-medium text-slate-900">DocVault reads them on this device</span> and guesses the person, type, number and dates.
            </li>
            <li>
              <span className="font-medium text-slate-900">You check the list</span> and correct anything.
            </li>
            <li>
              <span className="font-medium text-slate-900">Each file is renamed and moved</span> into DocVault/&lt;Person&gt;/&lt;Category&gt; in your Drive.
            </li>
          </ol>
          <ul className="space-y-2 rounded-xl bg-slate-50 p-3 text-slate-600">
            <li className="flex gap-2">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" /> DocVault can open only the files you pick, never the rest of your Drive.
            </li>
            <li className="flex gap-2">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" /> Reading happens on this phone or computer. Nothing is sent to DocVault’s server or to anyone else.
            </li>
            <li className="flex gap-2">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" /> For Aadhaar, only the last 4 digits are kept unless you type the full number.
            </li>
          </ul>
          <div className="rounded-xl border border-brand-100 bg-brand-50/60 p-3 text-slate-700">
            <p className="font-medium text-slate-900">Choose many at once</p>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              <li>
                <span className="font-medium">Whole folder:</span> in Google’s window, select a folder (for example “Documents”): everything in it is read.
              </li>
              <li>
                <span className="font-medium">Several files:</span> tick each one, or hold <kbd className="rounded border bg-white px-1">Ctrl</kbd> and click.
              </li>
              <li>
                <span className="font-medium">On a phone:</span> use “From this phone”: press and hold one file, then tap the others. On Android you can open Google Drive there
                too. These are added to DocVault as new files; the originals stay where they were.
              </li>
            </ul>
          </div>
          {!pickerReady && <Alert tone="warning">Import is not switched on for this DocVault yet. The person who runs DocVault needs to add Google’s file-picker key.</Alert>}
          {error && <Alert>{error}</Alert>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" disabled={!pickerReady} onClick={() => void choose()} data-testid="choose-files">
              <FolderInput className="size-4" /> Choose from Google Drive
            </button>
            <label className="btn-secondary cursor-pointer" data-testid="choose-local">
              <Smartphone className="size-4" /> From this phone / computer
              <input
                type="file"
                multiple
                accept="image/*,application/pdf"
                className="sr-only"
                data-testid="local-files"
                onChange={(e) => {
                  chooseLocal(e.target.files)
                  e.target.value = ''
                }}
              />
            </label>
          </div>
        </div>
      </Panel>
      {localPick && (
        <LocalPicker
          onClose={() => setLocalPick(false)}
          onPicked={(p) => {
            setLocalPick(false)
            void read(p)
          }}
        />
      )}
    </div>
  )
}

function Badge({ c, text }: { c: ImportRow['confidence']; text: string }) {
  return (
    <span
      className={cn(
        'rounded-full px-2.5 py-1 font-medium',
        c === 'sure' && 'bg-emerald-50 text-emerald-700',
        c === 'check' && 'bg-amber-50 text-amber-800',
        c === 'none' && 'bg-slate-100 text-slate-600',
      )}
    >
      {text}
    </span>
  )
}

/** one document of the check list */
function RowCard({ row, onChange, onSplit }: { row: ImportRow; onChange: (p: Partial<ImportRow>) => void; onSplit: () => void }) {
  const { members, categories, types } = useReference()
  const [show, setShow] = useState(false)
  const [newName, setNewName] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const typesHere = types.filter((t) => t.category_id === row.category_id && (t.is_active || t.id === row.type_id))
  const type = types.find((t) => t.id === row.type_id)
  const id = (f: string) => `${row.key}-${f}`

  async function addPerson() {
    const name = (newName ?? '').trim()
    if (!name) return setError('Type the person’s name.')
    setBusy(true)
    setError(null)
    try {
      await saveMember(null, { name, relation: 'other' })
      const m = (await fetchMembers()).find((x) => x.name.toLowerCase() === name.toLowerCase())
      onChange({ member_id: m?.id ?? null })
      setNewName(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div id={row.key} className={cn('panel p-4', row.skip && 'opacity-60')} data-testid="import-row">
      <div className="flex flex-col gap-4 sm:flex-row">
        <div className="flex shrink-0 gap-2 sm:w-40 sm:flex-col">
          {row.files.map((f, i) => (
            <div key={f.driveId} className="w-28 sm:w-40">
              {f.preview ? (
                <img src={f.preview} alt="" className="h-24 w-full rounded-lg border border-slate-200 bg-slate-50 object-contain" />
              ) : (
                <div className="flex h-24 w-full items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-400">
                  <FileText className="size-6" />
                </div>
              )}
              <p className="mt-1 truncate text-xs text-slate-500" title={f.name}>
                {f.name}
              </p>
              <select
                aria-label={`Label for ${f.name}`}
                className="field-input mt-1 h-8 py-0 text-xs"
                value={f.label ?? ''}
                onChange={(e) => onChange({ files: row.files.map((x, j) => (j === i ? { ...x, label: e.target.value || null } : x)) })}
                disabled={row.skip}
              >
                <option value="">No label</option>
                {LABELS.map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            </div>
          ))}
        </div>

        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge c={row.confidence} text={row.confidence === 'sure' ? 'Looks right' : row.confidence === 'check' ? 'Please check' : 'Couldn’t read'} />
            {row.notes.map((n) => (
              <span key={n} className="text-xs text-amber-800">
                {n}
              </span>
            ))}
            <span className="flex-1" />
            {row.files.length > 1 && !row.skip && (
              <button type="button" className="btn-secondary h-8 px-2.5 text-xs" onClick={onSplit}>
                <Split className="size-3.5" /> Separate documents
              </button>
            )}
            <button type="button" className="btn-secondary h-8 px-2.5 text-xs" onClick={() => onChange({ skip: !row.skip })} data-testid="skip-row">
              {row.skip ? (
                <>
                  <Undo2 className="size-3.5" /> Include
                </>
              ) : (
                'Skip'
              )}
            </button>
          </div>

          {!row.skip && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Whose document" htmlFor={id('member')}>
                {newName === null ? (
                  <select
                    id={id('member')}
                    className="field-input"
                    value={row.member_id ?? FAMILY}
                    onChange={(e) => (e.target.value === '__new' ? setNewName('') : onChange({ member_id: e.target.value === FAMILY ? null : e.target.value }))}
                  >
                    {members
                      .filter((m) => m.is_active || m.id === row.member_id)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    <option value={FAMILY}>Family (shared)</option>
                    <option value="__new">+ Add a new person…</option>
                  </select>
                ) : (
                  <div className="flex gap-2">
                    <input id={id('member')} className="field-input" placeholder="Name" value={newName} onChange={(e) => setNewName(e.target.value)} autoFocus />
                    <button type="button" className="btn-primary px-3" disabled={busy} onClick={() => void addPerson()} aria-label="Add person">
                      {busy ? <LoaderCircle className="size-4 animate-spin" /> : <UserPlus className="size-4" />}
                    </button>
                    <button type="button" className="btn-secondary px-3" onClick={() => setNewName(null)}>
                      Cancel
                    </button>
                  </div>
                )}
              </Field>
              <Field label="Category" htmlFor={id('category')}>
                <select id={id('category')} className="field-input" value={row.category_id} onChange={(e) => onChange({ category_id: e.target.value, type_id: null })}>
                  {categories
                    .filter((c) => c.is_active || c.id === row.category_id)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </Field>
              <Field label="Type" htmlFor={id('type')}>
                <select
                  id={id('type')}
                  className="field-input"
                  value={row.type_id ?? ''}
                  onChange={(e) => {
                    const next = types.find((t) => t.id === e.target.value)
                    onChange({ type_id: e.target.value || null, title: !row.title.trim() || row.title === type?.name ? (next?.name ?? row.title) : row.title })
                  }}
                >
                  <option value="">—</option>
                  {typesHere.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Name" htmlFor={id('title')}>
                <input id={id('title')} className="field-input" value={row.title} maxLength={150} onChange={(e) => onChange({ title: e.target.value })} />
              </Field>
              <Field label="Number" htmlFor={id('number')}>
                <div className="flex gap-2">
                  <input
                    id={id('number')}
                    className="field-input font-mono"
                    type={show ? 'text' : 'password'}
                    autoComplete="off"
                    value={row.doc_number ?? ''}
                    onChange={(e) => onChange({ doc_number: e.target.value })}
                  />
                  <button type="button" className="btn-secondary px-3" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide number' : 'Show number'}>
                    {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </Field>
              <Field label="Issue date" htmlFor={id('issue')}>
                <DateInput id={id('issue')} value={row.issue_date ?? ''} onChange={(v) => onChange({ issue_date: v || null })} />
              </Field>
              {(type?.has_expiry || row.expiry_date) && (
                <Field label="Expiry date" htmlFor={id('expiry')}>
                  <DateInput id={id('expiry')} value={row.expiry_date ?? ''} onChange={(v) => onChange({ expiry_date: v || null })} />
                </Field>
              )}
            </div>
          )}
          {error && <Alert>{error}</Alert>}
        </div>
      </div>
    </div>
  )
}

/** The local test copy only: a pretend file picker over the pretend Drive (dev/local-server.mjs). */
function LocalPicker({ onPicked, onClose }: { onPicked: (files: PickedFile[]) => void; onClose: () => void }) {
  const { driveToken } = useVault()
  const [files, setFiles] = useState<{ id: string; name: string; mimeType: string; size: string }[] | null>(null)
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const auth = { Authorization: `Bearer ${driveToken() ?? ''}` }
  useEffect(() => {
    void fetch(`${GOOGLE_API}/picker-list`, { headers: { Authorization: `Bearer ${driveToken() ?? ''}` } })
      .then((r) => r.json())
      .then((list) => setFiles(list.filter((f: { mimeType: string }) => PICK_TYPES.includes(f.mimeType) || f.mimeType === FOLDER_TYPE)))
  }, [driveToken])
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" data-testid="local-picker">
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
        <h2 className="text-lg font-semibold text-slate-900">Pretend Google file picker (local test)</h2>
        <ul className="mt-3 max-h-80 space-y-1 overflow-auto text-sm">
          {(files ?? []).map((f) => (
            <li key={f.id}>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={chosen.has(f.id)}
                  onChange={(e) =>
                    setChosen((s) => {
                      const n = new Set(s)
                      if (e.target.checked) n.add(f.id)
                      else n.delete(f.id)
                      return n
                    })
                  }
                />
                {f.name}
              </label>
            </li>
          ))}
          {files && !files.length && <li className="text-slate-500">No photos or PDFs in this Drive.</li>}
        </ul>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={!chosen.size}
            data-testid="local-picker-select"
            onClick={async () => {
              const ids = [...chosen]
              await fetch(`${GOOGLE_API}/picker-grant`, { method: 'POST', headers: auth, body: JSON.stringify({ ids }) })
              onPicked((files ?? []).filter((f) => chosen.has(f.id)).map((f) => ({ driveId: f.id, name: f.name, mime: f.mimeType, size: Number(f.size) })))
            }}
          >
            Select
          </button>
        </div>
      </div>
    </div>
  )
}
