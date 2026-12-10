import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { LoaderCircle } from 'lucide-react'
import DateInput from '@/components/ui/DateInput'
import { Alert, Field, Loading, Panel } from '@/components/ui/bits'
import { Crumbs, personHref } from '@/documents/parts'
import { FilePicker, uploadAll, type PendingFile } from '@/files/FileList'
import { createDocument, fetchDocument, renewDocument, tidyDocumentFiles, updateDocument } from '@/data/api'
import { useReference } from '@/data/ReferenceProvider'
import { FAMILY } from '@/lib/docs'
import { isIsoDate } from '@/lib/format'
import { useLoad } from '@/lib/useLoad'
import type { DocInput, DocRow } from '@/types'
import NotFound from './NotFound'

type Mode = 'new' | 'edit' | 'renew'

interface FormState {
  member: string
  category: string
  type: string
  title: string
  number: string
  issue: string
  expiry: string
  issuedBy: string
  amount: string
  notes: string
}

const fromDoc = (d: DocRow, mode: Mode): FormState => ({
  member: d.member_id ?? FAMILY,
  category: d.category_id,
  type: d.type_id ?? '',
  title: d.title,
  number: d.doc_number ?? '',
  // a renewed copy gets new dates
  issue: mode === 'renew' ? '' : (d.issue_date ?? ''),
  expiry: mode === 'renew' ? '' : (d.expiry_date ?? ''),
  issuedBy: d.issued_by ?? '',
  amount: d.amount === null ? '' : String(d.amount),
  notes: d.notes ?? '',
})

/** Add a document, change one, or renew one (a new current copy; the earlier copy becomes "Old copy"). */
export default function DocumentFormPage({ mode }: { mode: Mode }) {
  const { documentId = '' } = useParams()
  const [params] = useSearchParams()
  const { members, categories, types, can } = useReference()
  const navigate = useNavigate()
  const existing = useLoad(async () => (mode === 'new' ? null : fetchDocument(documentId)), [mode, documentId])
  const [form, setForm] = useState<FormState | null>(null)
  const [files, setFiles] = useState<PendingFile[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // starting values: the document (edit / renew), or the person and category the page was opened from
  useEffect(() => {
    if (form) return
    if (mode === 'new') {
      const member = params.get('member') ?? ''
      const category = params.get('category') ?? ''
      setForm({
        member: member === FAMILY || members.some((m) => m.id === member) ? member : '',
        category: categories.some((c) => c.id === category) ? category : '',
        type: '',
        title: '',
        number: '',
        issue: '',
        expiry: '',
        issuedBy: '',
        amount: '',
        notes: '',
      })
    } else if (existing.data) setForm(fromDoc(existing.data, mode))
  }, [form, mode, params, members, categories, existing.data])

  if (!can('edit')) return <Alert>Your login can only view documents. Ask the Owner for Full access to add or change them.</Alert>
  if (existing.error) return <Alert>{existing.error}</Alert>
  if (mode !== 'new' && !existing.loading && !existing.data) return <NotFound />
  if (!form) return <Loading />
  if (mode === 'renew' && existing.data?.status === 'old') return <Alert>Only the current copy of a document can be renewed.</Alert>

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => (f ? { ...f, [key]: value } : f))
  const typesHere = types.filter((t) => t.category_id === form.category && (t.is_active || t.id === form.type))
  const type = types.find((t) => t.id === form.type)
  const people = members.filter((m) => m.is_active || m.id === form.member)
  const cats = categories.filter((c) => c.is_active || c.id === form.category)
  const old = existing.data
  const lock = mode === 'renew' // a renewed copy stays with the same person, category and type

  function chooseType(id: string) {
    const prev = types.find((t) => t.id === form!.type)
    const next = types.find((t) => t.id === id)
    setForm((f) => (f ? { ...f, type: id, title: !f.title.trim() || f.title === prev?.name ? (next?.name ?? f.title) : f.title } : f))
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const f = form!
    setError(null)
    if (!f.member) return setError('Choose whose document this is (or Family).')
    if (!f.category) return setError('Choose the category.')
    if (!f.title.trim()) return setError('Give the document a name, for example "Passport".')
    for (const [label, v] of [
      ['issue date', f.issue],
      ['expiry date', f.expiry],
    ] as const)
      if (v && !isIsoDate(v)) return setError(`The ${label} is not a complete date. Type it as DD-MM-YYYY.`)
    if (f.issue && f.expiry && f.expiry < f.issue) return setError('The expiry date cannot be before the issue date.')
    const amount = f.amount.trim() === '' ? null : Number(f.amount.replace(/[,₹\s]/g, ''))
    if (amount !== null && (!Number.isFinite(amount) || amount < 0)) return setError('Enter the amount as a number, for example 25000.')
    const input: DocInput = {
      member_id: f.member === FAMILY ? null : f.member,
      category_id: f.category,
      type_id: f.type || null,
      title: f.title.trim(),
      doc_number: f.number.trim() || null,
      issue_date: f.issue || null,
      expiry_date: f.expiry || null,
      issued_by: f.issuedBy.trim() || null,
      amount,
      notes: f.notes.trim() || null,
    }

    try {
      setBusy('Saving…')
      let id = documentId
      if (mode === 'new') id = await createDocument(input)
      else if (mode === 'renew') id = await renewDocument(documentId, input)
      else {
        await updateDocument(documentId, input)
        // its files in Drive follow a new person / category / name
        if (old && old.file_count > 0 && (old.member_id !== input.member_id || old.category_id !== input.category_id || old.title !== input.title)) {
          setBusy('Moving its files in Google Drive…')
          await tidyDocumentFiles(documentId).catch(() => null)
        }
      }
      let notice: string | undefined
      if (files.length) {
        setBusy(`Uploading 0 of ${files.length}…`)
        const failed = await uploadAll(id, files, (n) => setBusy(`Uploading ${n} of ${files.length}…`))
        if (failed.length) notice = `Saved, but these files were not uploaded: ${failed.join(' · ')}. Upload them again from the Files box.`
      }
      navigate(`/documents/${id}`, { replace: true, state: notice ? { notice } : undefined })
    } catch (err) {
      setError((err as Error).message)
      setBusy(null)
    }
  }

  const title = mode === 'new' ? 'Add document' : mode === 'renew' ? `Renew: ${old?.title}` : `Edit: ${old?.title}`
  const back = mode === 'new' ? (form.member ? personHref(form.member === FAMILY ? null : form.member) : '/') : `/documents/${documentId}`

  return (
    <div className="mx-auto max-w-3xl">
      <Crumbs items={[{ label: 'Home', to: '/' }, ...(old ? [{ label: old.title, to: `/documents/${old.id}` }] : []), { label: mode === 'new' ? 'Add document' : mode === 'renew' ? 'Renew' : 'Edit' }]} />
      <h1 className="mb-1 text-2xl font-bold text-slate-900">{title}</h1>
      {mode === 'renew' && (
        <p className="mb-5 text-sm text-slate-500">Enter the new copy's dates (and number, if it changed) and upload the new paper. The current copy stays as an Old copy in the history.</p>
      )}
      {mode !== 'renew' && <div className="mb-5" />}

      <form onSubmit={submit} className="space-y-5" data-testid="document-form">
        <Panel>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Whose document" htmlFor="d-member">
              <select id="d-member" value={form.member} onChange={(e) => set('member', e.target.value)} className="field-input" disabled={lock}>
                <option value="">Choose…</option>
                {people.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
                <option value={FAMILY}>Family (shared)</option>
              </select>
            </Field>
            <Field label="Category" htmlFor="d-category">
              <select
                id="d-category"
                value={form.category}
                onChange={(e) => setForm((f) => (f ? { ...f, category: e.target.value, type: '' } : f))}
                className="field-input"
                disabled={lock}
              >
                <option value="">Choose…</option>
                {cats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Type" htmlFor="d-type" hint={!form.category ? 'Choose the category first.' : undefined}>
              <select id="d-type" value={form.type} onChange={(e) => chooseType(e.target.value)} className="field-input" disabled={!form.category || lock}>
                <option value="">— (none)</option>
                {typesHere.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Name" htmlFor="d-title" hint="What you will look for, e.g. “Passport”, “LIC Jeevan Anand”, “10th marksheet”.">
              <input id="d-title" value={form.title} onChange={(e) => set('title', e.target.value)} maxLength={150} className="field-input" required />
            </Field>
            <Field label="Number" htmlFor="d-number" hint="Shown hidden (XXXX 1234) until someone presses the eye." className="sm:col-span-2">
              <input id="d-number" value={form.number} onChange={(e) => set('number', e.target.value)} maxLength={100} className="field-input font-mono" autoComplete="off" spellCheck={false} />
            </Field>
            <Field label="Issue date" htmlFor="d-issue">
              <DateInput id="d-issue" value={form.issue} onChange={(v) => set('issue', v)} className="field-input" />
            </Field>
            <Field label="Expiry date" htmlFor="d-expiry" hint={type?.has_expiry ? `${type.name} usually has one: DocVault warns 30 days before.` : 'Leave empty if it never expires.'}>
              <DateInput id="d-expiry" value={form.expiry} onChange={(v) => set('expiry', v)} className="field-input" />
            </Field>
            <Field label="Issued by" htmlFor="d-by" hint="Office, company or school.">
              <input id="d-by" value={form.issuedBy} onChange={(e) => set('issuedBy', e.target.value)} maxLength={150} className="field-input" />
            </Field>
            <Field label="Amount (₹, optional)" htmlFor="d-amount" hint="Premium, sum insured, FD amount, price…">
              <input id="d-amount" value={form.amount} onChange={(e) => set('amount', e.target.value)} inputMode="decimal" className="field-input" />
            </Field>
            <Field label="Notes" htmlFor="d-notes" className="sm:col-span-2">
              <textarea id="d-notes" value={form.notes} onChange={(e) => set('notes', e.target.value)} maxLength={2000} rows={3} className="field-textarea" />
            </Field>
          </div>
        </Panel>

        {mode !== 'edit' && (
          <Panel title={mode === 'renew' ? 'The new paper' : 'Files'}>
            <FilePicker files={files} onChange={setFiles} disabled={!!busy} />
          </Panel>
        )}

        {error && <Alert>{error}</Alert>}
        <div className="flex flex-wrap justify-end gap-2">
          <Link to={back} className="btn-secondary">
            Cancel
          </Link>
          <button type="submit" className="btn-primary" disabled={!!busy} data-testid="save-document">
            {busy && <LoaderCircle className="size-4 animate-spin" />}
            {busy ?? (mode === 'renew' ? 'Save new copy' : mode === 'new' ? 'Save document' : 'Save changes')}
          </button>
        </div>
      </form>
    </div>
  )
}
