import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { ChevronDown, Plus } from 'lucide-react'
import { Alert, Loading } from '@/components/ui/bits'
import { Crumbs, DocumentList } from '@/documents/parts'
import { fetchDocuments } from '@/data/api'
import { useReference } from '@/data/ReferenceProvider'
import { FAMILY } from '@/lib/docs'
import { categoryIcon, plural } from '@/lib/labels'
import { cn } from '@/lib/cn'
import { useLoad } from '@/lib/useLoad'
import NotFound from './NotFound'

/** Person › Category: the documents, soonest-expiring first; renewed old copies folded away. */
export default function CategoryPage() {
  const { memberId = '', categoryId = '' } = useParams()
  const { members, categories, can } = useReference()
  const docs = useLoad(fetchDocuments, [])
  const [showOld, setShowOld] = useState(false)
  const family = memberId === FAMILY
  const member = family ? null : members.find((m) => m.id === memberId)
  const category = categories.find((c) => c.id === categoryId)
  if ((!family && !member) || !category) return <NotFound />
  const name = family ? 'Family' : member!.name
  const Icon = categoryIcon(category.icon)

  if (docs.error) return <Alert>{docs.error}</Alert>
  if (!docs.data) return <Loading />
  const here = docs.data.filter((d) => d.member_id === (family ? null : member!.id) && d.category_id === category.id)
  const byExpiry = (a: (typeof here)[number], b: (typeof here)[number]) =>
    (a.days_left ?? Number.MAX_SAFE_INTEGER) - (b.days_left ?? Number.MAX_SAFE_INTEGER) || a.title.localeCompare(b.title)
  const current = here.filter((d) => d.status === 'current').sort(byExpiry)
  const old = here.filter((d) => d.status === 'old').sort((a, b) => (b.expiry_date ?? '').localeCompare(a.expiry_date ?? ''))

  return (
    <div>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: name, to: `/people/${memberId}` }, { label: category.name }]} />
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-2xl bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-100">
            <Icon className="size-5" />
          </span>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{category.name}</h1>
            <p className="text-sm text-slate-500">
              {name} · {plural(current.length, 'document')}
            </p>
          </div>
        </div>
        {can('edit') && (
          <Link to={`/documents/new?member=${memberId}&category=${category.id}`} className="btn-primary">
            <Plus className="size-4" /> Add document
          </Link>
        )}
      </div>

      <section className="panel overflow-hidden">
        <DocumentList docs={current} showPerson={false} empty={`No ${category.name.toLowerCase()} documents for ${name}.`} />
      </section>

      {old.length > 0 && (
        <div className="mt-4">
          <button type="button" className="flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900" onClick={() => setShowOld((v) => !v)} aria-expanded={showOld}>
            <ChevronDown className={cn('size-4 transition-transform', showOld && 'rotate-180')} /> Old copies ({old.length})
          </button>
          {showOld && (
            <section className="panel mt-2 overflow-hidden opacity-90">
              <DocumentList docs={old} showPerson={false} empty="" />
            </section>
          )}
        </div>
      )}
    </div>
  )
}
