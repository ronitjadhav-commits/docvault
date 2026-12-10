import { Fragment, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ChevronRight, Paperclip, TriangleAlert, type LucideIcon } from 'lucide-react'
import { Pill } from '@/components/ui/bits'
import { cn } from '@/lib/cn'
import { expiryText, expiryTone, maskNumber, personKey } from '@/lib/docs'
import { formatDate } from '@/lib/format'
import { categoryIcon, initials, plural, tone } from '@/lib/labels'
import type { DocRow } from '@/types'

const EXPIRY_PILL = {
  expired: 'bg-red-50 text-red-700 ring-red-200',
  soon: 'bg-amber-50 text-amber-800 ring-amber-200',
  ok: 'bg-slate-50 text-slate-600 ring-slate-200',
  none: '',
}

/** "Expires in 20 days" etc., coloured by how close it is. Nothing for documents without an expiry date. */
export function ExpiryBadge({ doc }: { doc: Pick<DocRow, 'days_left' | 'expiry_date' | 'status'> }) {
  // an old copy only says until when it was valid
  const text = doc.status === 'old' ? (doc.expiry_date ? `Was valid till ${formatDate(doc.expiry_date)}` : null) : expiryText(doc)
  if (!text) return null
  const t = doc.status === 'old' ? 'ok' : expiryTone(doc.days_left)
  return <Pill className={EXPIRY_PILL[t]}>{text}</Pill>
}

/** Home › Mom › Insurance */
export function Crumbs({ items }: { items: { label: string; to?: string }[] }) {
  return (
    <nav aria-label="Path" className="mb-3 flex flex-wrap items-center gap-1 text-sm text-slate-500">
      {items.map((c, i) => (
        <Fragment key={i}>
          {i > 0 && <ChevronRight className="size-3.5 text-slate-300" />}
          {c.to ? (
            <Link to={c.to} className="rounded px-0.5 font-medium text-brand-700 hover:underline">
              {c.label}
            </Link>
          ) : (
            <span className="font-medium text-slate-700">{c.label}</span>
          )}
        </Fragment>
      ))}
    </nav>
  )
}

/** A person (or Family) tile on Home: documents and how many need attention. */
export function PersonTile({ to, name, sub, count, countText, attention, index, icon: Icon }: { to: string; name: string; sub: string; count: number; countText?: string; attention: number; index: number; icon?: LucideIcon }) {
  return (
    <Link to={to} className="panel group flex flex-col p-4 transition-all hover:-translate-y-0.5 hover:shadow-lift active:translate-y-0 sm:p-5" data-testid="person-tile">
      <div className="flex items-start justify-between gap-2">
        <span className={cn('flex size-11 items-center justify-center rounded-2xl text-sm font-bold ring-1 ring-inset', tone(index))}>{Icon ? <Icon className="size-5" /> : initials(name)}</span>
        {attention > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-200" title={`${plural(attention, 'document')} expired or expiring soon`}>
            <TriangleAlert className="size-3" /> {attention}
          </span>
        )}
      </div>
      <p className="mt-3 truncate font-display text-[17px] font-bold text-slate-900">{name}</p>
      <p className="text-xs text-slate-500">
        {sub && sub !== name ? `${sub} · ` : ''}
        {countText ?? plural(count, 'document')}
      </p>
    </Link>
  )
}

/** A category tile on a person's page. */
export function CategoryTile({ to, name, icon, count, attention, index }: { to: string; name: string; icon: string; count: number; attention: number; index: number }) {
  const Icon = categoryIcon(icon)
  return (
    <Link to={to} className="panel group flex items-center gap-3 p-4 transition-all hover:-translate-y-0.5 hover:shadow-lift" data-testid="category-tile">
      <span className={cn('flex size-11 shrink-0 items-center justify-center rounded-2xl ring-1 ring-inset', tone(index + 1))}>
        <Icon className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold text-slate-900">{name}</span>
        <span className="text-xs text-slate-500">{plural(count, 'document')}</span>
      </span>
      {attention > 0 && (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-200">
          <TriangleAlert className="size-3" /> {attention}
        </span>
      )}
      <ChevronRight className="size-4 shrink-0 text-slate-300 transition-transform group-hover:translate-x-0.5" />
    </Link>
  )
}

/** One document in a list: name, type, person, number (hidden), expiry and file count. */
export function DocumentRow({ doc, showPerson = true, showCategory = false }: { doc: DocRow; showPerson?: boolean; showCategory?: boolean }) {
  const Icon = categoryIcon(doc.category_icon)
  const bits: ReactNode[] = []
  if (doc.type_name && doc.type_name !== doc.title) bits.push(doc.type_name)
  if (showPerson) bits.push(doc.member_name ?? 'Family')
  if (showCategory) bits.push(doc.category_name)
  if (doc.doc_number) bits.push(<span className="font-mono">{maskNumber(doc.doc_number)}</span>)
  return (
    <li>
      <Link to={`/documents/${doc.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-slate-50 sm:px-5" data-testid="document-row">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
          <Icon className="size-[18px]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="truncate font-medium text-slate-900">{doc.title}</span>
            {doc.status === 'old' && <Pill className="bg-slate-100 text-slate-500 ring-slate-200">Old copy</Pill>}
            <ExpiryBadge doc={doc} />
          </span>
          {bits.length > 0 && (
            <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500">
              {bits.map((b, i) => (
                <Fragment key={i}>
                  {i > 0 && <span aria-hidden="true">·</span>}
                  <span>{b}</span>
                </Fragment>
              ))}
            </span>
          )}
        </span>
        {doc.file_count > 0 && (
          <span className="inline-flex shrink-0 items-center gap-1 text-xs text-slate-400" title={plural(doc.file_count, 'file')}>
            <Paperclip className="size-3.5" />
            {doc.file_count}
          </span>
        )}
        <ChevronRight className="size-4 shrink-0 text-slate-300" />
      </Link>
    </li>
  )
}

/** a panel holding DocumentRows */
export function DocumentList({ docs, empty, showPerson, showCategory }: { docs: DocRow[]; empty: ReactNode; showPerson?: boolean; showCategory?: boolean }) {
  if (!docs.length) return <div className="px-4 py-8 text-center text-sm text-slate-500 sm:px-5">{empty}</div>
  return (
    <ul className="divide-y divide-slate-100" data-testid="document-list">
      {docs.map((d) => (
        <DocumentRow key={d.id} doc={d} showPerson={showPerson} showCategory={showCategory} />
      ))}
    </ul>
  )
}

export const personHref = (memberId: string | null) => `/people/${personKey(memberId)}`
