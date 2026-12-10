import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ArchiveRestore, Check, Copy, Eye, EyeOff, Pencil, RefreshCw, Trash2 } from 'lucide-react'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import { Alert, Detail, HistoryList, Loading, Panel, Pill } from '@/components/ui/bits'
import { Crumbs, DocumentList, ExpiryBadge, personHref } from '@/documents/parts'
import FileList from '@/files/FileList'
import { deleteDocument, fetchCopies, fetchDocument, fetchHistory, setDocumentStatus } from '@/data/api'
import { useReference } from '@/data/ReferenceProvider'
import { maskNumber } from '@/lib/docs'
import { formatDate, formatDateTime, formatINR } from '@/lib/format'
import { categoryIcon, plural } from '@/lib/labels'
import { useLoad } from '@/lib/useLoad'
import NotFound from './NotFound'

/** One document: details (number hidden until asked), files, earlier copies, history; edit, renew, delete. */
export default function DocumentPage() {
  const { documentId = '' } = useParams()
  const { can } = useReference()
  const navigate = useNavigate()
  const doc = useLoad(() => fetchDocument(documentId), [documentId])
  const copies = useLoad(async () => (doc.data ? fetchCopies(doc.data) : null), [doc.data])
  const history = useLoad(() => fetchHistory({ documentId }), [documentId])
  const [deleting, setDeleting] = useState(false)
  const [trash, setTrash] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (doc.error) return <Alert>{doc.error}</Alert>
  if (!doc.data) return doc.loading ? <Loading /> : <NotFound />
  const d = doc.data
  const Icon = categoryIcon(d.category_icon)
  const person = d.member_name ?? 'Family'
  const edit = can('edit')
  const reload = async () => {
    await Promise.all([doc.reload(), history.reload()])
  }

  return (
    <div>
      <Crumbs
        items={[
          { label: 'Home', to: '/' },
          { label: person, to: personHref(d.member_id) },
          { label: d.category_name, to: `${personHref(d.member_id)}/${d.category_id}` },
          { label: d.title },
        ]}
      />
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-100">
            <Icon className="size-6" />
          </span>
          <div className="min-w-0">
            <h1 className="break-words text-2xl font-bold text-slate-900">{d.title}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500">
              <span>{[d.type_name, person].filter(Boolean).join(' · ')}</span>
              {d.status === 'old' && <Pill className="bg-slate-100 text-slate-600 ring-slate-200">Old copy</Pill>}
              <ExpiryBadge doc={d} />
            </div>
          </div>
        </div>
        {edit && (
          <div className="flex flex-wrap gap-2">
            {d.status === 'current' && (
              <Link to={`/documents/${d.id}/renew`} className="btn-primary" data-testid="renew">
                <RefreshCw className="size-4" /> Renew
              </Link>
            )}
            <Link to={`/documents/${d.id}/edit`} className="btn-secondary">
              <Pencil className="size-4" /> Edit
            </Link>
            <button type="button" className="btn-secondary text-red-700" onClick={() => setDeleting(true)} aria-label="Delete document">
              <Trash2 className="size-4" />
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="mb-4">
          <Alert>{error}</Alert>
        </div>
      )}
      {d.status === 'old' && copies.data?.newer && (
        <div className="mb-4">
          <Alert tone="info">
            This is an old copy. The current one is{' '}
            <Link to={`/documents/${copies.data.newer.id}`} className="font-semibold underline">
              {copies.data.newer.title}
              {copies.data.newer.expiry_date ? `, valid till ${formatDate(copies.data.newer.expiry_date)}` : ''}
            </Link>
            .
          </Alert>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-5">
        <div className="space-y-5 lg:col-span-3">
          <Panel title="Details">
            <dl className="grid gap-4 sm:grid-cols-2">
              <Detail label="Number" className="sm:col-span-2">
                {d.doc_number ? <NumberField value={d.doc_number} /> : null}
              </Detail>
              <Detail label="Issue date">{d.issue_date ? formatDate(d.issue_date) : null}</Detail>
              <Detail label="Expiry date">{d.expiry_date ? formatDate(d.expiry_date) : null}</Detail>
              <Detail label="Issued by">{d.issued_by}</Detail>
              <Detail label="Amount">{d.amount !== null ? formatINR(d.amount) : null}</Detail>
              <Detail label="Notes" className="sm:col-span-2">
                {d.notes ? <span className="whitespace-pre-line">{d.notes}</span> : null}
              </Detail>
              <Detail label="Added">{formatDateTime(d.created_at)}</Detail>
              <Detail label="Last changed">{formatDateTime(d.updated_at)}</Detail>
            </dl>
          </Panel>
          <Panel title={`Files${d.file_count ? ` (${d.file_count})` : ''}`}>
            <FileList documentId={d.id} canEdit={edit} onChanged={reload} />
          </Panel>
        </div>
        <div className="space-y-5 lg:col-span-2">
          {copies.data && copies.data.older.length > 0 && (
            <section className="panel overflow-hidden">
              <h2 className="border-b border-slate-100 px-4 py-3 text-[15px] font-semibold text-slate-900 sm:px-5">Earlier copies ({copies.data.older.length})</h2>
              <DocumentList docs={copies.data.older} showPerson={false} empty="" />
            </section>
          )}
          {edit && d.status === 'old' && !copies.data?.newer && (
            <Panel title="Old copy">
              <p className="text-sm text-slate-600">This copy is marked old, and no newer copy exists. Make it the current copy again?</p>
              <button
                type="button"
                className="btn-secondary mt-3"
                disabled={busy}
                onClick={async () => {
                  setBusy(true)
                  try {
                    await setDocumentStatus(d.id, 'current')
                    await reload()
                  } catch (e) {
                    setError((e as Error).message)
                  } finally {
                    setBusy(false)
                  }
                }}
              >
                <ArchiveRestore className="size-4" /> Make current
              </button>
            </Panel>
          )}
          <Panel title="History">{history.data ? <HistoryList items={history.data} /> : <Loading />}</Panel>
        </div>
      </div>

      <ConfirmDialog
        open={deleting}
        title="Delete this document?"
        tone="danger"
        confirmLabel="Delete"
        busy={busy}
        error={error}
        message={
          <>
            <p>
              “{d.title}” of {person} is deleted from DocVault{d.file_count ? `, with its ${plural(d.file_count, 'file')}` : ''}. The history keeps a note. This cannot be undone.
            </p>
            {d.file_count > 0 && (
              <label className="flex items-start gap-2 rounded-lg bg-slate-50 p-3">
                <input type="checkbox" checked={trash} onChange={(e) => setTrash(e.target.checked)} className="mt-0.5 size-4 rounded border-slate-300 text-brand-600" />
                <span>Also move its files in your Google Drive to the bin (they can be restored from there for 30 days). Untick to keep them in your DocVault folder.</span>
              </label>
            )}
            {d.status === 'current' && d.expiry_date && <p className="text-amber-800">Renewing it? Press Cancel and use Renew instead: that keeps this copy as history.</p>}
          </>
        }
        onCancel={() => {
          setDeleting(false)
          setError(null)
        }}
        onConfirm={async () => {
          setBusy(true)
          setError(null)
          try {
            const warning = await deleteDocument(d.id, trash)
            navigate(`${personHref(d.member_id)}/${d.category_id}`, { replace: true, state: { notice: warning ?? `“${d.title}” was deleted.` } })
          } catch (e) {
            setError((e as Error).message)
            setBusy(false)
          }
        }}
      />
    </div>
  )
}

/** The document number: hidden as XXXX XXXX 1234 until the eye is pressed; copy button. */
function NumberField({ value }: { value: string }) {
  const [shown, setShown] = useState(false)
  const [copied, setCopied] = useState(false)
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className="font-mono text-base tracking-wide" data-testid="doc-number">
        {shown ? value : maskNumber(value)}
      </span>
      <button type="button" className="icon-btn size-8" onClick={() => setShown((v) => !v)} aria-label={shown ? 'Hide number' : 'Show number'}>
        {shown ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
      <button
        type="button"
        className="icon-btn size-8"
        aria-label="Copy number"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value)
            setCopied(true)
            window.setTimeout(() => setCopied(false), 1500)
          } catch {
            setShown(true)
          }
        }}
      >
        {copied ? <Check className="size-4 text-emerald-600" /> : <Copy className="size-4" />}
      </button>
    </span>
  )
}
