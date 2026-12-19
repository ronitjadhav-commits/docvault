import { useEffect, useState } from 'react'
import { BellRing, LoaderCircle, Send, ShieldCheck } from 'lucide-react'
import { Alert, Loading, Panel } from '@/components/ui/bits'
import { useAuth } from '@/auth/AuthProvider'
import { DAY_CHOICES, loadReminderSettings, pushState, saveReminderSettings, sendTestReminder, syncReminderDates, turnOffPush, turnOnPush, type PushState, type ReminderSettings } from '@/lib/reminders'
import { useVault } from '@/store/VaultProvider'

const box = 'mt-0.5 size-4 shrink-0 rounded border-slate-300 text-brand-600'

/** Settings → Reminders: opt-in reminders before documents expire. Only the dates go to the server. */
export function RemindersSection() {
  const { session } = useAuth()
  const { data } = useVault()
  const [saved, setSaved] = useState<ReminderSettings | null>(null)
  const [form, setForm] = useState<Pick<ReminderSettings, 'enabled' | 'days_before' | 'by_push' | 'by_email'> | null>(null)
  const [device, setDevice] = useState<PushState | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const reload = async () => {
    const s = await loadReminderSettings(true)
    setSaved(s)
    if (s) setForm({ enabled: s.enabled, days_before: s.days_before, by_push: s.by_push, by_email: s.by_email })
    setDevice(await pushState().catch(() => 'unsupported' as const))
  }
  useEffect(() => {
    void reload().catch((e) => setError((e as Error).message))
  }, [])

  const run = async (what: string, fn: () => Promise<string | null>) => {
    setBusy(what)
    setError(null)
    setNotice(null)
    try {
      setNotice(await fn())
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
      await reload().catch(() => null)
    }
  }

  const save = () =>
    run('save', async () => {
      if (!form) return null
      // ask for notifications first, while this still counts as the button press
      let pushNote = ''
      if (form.enabled && form.by_push && device === 'off') {
        await turnOnPush().catch((e: Error) => {
          pushNote = ` Phone notifications are not on for this device: ${e.message}`
        })
      }
      await saveReminderSettings(form)
      if (!form.enabled) {
        await turnOffPush().catch(() => null)
        return 'Reminders are off. Nothing about your dates is kept on the server.'
      }
      if (data) await syncReminderDates(data)
      return `Reminders saved.${pushNote}`
    })

  if (!form || !saved) {
    return (
      <Panel title="Reminders" id="reminders">
        {error ? <Alert>{error}</Alert> : <Loading />}
      </Panel>
    )
  }
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch })
  const toggleDay = (d: number) => set({ days_before: form.days_before.includes(d) ? form.days_before.filter((x) => x !== d) : [...form.days_before, d].sort((a, b) => b - a) })
  const changed = JSON.stringify(form) !== JSON.stringify({ enabled: saved.enabled, days_before: saved.days_before, by_push: saved.by_push, by_email: saved.by_email })

  return (
    <Panel title="Reminders" id="reminders">
      <div className="space-y-4 text-sm">
        <p className="flex items-start gap-2 text-slate-700">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" />
          <span>
            Get a reminder before a document expires. Only the <span className="font-medium">expiry dates</span> go to the DocVault server, never a document’s name, number, person or file. So a reminder
            says only, for example, “1 document expires on 05-01-2027”. Open DocVault to see which.
          </span>
        </p>

        <label className="flex items-start gap-2 font-medium text-slate-800">
          <input type="checkbox" className={box} checked={form.enabled} onChange={(e) => set({ enabled: e.target.checked })} data-testid="reminders-on" />
          Remind me before documents expire
        </label>

        {form.enabled && (
          <div className="space-y-4 border-l-2 border-brand-100 pl-4">
            <fieldset>
              <legend className="mb-1.5 font-medium text-slate-700">When</legend>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
                {DAY_CHOICES.map((c) => (
                  <label key={c.days} className="flex items-start gap-2 text-slate-700">
                    <input type="checkbox" className={box} checked={form.days_before.includes(c.days)} onChange={() => toggleDay(c.days)} data-testid={`reminder-day-${c.days}`} />
                    {c.label}
                  </label>
                ))}
              </div>
              <p className="mt-1 text-xs text-slate-500">In the morning (after 9:00 your time).</p>
            </fieldset>

            <fieldset className="space-y-2">
              <legend className="mb-1.5 font-medium text-slate-700">How</legend>
              <label className="flex items-start gap-2 text-slate-700">
                <input type="checkbox" className={box} checked={form.by_push} onChange={(e) => set({ by_push: e.target.checked })} data-testid="reminder-push" />
                <span>
                  Phone notification
                  <DeviceLine state={device} devices={saved.devices} />
                </span>
              </label>
              <label className="flex items-start gap-2 text-slate-700">
                <input type="checkbox" className={box} checked={form.by_email} onChange={(e) => set({ by_email: e.target.checked })} data-testid="reminder-email" />
                <span>
                  Email to <span className="font-medium [overflow-wrap:anywhere]">{session?.user.email ?? 'your sign-in email'}</span>
                </span>
              </label>
            </fieldset>
          </div>
        )}

        {notice && <Alert tone="success">{notice}</Alert>}
        {error && <Alert>{error}</Alert>}

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-primary h-9 px-3" disabled={!!busy || !changed || (form.enabled && (!form.days_before.length || !(form.by_push || form.by_email)))} onClick={() => void save()} data-testid="reminders-save">
            {busy === 'save' ? <LoaderCircle className="size-4 animate-spin" /> : <BellRing className="size-4" />} Save
          </button>
          {saved.enabled && form.by_push && device === 'off' && !changed && (
            <button type="button" className="btn-secondary h-9 px-3" disabled={!!busy} onClick={() => void run('push', async () => (await turnOnPush(), 'Notifications are on for this device.'))}>
              {busy === 'push' ? <LoaderCircle className="size-4 animate-spin" /> : <BellRing className="size-4" />} Turn on notifications here
            </button>
          )}
          {saved.enabled && !changed && (
            <button
              type="button"
              className="btn-secondary h-9 px-3"
              disabled={!!busy}
              data-testid="reminders-test"
              onClick={() =>
                void run('test', async () => {
                  const r = await sendTestReminder()
                  return `Test sent${r.pushed ? ` to ${r.pushed} device${r.pushed === 1 ? '' : 's'}` : ''}${r.pushed && r.emailed ? ' and' : ''}${r.emailed ? ' by email' : ''}.`
                })
              }
            >
              {busy === 'test' ? <LoaderCircle className="size-4 animate-spin" /> : <Send className="size-4" />} Send a test
            </button>
          )}
          {!form.enabled && saved.enabled && <span className="text-xs text-slate-500">Saving removes your dates and devices from the server.</span>}
        </div>

        {saved.enabled && (
          <p className="text-xs text-slate-500" data-testid="reminders-status">
            On the server now: {saved.dates} expiry date{saved.dates === 1 ? '' : 's'} (nothing else) · {saved.devices} device{saved.devices === 1 ? '' : 's'} for notifications.
          </p>
        )}
      </div>
    </Panel>
  )
}

function DeviceLine({ state, devices }: { state: PushState | null; devices: number }) {
  const text: Record<PushState, string> = {
    on: 'On for this device.',
    off: devices ? `On for ${devices} other device${devices === 1 ? '' : 's'}; not yet on this one (Save, then allow notifications).` : 'Not on for this device yet: after Save, allow notifications when asked.',
    install: 'On iPhone or iPad: first add DocVault to the Home Screen (Share → Add to Home Screen), open it from there, then turn this on.',
    blocked: 'Notifications are blocked for DocVault. Allow them in the browser or phone settings.',
    unsupported: 'This browser cannot show notifications. Use email, or Chrome on Android.',
  }
  return state ? <span className="block text-xs text-slate-500">{text[state]}</span> : null
}
