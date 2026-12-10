import { useState } from 'react'
import PageHeader from '@/components/ui/PageHeader'
import { Alert, Loading } from '@/components/ui/bits'
import { DocumentList } from '@/documents/parts'
import { fetchExpiring } from '@/data/api'
import { cn } from '@/lib/cn'
import { useLoad } from '@/lib/useLoad'

const RANGES = [30, 90, 365]

/** Current documents that have expired or expire within the chosen time, soonest first. */
export default function ExpiringPage() {
  const [days, setDays] = useState(30)
  const list = useLoad(() => fetchExpiring(days), [days])
  const expired = (list.data ?? []).filter((d) => (d.days_left ?? 0) < 0)
  const coming = (list.data ?? []).filter((d) => (d.days_left ?? 0) >= 0)

  return (
    <div>
      <PageHeader title="Expiring soon" description="Renew these before they run out. Renewing keeps the old copy as history." />
      <div className="chip-row mb-4">
        {RANGES.map((r) => (
          <button key={r} type="button" className={cn(r === days ? 'chip-active' : 'chip')} onClick={() => setDays(r)}>
            Next {r === 365 ? '12 months' : `${r} days`}
          </button>
        ))}
      </div>
      {list.error ? (
        <Alert>{list.error}</Alert>
      ) : !list.data ? (
        <Loading />
      ) : (
        <div className="space-y-5">
          {expired.length > 0 && (
            <section className="panel overflow-hidden ring-1 ring-red-100">
              <h2 className="border-b border-red-100 bg-red-50/60 px-4 py-2.5 text-sm font-semibold text-red-800 sm:px-5">Already expired ({expired.length})</h2>
              <DocumentList docs={expired} empty="" />
            </section>
          )}
          <section className="panel overflow-hidden">
            <h2 className="border-b border-slate-100 px-4 py-2.5 text-sm font-semibold text-slate-800 sm:px-5">Coming up ({coming.length})</h2>
            <DocumentList docs={coming} empty={`Nothing expires in the next ${days === 365 ? '12 months' : `${days} days`}.`} />
          </section>
        </div>
      )}
    </div>
  )
}
