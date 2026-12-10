import { Link, useParams } from 'react-router'
import { Plus } from 'lucide-react'
import { Alert, Loading } from '@/components/ui/bits'
import { CategoryTile, Crumbs } from '@/documents/parts'
import { fetchDocuments } from '@/data/api'
import { useReference } from '@/data/ReferenceProvider'
import { FAMILY, needsAttention } from '@/lib/docs'
import { relationLabel } from '@/lib/labels'
import { formatDate } from '@/lib/format'
import { useLoad } from '@/lib/useLoad'
import NotFound from './NotFound'

/** One person (or Family): a tile per category that holds their documents. */
export default function PersonPage() {
  const { memberId = '' } = useParams()
  const { members, categories, can } = useReference()
  const docs = useLoad(fetchDocuments, [])
  const family = memberId === FAMILY
  const member = family ? null : members.find((m) => m.id === memberId)
  if (!family && !member) return <NotFound />
  const name = family ? 'Family' : member!.name
  const owner = family ? null : member!.id

  if (docs.error) return <Alert>{docs.error}</Alert>
  if (!docs.data) return <Loading />
  const mine = docs.data.filter((d) => d.member_id === owner && d.status === 'current')
  const used = categories.filter((c) => mine.some((d) => d.category_id === c.id))
  const addTo = `/documents/new?member=${memberId}`

  return (
    <div>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: name }]} />
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 sm:text-[28px]">{name}</h1>
          <p className="mt-1 text-sm text-slate-500">
            {family
              ? 'Papers of the whole family: the house, society, joint accounts.'
              : [relationLabel[member!.relation], member!.date_of_birth && `born ${formatDate(member!.date_of_birth)}`, member!.is_active ? null : 'hidden'].filter(Boolean).join(' · ')}
          </p>
        </div>
        {can('edit') && (
          <Link to={addTo} className="btn-primary">
            <Plus className="size-4" /> Add document
          </Link>
        )}
      </div>

      {used.length ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {used.map((c, i) => {
            const inCat = mine.filter((d) => d.category_id === c.id)
            return <CategoryTile key={c.id} to={`/people/${memberId}/${c.id}`} name={c.name} icon={c.icon} count={inCat.length} attention={inCat.filter(needsAttention).length} index={i} />
          })}
          {can('edit') && (
            <Link to={addTo} className="flex items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-200 p-4 text-sm font-semibold text-slate-500 transition-colors hover:border-brand-300 hover:text-brand-700">
              <Plus className="size-4" /> Add
            </Link>
          )}
        </div>
      ) : (
        <div className="panel p-8 text-center">
          <p className="font-medium text-slate-700">No documents for {name} yet.</p>
          <p className="mt-1 text-sm text-slate-500">{can('edit') ? 'Add the first one: Aadhaar, PAN, passport, marksheets…' : 'Documents added for them will show here.'}</p>
        </div>
      )}
    </div>
  )
}
