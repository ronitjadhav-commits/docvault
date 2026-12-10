import type { ReactNode } from 'react'
import { LoaderCircle } from 'lucide-react'
import { cn } from '@/lib/cn'
import { formatDateTime } from '@/lib/format'
import type { HistoryRow } from '@/types'

export function Pill({ className, children }: { className: string; children: ReactNode }) {
  return <span className={cn('inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset', className)}>{children}</span>
}

export function Alert({ tone = 'error', children }: { tone?: 'error' | 'success' | 'info' | 'warning'; children: ReactNode }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'rounded-lg px-3 py-2 text-sm',
        tone === 'error' && 'bg-red-50 text-red-700',
        tone === 'success' && 'bg-emerald-50 text-emerald-800',
        tone === 'info' && 'bg-sky-50 text-sky-800',
        tone === 'warning' && 'bg-amber-50 text-amber-900',
      )}
    >
      {children}
    </div>
  )
}

export function Loading({ text = 'Loading…' }: { text?: string }) {
  return (
    <p className="flex items-center gap-2 py-6 text-sm text-slate-500">
      <LoaderCircle className="size-4 animate-spin" /> {text}
    </p>
  )
}

/** Label + control + optional hint, for forms. */
export function Field({ label, htmlFor, hint, className, children }: { label: string; htmlFor?: string; hint?: string; className?: string; children: ReactNode }) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="field-label">
        {label}
      </label>
      {children}
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  )
}

/** "Label: value" pair for detail pages; empty values show as a dash. */
export function Detail({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  const empty = children === null || children === undefined || children === ''
  return (
    <div className={cn('min-w-0', className)}>
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-slate-900">{empty ? '—' : children}</dd>
    </div>
  )
}

export function HistoryList({ items, empty = 'No changes recorded yet.' }: { items: HistoryRow[]; empty?: string }) {
  if (!items.length) return <p className="text-sm text-slate-500">{empty}</p>
  return (
    <ol className="space-y-3">
      {items.map((a) => (
        <li key={a.id} className="border-l-2 border-slate-200 pl-3">
          <p className="text-sm text-slate-800">{a.summary}</p>
          <p className="mt-0.5 text-xs text-slate-500">{formatDateTime(a.occurred_at)}</p>
        </li>
      ))}
    </ol>
  )
}

/** Dialog footer: Cancel + primary button wired to a form by id. */
export function DialogButtons({ form, label, busy, onCancel, danger }: { form: string; label: string; busy: boolean; onCancel: () => void; danger?: boolean }) {
  return (
    <>
      <button type="button" className="btn-secondary" onClick={onCancel} disabled={busy}>
        Cancel
      </button>
      <button type="submit" form={form} className={danger ? 'btn-danger' : 'btn-primary'} disabled={busy}>
        {busy && <LoaderCircle className="size-4 animate-spin" />} {label}
      </button>
    </>
  )
}

/** White panel with an optional title row. */
export function Panel({ title, action, children, className, id }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={cn('panel', className)}>
      {title && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 sm:px-5">
          <h2 className="text-[15px] font-semibold text-slate-900">{title}</h2>
          {action}
        </header>
      )}
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  )
}
