import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { BarChart3, CalendarClock, Files, House, Lock, LogOut, Menu, Plus, Search, Settings, Users, X, type LucideIcon } from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import { BrandMark } from '@/components/ui/Brand'
import { Alert } from '@/components/ui/bits'
import { useVault } from '@/store/VaultProvider'
import { useReference } from '@/data/ReferenceProvider'
import { cn } from '@/lib/cn'
import { FAMILY } from '@/lib/docs'
import { initials, tone } from '@/lib/labels'

interface NavItem {
  label: string
  path: string
  icon: LucideIcon
  /** highlight only on this exact address */
  exact?: boolean
}
const NAV: NavItem[] = [
  { label: 'Home', path: '/', icon: House, exact: true },
  { label: 'All documents', path: '/documents', icon: Files, exact: true },
  { label: 'Expiring soon', path: '/expiring', icon: CalendarClock },
]

function isOn(pathname: string, item: { path: string; exact?: boolean }) {
  if (item.exact) return pathname === item.path
  return pathname === item.path || pathname.startsWith(item.path + '/')
}

/** Side menu on laptops (drawer on phones), bottom bar on phones, top bar with search and account menu, and the page. */
export default function AppLayout() {
  const [navOpen, setNavOpen] = useState(false)
  const location = useLocation()
  const { members, can } = useReference()
  const { profile } = useAuth()

  useEffect(() => setNavOpen(false), [location.pathname, location.search])
  // braces matter: newer browsers return a Promise from scrollTo, and an effect may only return a clean-up function
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [location.pathname])
  useEffect(() => {
    if (!navOpen) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setNavOpen(false)
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [navOpen])

  const people = members.filter((m) => m.is_active)

  return (
    <div className="min-h-full">
      <div
        className={cn('fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-sm transition-opacity lg:hidden', navOpen ? 'opacity-100' : 'pointer-events-none opacity-0')}
        onClick={() => setNavOpen(false)}
        aria-hidden="true"
      />
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-72 flex-col border-r border-slate-200/80 bg-white transition-transform duration-200 lg:w-64 lg:translate-x-0',
          navOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full',
        )}
        aria-label="Main navigation"
      >
        <div className="flex h-16 shrink-0 items-center justify-between gap-3 px-5">
          <NavLink to="/" className="flex items-center gap-3">
            <BrandMark className="size-9" />
            <span className="leading-tight">
              <span className="block font-display text-[15px] font-bold text-slate-900">DocVault</span>
              <span className="block text-xs font-medium text-slate-500">Family documents</span>
            </span>
          </NavLink>
          <button type="button" onClick={() => setNavOpen(false)} className="icon-btn lg:hidden" aria-label="Close navigation">
            <X className="size-5" />
          </button>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {NAV.map((item) => (
            <SideLink key={item.path} item={{ ...item, label: item.label }} />
          ))}
          <p className="px-3 pb-1 pt-5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Family</p>
          {people.map((m, i) => (
            <PersonLink key={m.id} to={`/people/${m.id}`} name={m.name} index={i} />
          ))}
          <PersonLink to={`/people/${FAMILY}`} name="Family (shared)" index={people.length} icon={Users} />
          {can('edit') && (
            <Link to="/documents/new" className="mt-4 flex items-center justify-center gap-2 rounded-xl border border-dashed border-brand-300 px-3 py-2.5 text-sm font-semibold text-brand-700 hover:bg-brand-50">
              <Plus className="size-4" /> Add document
            </Link>
          )}
        </nav>
        <div className="shrink-0 border-t border-slate-100 p-3">
          {profile?.is_admin && <SideLink item={{ label: 'Admin', path: '/admin', icon: BarChart3 }} />}
          <SideLink item={{ label: 'Settings', path: '/settings', icon: Settings }} />
        </div>
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-slate-200/70 bg-white/80 px-4 backdrop-blur-xl sm:gap-3 sm:px-6 lg:px-8">
          <Link to="/" className="shrink-0 lg:hidden" aria-label="Home">
            <BrandMark className="size-9" />
          </Link>
          <TopSearch />
          <div className="ml-auto flex items-center gap-2">
            <UserMenu />
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 pb-28 pt-5 sm:px-6 lg:px-8 lg:pb-10 lg:pt-8">
          {/* a message handed over by the page before (e.g. "deleted", or files that did not upload) */}
          {(location.state as { notice?: string } | null)?.notice && (
            <div className="mb-4">
              <Alert tone="info">{(location.state as { notice: string }).notice}</Alert>
            </div>
          )}
          <Outlet />
        </main>
      </div>

      <BottomBar onMore={() => setNavOpen(true)} canAdd={can('edit')} />
    </div>
  )
}

function SideLink({ item }: { item: NavItem }) {
  const { pathname } = useLocation()
  const Icon = item.icon
  const on = isOn(pathname, item)
  return (
    <Link
      to={item.path}
      aria-current={on ? 'page' : undefined}
      className={cn('flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors', on ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900')}
    >
      <Icon className={cn('size-[18px] shrink-0', on ? 'text-brand-600' : 'text-slate-400')} />
      <span className="truncate">{item.label}</span>
    </Link>
  )
}

function PersonLink({ to, name, index, icon: Icon }: { to: string; name: string; index: number; icon?: LucideIcon }) {
  const { pathname } = useLocation()
  const on = pathname === to || pathname.startsWith(to + '/')
  return (
    <Link
      to={to}
      aria-current={on ? 'page' : undefined}
      className={cn('flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors', on ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900')}
    >
      <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ring-1 ring-inset', tone(index))}>{Icon ? <Icon className="size-3.5" /> : initials(name)}</span>
      <span className="truncate">{name}</span>
    </Link>
  )
}

/** Phones only: the main pages one tap away, "+" to add a document, "More" for the full menu. */
function BottomBar({ onMore, canAdd }: { onMore: () => void; canAdd: boolean }) {
  const { pathname } = useLocation()
  const items: NavItem[] = [
    { label: 'Home', path: '/', icon: House, exact: true },
    { label: 'Documents', path: '/documents', icon: Files, exact: true },
  ]
  const after: NavItem[] = [{ label: 'Expiring', path: '/expiring', icon: CalendarClock }]
  const tab = (item: NavItem) => {
    const Icon = item.icon
    const active = isOn(pathname, item)
    return (
      <Link key={item.path} to={item.path} className="flex flex-col items-center gap-1 pb-2 pt-2.5 text-[11px] font-medium" aria-current={active ? 'page' : undefined}>
        <span className={cn('flex h-7 w-12 items-center justify-center rounded-full transition-colors', active ? 'bg-brand-100 text-brand-700' : 'text-slate-500')}>
          <Icon className="size-5" />
        </span>
        <span className={active ? 'text-brand-700' : 'text-slate-500'}>{item.label}</span>
      </Link>
    )
  }
  return (
    <nav className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/80 bg-white/90 backdrop-blur-xl lg:hidden" aria-label="Quick navigation">
      <div className="mx-auto grid max-w-lg grid-cols-5">
        {items.map(tab)}
        {canAdd ? (
          <Link to="/documents/new" className="flex flex-col items-center justify-center" aria-label="Add document">
            <span className="flex size-12 -translate-y-2 items-center justify-center rounded-2xl bg-brand-600 text-white shadow-[0_6px_16px_-4px_rgb(var(--brand-rgb)/0.6)]">
              <Plus className="size-6" />
            </span>
          </Link>
        ) : (
          <span />
        )}
        {after.map(tab)}
        <button type="button" onClick={onMore} className="flex flex-col items-center gap-1 pb-2 pt-2.5 text-[11px] font-medium text-slate-500" aria-label="Open the full menu">
          <span className="flex h-7 w-12 items-center justify-center rounded-full">
            <Menu className="size-5" />
          </span>
          More
        </button>
      </div>
    </nav>
  )
}

/** Search by name, type, number, issuer or notes: opens All documents filtered. */
function TopSearch() {
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const text = q.trim()
    navigate(text ? `/documents?q=${encodeURIComponent(text)}` : '/documents')
    setQ('')
  }
  return (
    <form onSubmit={submit} className="relative min-w-0 max-w-md flex-1" role="search">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search passport, LIC, MH20…"
        aria-label="Search documents"
        className="h-10 w-full rounded-xl border border-transparent bg-slate-100/80 pl-10 pr-3 text-base placeholder:text-slate-400 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-brand-500/15 sm:text-sm"
      />
    </form>
  )
}

function UserMenu() {
  const { profile, session, signOut } = useAuth()
  const { lock } = useVault()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex size-10 items-center justify-center rounded-full bg-linear-to-br from-brand-100 to-brand-50 text-sm font-bold text-brand-800 ring-2 ring-white transition hover:ring-brand-200"
        aria-label="Account menu"
        aria-expanded={open}
      >
        {initials(profile?.display_name ?? session?.user.email)}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-64 rounded-2xl border border-slate-200/80 bg-white p-2 shadow-lift">
          <div className="px-3 py-2">
            <p className="truncate text-sm font-semibold text-slate-900">{profile?.display_name}</p>
            <p className="truncate text-xs text-slate-500">
              {session?.user.email}
            </p>
          </div>
          <div className="border-t border-slate-100 pt-1">
            <Link to="/settings#account" onClick={() => setOpen(false)} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm text-slate-700 hover:bg-slate-50">
              <Settings className="size-4" /> My account
            </Link>
            <button type="button" onClick={() => lock('manual')} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm text-slate-700 hover:bg-slate-50" data-testid="lock-now">
              <Lock className="size-4" /> Lock now
            </button>
            <button type="button" onClick={() => void signOut()} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm text-slate-700 hover:bg-slate-50">
              <LogOut className="size-4" /> Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
