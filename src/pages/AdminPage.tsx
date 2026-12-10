import { ShieldCheck } from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import PageHeader from '@/components/ui/PageHeader'
import { Alert, Loading, Panel } from '@/components/ui/bits'
import { formatDateTime } from '@/lib/format'
import { raise } from '@/lib/errors'
import { supabase } from '@/lib/supabase'
import { useLoad } from '@/lib/useLoad'
import NotFound from './NotFound'

interface Stats {
  accounts: number
  drive_connected: number
  new_last_7_days: number
  errors_last_7_days: number
  weeks: { week: string; sign_ups: number }[]
}
interface ErrorRow {
  id: number
  occurred_at: string
  page: string
  message: string
  app_version: string | null
  browser: string | null
}

/** Admin: how many accounts, and what is breaking. No documents: DocVault's server has none. */
export default function AdminPage() {
  const { profile } = useAuth()
  const stats = useLoad(async () => {
    const { data, error } = await supabase.rpc('admin_stats')
    raise(error)
    return data as Stats
  }, [])
  const errors = useLoad(async () => {
    const { data, error } = await supabase.from('error_reports').select('id, occurred_at, page, message, app_version, browser').order('occurred_at', { ascending: false }).limit(100)
    raise(error)
    return (data ?? []) as ErrorRow[]
  }, [])
  if (!profile?.is_admin) return <NotFound />

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader title="Admin" description="Counts and errors only. Users’ documents are in their own Google Drives; this server has none of them." />
      {stats.error && <Alert>{stats.error}</Alert>}
      {!stats.data ? (
        <Loading />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ['Accounts', stats.data.accounts],
            ['Drive connected', stats.data.drive_connected],
            ['New this week', stats.data.new_last_7_days],
            ['Errors this week', stats.data.errors_last_7_days],
          ].map(([label, n]) => (
            <div key={label} className="panel p-4">
              <p className="font-display text-2xl font-bold text-slate-900">{n}</p>
              <p className="text-sm text-slate-500">{label}</p>
            </div>
          ))}
        </div>
      )}
      {stats.data && stats.data.weeks.length > 0 && (
        <Panel title="Sign-ups per week">
          <ul className="space-y-1.5 text-sm">
            {stats.data.weeks.map((w) => (
              <li key={w.week} className="flex items-center gap-3">
                <span className="w-24 shrink-0 text-slate-500">{w.week}</span>
                <span className="h-2.5 rounded-full bg-brand-500" style={{ width: `${Math.max(4, (w.sign_ups / Math.max(...stats.data!.weeks.map((x) => x.sign_ups))) * 100)}%` }} />
                <span className="font-medium text-slate-800">{w.sign_ups}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <Panel title="Error reports">
        {errors.error ? (
          <Alert>{errors.error}</Alert>
        ) : !errors.data ? (
          <Loading />
        ) : errors.data.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-slate-500">
            <ShieldCheck className="size-4 text-emerald-600" /> No errors reported.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 text-sm">
            {errors.data.map((e) => (
              <li key={e.id} className="py-2.5">
                <p className="font-medium text-slate-900">{e.message}</p>
                <p className="text-xs text-slate-500">
                  {formatDateTime(e.occurred_at)} · {e.page} · {e.app_version ?? '?'} · {e.browser ?? '?'}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  )
}
