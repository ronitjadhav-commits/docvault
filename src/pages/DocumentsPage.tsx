import { useMemo } from 'react'
import { useSearchParams } from 'react-router'
import { Search } from 'lucide-react'
import PageHeader from '@/components/ui/PageHeader'
import { Alert, Loading } from '@/components/ui/bits'
import { DocumentList } from '@/documents/parts'
import { fetchDocuments } from '@/data/api'
import { useReference } from '@/data/ReferenceProvider'
import { FAMILY } from '@/lib/docs'
import { plural } from '@/lib/labels'
import { useLoad } from '@/lib/useLoad'
import type { DocRow } from '@/types'

const EXPIRY = [
  { key: '', label: 'Any expiry' },
  { key: 'expired', label: 'Expired' },
  { key: '30', label: 'Next 30 days' },
  { key: '90', label: 'Next 90 days' },
  { key: 'none', label: 'No expiry date' },
]

/** words to search in: name, type, person, category, number (with and without spaces), issuer, notes */
const haystack = (d: DocRow) =>
  [d.title, d.type_name, d.member_name ?? 'Family', d.category_name, d.doc_number, d.doc_number?.replace(/[\s-]/g, ''), d.issued_by, d.notes].filter(Boolean).join(' ').toLowerCase()

/** All documents: search box and filters (person, category, expiry, old copies). The filters live in the address. */
export default function DocumentsPage() {
  const { members, categories } = useReference()
  const docs = useLoad(fetchDocuments, [])
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const member = params.get('member') ?? ''
  const category = params.get('category') ?? ''
  const expiry = params.get('expiry') ?? ''
  const old = params.get('old') === '1'

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    return (docs.data ?? []).filter((d) => {
      if (!old && d.status === 'old') return false
      if (member && (member === FAMILY ? d.member_id !== null : d.member_id !== member)) return false
      if (category && d.category_id !== category) return false
      if (expiry === 'none' && d.expiry_date) return false
      if (expiry === 'expired' && !(d.days_left !== null && d.days_left < 0)) return false
      if ((expiry === '30' || expiry === '90') && !(d.days_left !== null && d.days_left <= Number(expiry))) return false
      if (words.length) {
        const h = haystack(d)
        if (!words.every((w) => h.includes(w))) return false
      }
      return true
    })
  }, [docs.data, q, member, category, expiry, old])

  return (
    <div>
      <PageHeader title="All documents" description={docs.data ? `${plural(shown.length, 'document')} shown` : undefined} />
      <div className="panel mb-4 space-y-3 p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={q}
            onChange={(e) => set('q', e.target.value)}
            placeholder="Name, type, number, issued by, notes…"
            aria-label="Search"
            className="field-input mt-0 pl-10"
            data-testid="search-box"
          />
        </div>
        <div className="grid gap-2 sm:grid-cols-4">
          <select aria-label="Person" value={member} onChange={(e) => set('member', e.target.value)} className="field-input mt-0">
            <option value="">Everyone</option>
            {members.filter((m) => m.is_active).map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
            <option value={FAMILY}>Family (shared)</option>
          </select>
          <select aria-label="Category" value={category} onChange={(e) => set('category', e.target.value)} className="field-input mt-0">
            <option value="">All categories</option>
            {categories.filter((c) => c.is_active).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select aria-label="Expiry" value={expiry} onChange={(e) => set('expiry', e.target.value)} className="field-input mt-0">
            {EXPIRY.map((x) => (
              <option key={x.key} value={x.key}>
                {x.label}
              </option>
            ))}
          </select>
          <label className="flex h-10 items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" checked={old} onChange={(e) => set('old', e.target.checked ? '1' : '')} className="size-4 rounded border-slate-300 text-brand-600" />
            Show old copies
          </label>
        </div>
      </div>
      {docs.error ? (
        <Alert>{docs.error}</Alert>
      ) : !docs.data ? (
        <Loading />
      ) : (
        <section className="panel overflow-hidden">
          <DocumentList docs={shown} showCategory empty={q || member || category || expiry ? 'No document matches. Try fewer words or clear a filter.' : 'No documents yet.'} />
        </section>
      )}
    </div>
  )
}
