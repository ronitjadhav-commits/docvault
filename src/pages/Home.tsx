import { Link } from 'react-router'
import { CalendarClock, Clock, FolderInput, Plus, Settings, Users } from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import { Alert, Loading } from '@/components/ui/bits'
import { DocumentList, PersonTile } from '@/documents/parts'
import { fetchDocuments } from '@/data/api'
import { useReference } from '@/data/ReferenceProvider'
import { FAMILY, needsAttention } from '@/lib/docs'
import { relationLabel } from '@/lib/labels'
import { useLoad } from '@/lib/useLoad'
import { pickerReady } from '@/import/picker'

/** Home: a tile per person (+ Family), what is expiring, and what was added lately. */
export default function Home() {
  const { profile } = useAuth()
  const { members, can } = useReference()
  const docs = useLoad(fetchDocuments, [])
  const people = members.filter((m) => m.is_active)
  const first = (profile?.display_name ?? '').split(' ')[0]

  if (docs.error) return <Alert>{docs.error}</Alert>
  if (!docs.data) return <Loading />
  const current = docs.data.filter((d) => d.status === 'current')
  const countFor = (id: string | null) => current.filter((d) => d.member_id === id)
  const attention = current.filter(needsAttention).sort((a, b) => (a.days_left ?? 0) - (b.days_left ?? 0))
  const recent = [...current].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5)

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 sm:text-[28px]">{first ? `Namaste, ${first}` : 'DocVault'}</h1>
          <p className="mt-1 text-sm text-slate-500">
            {current.length ? `${current.length} documents for ${people.length} ${people.length === 1 ? 'person' : 'people'} and the family.` : 'Your family’s documents, in one safe place.'}
          </p>
        </div>
        {can('edit') && (
          <Link to="/documents/new" className="btn-primary hidden sm:inline-flex">
            <Plus className="size-4" /> Add document
          </Link>
        )}
      </div>

      {!people.length && (
        <div className="panel flex flex-col items-start gap-3 p-5 sm:flex-row sm:items-center">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
            <Users className="size-5" />
          </span>
          <div className="flex-1">
            <p className="font-semibold text-slate-900">Start by adding your family</p>
            <p className="text-sm text-slate-500">Each person gets a tile here; their documents sit inside, by category.{!can('settings') && ' Ask the Owner to add family members.'}</p>
          </div>
          {can('settings') && (
            <Link to="/settings#members" className="btn-primary">
              <Settings className="size-4" /> Add family members
            </Link>
          )}
        </div>
      )}

      {!current.length && can('edit') && pickerReady && (
        <div className="panel flex flex-col items-start gap-3 p-5 sm:flex-row sm:items-center" data-testid="import-offer">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
            <FolderInput className="size-5" />
          </span>
          <div className="flex-1">
            <p className="font-semibold text-slate-900">Already have documents in your Google Drive?</p>
            <p className="text-sm text-slate-500">Pick them, DocVault reads them on this device, you check the list, and they are renamed and filed by person and category.</p>
          </div>
          <Link to="/import" className="btn-primary">
            <FolderInput className="size-4" /> Import from Drive
          </Link>
        </div>
      )}

      <section aria-label="Family">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
          {people.map((m, i) => {
            const mine = countFor(m.id)
            return <PersonTile key={m.id} to={`/people/${m.id}`} name={m.name} sub={relationLabel[m.relation]} count={mine.length} countText={`${mine.length} document${mine.length === 1 ? '' : 's'}`} attention={mine.filter(needsAttention).length} index={i} />
          })}
          <PersonTile
            to={`/people/${FAMILY}`}
            name="Family"
            sub="Shared papers"
            count={countFor(null).length}
            countText={`${countFor(null).length} document${countFor(null).length === 1 ? '' : 's'}`}
            attention={countFor(null).filter(needsAttention).length}
            index={people.length}
            icon={Users}
          />
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="panel overflow-hidden" data-testid="expiring-panel">
          <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 sm:px-5">
            <h2 className="flex items-center gap-2 text-[15px] font-semibold text-slate-900">
              <CalendarClock className="size-4 text-amber-600" /> Expiring soon
            </h2>
            <Link to="/expiring" className="text-sm font-medium text-brand-700 hover:underline">
              See all
            </Link>
          </header>
          <DocumentList docs={attention.slice(0, 6)} empty="Nothing expires in the next 30 days." />
        </section>
        <section className="panel overflow-hidden">
          <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 sm:px-5">
            <h2 className="flex items-center gap-2 text-[15px] font-semibold text-slate-900">
              <Clock className="size-4 text-slate-400" /> Added lately
            </h2>
            <Link to="/documents" className="text-sm font-medium text-brand-700 hover:underline">
              All documents
            </Link>
          </header>
          <DocumentList docs={recent} empty="No documents yet." />
        </section>
      </div>
    </div>
  )
}
