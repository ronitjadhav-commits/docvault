import { useState, type FormEvent } from 'react'
import { ChevronDown, ChevronUp, Eye, EyeOff, Pencil, Plus, Trash2 } from 'lucide-react'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import DateInput from '@/components/ui/DateInput'
import Modal from '@/components/ui/Modal'
import { Alert, DialogButtons, Field, Panel, Pill } from '@/components/ui/bits'
import { deleteCategory, deleteMember, deleteType, saveCategory, saveMember, saveOrder, saveType } from '@/data/api'
import { useReference } from '@/data/ReferenceProvider'
import { cn } from '@/lib/cn'
import { isIsoDate } from '@/lib/format'
import { CATEGORY_ICONS, RELATIONS, categoryIcon, initials, plural, relationLabel, tone } from '@/lib/labels'
import type { Category, DocType, Member, Relation } from '@/types'

/** move an item one place up or down in a list of ids */
const moved = (ids: string[], id: string, by: -1 | 1) => {
  const i = ids.indexOf(id)
  const j = i + by
  if (i < 0 || j < 0 || j >= ids.length) return ids
  const next = [...ids]
  ;[next[i], next[j]] = [next[j], next[i]]
  return next
}

function OrderButtons({ onUp, onDown, first, last, disabled }: { onUp: () => void; onDown: () => void; first: boolean; last: boolean; disabled: boolean }) {
  return (
    <span className="flex">
      <button type="button" className="icon-btn size-8" onClick={onUp} disabled={first || disabled} aria-label="Move up">
        <ChevronUp className="size-4" />
      </button>
      <button type="button" className="icon-btn size-8" onClick={onDown} disabled={last || disabled} aria-label="Move down">
        <ChevronDown className="size-4" />
      </button>
    </span>
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// family members
// ---------------------------------------------------------------------------------------------------------------------
export function MembersSection() {
  const { members, reload } = useReference()
  const [editing, setEditing] = useState<Member | 'new' | null>(null)
  const [removing, setRemoving] = useState<Member | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
      await reload()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const ids = members.map((m) => m.id)

  return (
    <Panel
      title="Family members"
      id="members"
      action={
        <button type="button" className="btn-primary h-9 px-3" onClick={() => setEditing('new')} data-testid="add-member">
          <Plus className="size-4" /> Add person
        </button>
      }
    >
      {error && (
        <div className="mb-3">
          <Alert>{error}</Alert>
        </div>
      )}
      {!members.length ? (
        <p className="text-sm text-slate-500">No one yet. Add yourself first, then the rest of the family. Shared papers (house, society) go under “Family”, which is always there.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {members.map((m, i) => (
            <li key={m.id} className={cn('flex items-center gap-3 py-2.5', !m.is_active && 'opacity-60')}>
              <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold ring-1 ring-inset', tone(i))}>{initials(m.name)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-slate-900">{m.name}</span>
                <span className="text-xs text-slate-500">
                  {relationLabel[m.relation]}
                  {!m.is_active && ' · hidden'}
                </span>
              </span>
              <OrderButtons
                first={i === 0}
                last={i === members.length - 1}
                disabled={busy}
                onUp={() => void run(() => saveOrder('members', moved(ids, m.id, -1)))}
                onDown={() => void run(() => saveOrder('members', moved(ids, m.id, 1)))}
              />
              <button type="button" className="icon-btn size-8" aria-label={`Edit ${m.name}`} onClick={() => setEditing(m)}>
                <Pencil className="size-4" />
              </button>
              <button
                type="button"
                className="icon-btn size-8"
                aria-label={m.is_active ? `Hide ${m.name}` : `Show ${m.name}`}
                title={m.is_active ? 'Hide (keeps their documents)' : 'Show again'}
                disabled={busy}
                onClick={() => void run(() => saveMember(m.id, { is_active: !m.is_active }))}
              >
                {m.is_active ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
              <button type="button" className="icon-btn size-8" aria-label={`Delete ${m.name}`} onClick={() => setRemoving(m)}>
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <MemberDialog
          member={editing === 'new' ? null : editing}
          nextOrder={(members.length + 1) * 10}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null)
            await reload()
          }}
        />
      )}
      <ConfirmDialog
        open={!!removing}
        title={`Delete ${removing?.name}?`}
        message={<p>Only possible when they have no documents. To keep their documents but take them off the Home page, hide them instead.</p>}
        confirmLabel="Delete"
        tone="danger"
        busy={busy}
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          const m = removing!
          setRemoving(null)
          void run(() => deleteMember(m.id))
        }}
      />
    </Panel>
  )
}

function MemberDialog({ member, nextOrder, onClose, onSaved }: { member: Member | null; nextOrder: number; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(member?.name ?? '')
  const [relation, setRelation] = useState<Relation>(member?.relation ?? 'self')
  const [dob, setDob] = useState(member?.date_of_birth ?? '')
  const [phone, setPhone] = useState(member?.phone ?? '')
  const [notes, setNotes] = useState(member?.notes ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!name.trim()) return setError('Enter the name.')
    if (dob && !isIsoDate(dob)) return setError('Type the date of birth as DD-MM-YYYY.')
    setBusy(true)
    try {
      await saveMember(member?.id ?? null, {
        name: name.trim(),
        relation,
        date_of_birth: dob || null,
        phone: phone.trim() || null,
        notes: notes.trim() || null,
        ...(member ? {} : { sort_order: nextOrder }),
      })
      onSaved()
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }
  return (
    <Modal open size="sm" title={member ? `Edit ${member.name}` : 'Add a family member'} onClose={busy ? () => {} : onClose} footer={<DialogButtons form="member-form" label="Save" busy={busy} onCancel={onClose} />}>
      <form id="member-form" onSubmit={submit} className="space-y-4">
        <Field label="Name" htmlFor="m-name" hint="Their own name or what you call them, e.g. your name, “Mom”, “Dad”.">
          <input id="m-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className="field-input" autoFocus />
        </Field>
        <Field label="Relation" htmlFor="m-rel">
          <select id="m-rel" value={relation} onChange={(e) => setRelation(e.target.value as Relation)} className="field-input">
            {RELATIONS.map((r) => (
              <option key={r} value={r}>
                {relationLabel[r]}
              </option>
            ))}
          </select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date of birth (optional)" htmlFor="m-dob">
            <DateInput id="m-dob" value={dob} onChange={setDob} className="field-input" />
          </Field>
          <Field label="Phone (optional)" htmlFor="m-phone">
            <input id="m-phone" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} inputMode="tel" className="field-input" />
          </Field>
        </div>
        <Field label="Notes (optional)" htmlFor="m-notes">
          <textarea id="m-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} rows={2} className="field-textarea" />
        </Field>
        {error && <Alert>{error}</Alert>}
      </form>
    </Modal>
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// categories and document types
// ---------------------------------------------------------------------------------------------------------------------
export function CategoriesSection() {
  const { categories, types, reload } = useReference()
  const [open, setOpen] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ kind: 'category'; row: Category | null } | { kind: 'type'; row: DocType | null; categoryId: string } | null>(null)
  const [removing, setRemoving] = useState<{ kind: 'category' | 'type'; id: string; name: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
      await reload()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const catIds = categories.map((c) => c.id)

  return (
    <Panel
      title="Categories and document types"
      id="categories"
      action={
        <button type="button" className="btn-secondary h-9 px-3" onClick={() => setEditing({ kind: 'category', row: null })}>
          <Plus className="size-4" /> Add category
        </button>
      }
    >
      {error && (
        <div className="mb-3">
          <Alert>{error}</Alert>
        </div>
      )}
      <ul className="divide-y divide-slate-100">
        {categories.map((c, i) => {
          const Icon = categoryIcon(c.icon)
          const mine = types.filter((t) => t.category_id === c.id)
          const isOpen = open === c.id
          const typeIds = mine.map((t) => t.id)
          return (
            <li key={c.id} className="py-1">
              <div className={cn('flex items-center gap-2 py-1.5', !c.is_active && 'opacity-60')}>
                <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setOpen(isOpen ? null : c.id)} aria-expanded={isOpen}>
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                    <Icon className="size-[18px]" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-slate-900">{c.name}</span>
                    <span className="text-xs text-slate-500">
                      {plural(mine.length, 'type')}
                      {!c.is_active && ' · hidden'}
                    </span>
                  </span>
                  <ChevronDown className={cn('ml-auto size-4 shrink-0 text-slate-400 transition-transform', isOpen && 'rotate-180')} />
                </button>
                <OrderButtons
                  first={i === 0}
                  last={i === categories.length - 1}
                  disabled={busy}
                  onUp={() => void run(() => saveOrder('categories', moved(catIds, c.id, -1)))}
                  onDown={() => void run(() => saveOrder('categories', moved(catIds, c.id, 1)))}
                />
                <button type="button" className="icon-btn size-8" aria-label={`Edit ${c.name}`} onClick={() => setEditing({ kind: 'category', row: c })}>
                  <Pencil className="size-4" />
                </button>
                <button type="button" className="icon-btn size-8" aria-label={c.is_active ? `Hide ${c.name}` : `Show ${c.name}`} disabled={busy} onClick={() => void run(() => saveCategory(c.id, { is_active: !c.is_active }))}>
                  {c.is_active ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
                <button type="button" className="icon-btn size-8" aria-label={`Delete ${c.name}`} onClick={() => setRemoving({ kind: 'category', id: c.id, name: c.name })}>
                  <Trash2 className="size-4" />
                </button>
              </div>
              {isOpen && (
                <div className="mb-2 ml-12 rounded-xl bg-slate-50 p-2">
                  <ul>
                    {mine.map((t, j) => (
                      <li key={t.id} className={cn('flex items-center gap-2 rounded-lg px-2 py-1.5', !t.is_active && 'opacity-60')}>
                        <span className="min-w-0 flex-1 truncate text-sm text-slate-800">
                          {t.name} {t.has_expiry && <Pill className="ml-1 bg-amber-50 text-amber-800 ring-amber-200">expires</Pill>}
                          {!t.is_active && <span className="text-xs text-slate-500"> · hidden</span>}
                        </span>
                        <OrderButtons
                          first={j === 0}
                          last={j === mine.length - 1}
                          disabled={busy}
                          onUp={() => void run(() => saveOrder('document_types', moved(typeIds, t.id, -1)))}
                          onDown={() => void run(() => saveOrder('document_types', moved(typeIds, t.id, 1)))}
                        />
                        <button type="button" className="icon-btn size-8" aria-label={`Edit ${t.name}`} onClick={() => setEditing({ kind: 'type', row: t, categoryId: c.id })}>
                          <Pencil className="size-4" />
                        </button>
                        <button type="button" className="icon-btn size-8" aria-label={t.is_active ? `Hide ${t.name}` : `Show ${t.name}`} disabled={busy} onClick={() => void run(() => saveType(t.id, { is_active: !t.is_active }))}>
                          {t.is_active ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                        </button>
                        <button type="button" className="icon-btn size-8" aria-label={`Delete ${t.name}`} onClick={() => setRemoving({ kind: 'type', id: t.id, name: t.name })}>
                          <Trash2 className="size-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                  <button type="button" className="btn-secondary mt-1 h-8 px-2.5 text-xs" onClick={() => setEditing({ kind: 'type', row: null, categoryId: c.id })}>
                    <Plus className="size-3.5" /> Add type to {c.name}
                  </button>
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {editing?.kind === 'category' && (
        <CategoryDialog
          row={editing.row}
          nextOrder={(categories.length + 1) * 10}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null)
            await reload()
          }}
        />
      )}
      {editing?.kind === 'type' && (
        <TypeDialog
          row={editing.row}
          categoryId={editing.categoryId}
          nextOrder={(types.filter((t) => t.category_id === editing.categoryId).length + 1) * 10}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null)
            await reload()
          }}
        />
      )}
      <ConfirmDialog
        open={!!removing}
        title={`Delete “${removing?.name}”?`}
        message={<p>Only possible when no document uses it{removing?.kind === 'category' ? ' (its types are deleted with it)' : ''}. Otherwise hide it: it stays on old documents but is no longer offered.</p>}
        confirmLabel="Delete"
        tone="danger"
        busy={busy}
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          const r = removing!
          setRemoving(null)
          void run(() => (r.kind === 'category' ? deleteCategory(r.id) : deleteType(r.id)))
        }}
      />
    </Panel>
  )
}

function CategoryDialog({ row, nextOrder, onClose, onSaved }: { row: Category | null; nextOrder: number; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(row?.name ?? '')
  const [icon, setIcon] = useState(row?.icon ?? 'folder')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setError('Enter a name.')
    setBusy(true)
    try {
      await saveCategory(row?.id ?? null, { name: name.trim(), icon, ...(row ? {} : { sort_order: nextOrder }) })
      onSaved()
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }
  return (
    <Modal open size="sm" title={row ? `Edit ${row.name}` : 'Add a category'} onClose={busy ? () => {} : onClose} footer={<DialogButtons form="cat-form" label="Save" busy={busy} onCancel={onClose} />}>
      <form id="cat-form" onSubmit={submit} className="space-y-4">
        <Field label="Name" htmlFor="c-name">
          <input id="c-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className="field-input" autoFocus />
        </Field>
        <fieldset>
          <legend className="field-label">Icon</legend>
          <div className="mt-1.5 grid grid-cols-6 gap-2">
            {Object.entries(CATEGORY_ICONS).map(([key, Icon]) => (
              <button
                key={key}
                type="button"
                onClick={() => setIcon(key)}
                aria-label={key}
                aria-pressed={icon === key}
                className={cn('flex h-10 items-center justify-center rounded-xl border', icon === key ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 text-slate-500 hover:bg-slate-50')}
              >
                <Icon className="size-[18px]" />
              </button>
            ))}
          </div>
        </fieldset>
        {error && <Alert>{error}</Alert>}
      </form>
    </Modal>
  )
}

function TypeDialog({ row, categoryId, nextOrder, onClose, onSaved }: { row: DocType | null; categoryId: string; nextOrder: number; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(row?.name ?? '')
  const [expiry, setExpiry] = useState(row?.has_expiry ?? false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setError('Enter a name.')
    setBusy(true)
    try {
      await saveType(row?.id ?? null, { name: name.trim(), has_expiry: expiry, ...(row ? {} : { category_id: categoryId, sort_order: nextOrder }) })
      onSaved()
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }
  return (
    <Modal open size="sm" title={row ? `Edit ${row.name}` : 'Add a document type'} onClose={busy ? () => {} : onClose} footer={<DialogButtons form="type-form" label="Save" busy={busy} onCancel={onClose} />}>
      <form id="type-form" onSubmit={submit} className="space-y-4">
        <Field label="Name" htmlFor="t-name">
          <input id="t-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className="field-input" autoFocus />
        </Field>
        <label className="flex items-start gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={expiry} onChange={(e) => setExpiry(e.target.checked)} className="mt-0.5 size-4 rounded border-slate-300 text-brand-600" />
          <span>
            Has an expiry date <span className="text-slate-500">(passport, insurance, PUC…): the form reminds you to fill it in.</span>
          </span>
        </label>
        {error && <Alert>{error}</Alert>}
      </form>
    </Modal>
  )
}
