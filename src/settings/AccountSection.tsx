import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { KeyRound, LoaderCircle, LogOut, ShieldCheck, ShieldOff, Smartphone } from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import Modal from '@/components/ui/Modal'
import { Alert, DialogButtons, Field, Panel } from '@/components/ui/bits'
import { supabase } from '@/lib/supabase'
import { friendlyAuthError } from '@/auth/authErrors'

/** My account (every login): who I am, change password, 2-step login, sign out on every device. */
export function AccountSection() {
  const { profile, session, provider, updatePassword, signOut, refreshLevel } = useAuth()
  const [factorId, setFactorId] = useState<string | null | undefined>(undefined)
  const [dialog, setDialog] = useState<'password' | 'mfa-on' | 'mfa-off' | 'everywhere' | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const loadFactors = useCallback(async () => {
    const { data, error: e } = await supabase.auth.mfa.listFactors()
    if (e) return setError(friendlyAuthError(e))
    setFactorId(data?.totp[0]?.id ?? null)
  }, [])
  useEffect(() => {
    void loadFactors()
  }, [loadFactors])

  if (!profile) return null
  return (
    <Panel title="My account" id="account">
      <div className="space-y-4 text-sm">
        <p className="text-slate-700">
          <span className="font-semibold text-slate-900">{profile.display_name}</span> · {session?.user.email} · signs in {provider === 'google' ? 'with Google' : 'with email and password'}
        </p>
        {notice && <Alert tone="success">{notice}</Alert>}
        {error && <Alert>{error}</Alert>}

        <div className="rounded-xl border border-slate-200 p-4" data-testid="mfa-box">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {factorId ? <ShieldCheck className="size-5 text-emerald-600" /> : <Smartphone className="size-5 text-slate-400" />}
              <div>
                <p className="font-semibold text-slate-900">2-step login {factorId ? 'is on' : 'is off'}</p>
                <p className="text-xs text-slate-500">
                  {factorId ? 'After the password, DocVault asks for the 6-digit code from your authenticator app.' : 'Recommended: a code from Google Authenticator on your phone, after the password.'}
                </p>
              </div>
            </div>
            {factorId === undefined ? (
              <LoaderCircle className="size-4 animate-spin text-slate-400" />
            ) : factorId ? (
              <button type="button" className="btn-secondary h-9 px-3" onClick={() => setDialog('mfa-off')}>
                <ShieldOff className="size-4" /> Turn off
              </button>
            ) : (
              <button type="button" className="btn-primary h-9 px-3" onClick={() => setDialog('mfa-on')} data-testid="mfa-on">
                <ShieldCheck className="size-4" /> Turn on
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {provider === 'email' && (
            <button type="button" className="btn-secondary h-9 px-3" onClick={() => setDialog('password')}>
              <KeyRound className="size-4" /> Change password
            </button>
          )}
          <button type="button" className="btn-secondary h-9 px-3" onClick={() => setDialog('everywhere')}>
            <LogOut className="size-4" /> Sign out on every device
          </button>
        </div>
      </div>

      {dialog === 'password' && (
        <PasswordDialog
          onClose={() => setDialog(null)}
          onSave={async (pw) => {
            const m = await updatePassword(pw)
            if (m) return m
            setDialog(null)
            setNotice('Your password was changed.')
            return null
          }}
        />
      )}
      {dialog === 'mfa-on' && (
        <EnrollDialog
          onClose={() => setDialog(null)}
          onDone={async () => {
            setDialog(null)
            setNotice('2-step login is on. Next time you sign in, DocVault asks for the code from your app.')
            await loadFactors()
            await refreshLevel()
          }}
        />
      )}
      <ConfirmDialog
        open={dialog === 'mfa-off'}
        title="Turn off 2-step login?"
        message={<p>Signing in will need only your password again. Your documents are safer with 2-step on.</p>}
        confirmLabel="Turn off"
        tone="danger"
        busy={busy}
        onCancel={() => setDialog(null)}
        onConfirm={async () => {
          if (!factorId) return
          setBusy(true)
          const { error: e } = await supabase.auth.mfa.unenroll({ factorId })
          setBusy(false)
          setDialog(null)
          if (e) return setError(friendlyAuthError(e))
          setNotice('2-step login is off.')
          await loadFactors()
          await refreshLevel()
        }}
      />
      <ConfirmDialog
        open={dialog === 'everywhere'}
        title="Sign out on every device?"
        message={<p>DocVault signs out on this phone or computer and on every other one where you are signed in (for example a lost phone).</p>}
        confirmLabel="Sign out everywhere"
        busy={busy}
        onCancel={() => setDialog(null)}
        onConfirm={async () => {
          setBusy(true)
          await signOut(true)
        }}
      />
    </Panel>
  )
}

function PasswordDialog({ onClose, onSave }: { onClose: () => void; onSave: (pw: string) => Promise<string | null> }) {
  const [pw, setPw] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (pw.length < 8) return setError('Use at least 8 characters.')
    if (pw.length > 72) return setError('Use at most 72 characters.')
    if (pw !== again) return setError('The two passwords do not match.')
    setBusy(true)
    const m = await onSave(pw)
    if (m) {
      setError(m)
      setBusy(false)
    }
  }
  return (
    <Modal open size="sm" title="Change password" onClose={busy ? () => {} : onClose} footer={<DialogButtons form="pw-form" label="Change" busy={busy} onCancel={onClose} />}>
      <form id="pw-form" onSubmit={submit} className="space-y-4">
        <Field label="New password" htmlFor="pw1" hint="At least 8 characters. Not one you use elsewhere.">
          <input id="pw1" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} className="field-input" />
        </Field>
        <Field label="New password again" htmlFor="pw2">
          <input id="pw2" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className="field-input" />
        </Field>
        {error && <Alert>{error}</Alert>}
      </form>
    </Modal>
  )
}

/** Turn on 2-step: scan the QR code (or type the key) in Google Authenticator, then type the code it shows. */
function EnrollDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [factor, setFactor] = useState<{ id: string; qr: string; secret: string } | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      // a set-up that was started earlier and not finished is removed first
      const { data: list } = await supabase.auth.mfa.listFactors()
      for (const f of list?.all ?? []) if (f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id })
      const { data, error: e } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Phone ${new Date().toISOString().slice(0, 10)}`, issuer: 'DocVault' })
      if (cancelled) return
      if (e || !data) return setError(e ? friendlyAuthError(e) : 'Could not start 2-step login.')
      setFactor({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret })
    })()
    return () => {
      cancelled = true
    }
  }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!factor) return
    setError(null)
    if (!/^\d{6}$/.test(code.trim())) return setError('Type the 6 digits the app shows.')
    setBusy(true)
    const { error: err } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() })
    if (err) {
      setError('That code is not right. Check that the phone’s time is correct, and type the code the app shows now.')
      setBusy(false)
      return
    }
    onDone()
  }

  const close = async () => {
    if (factor) await supabase.auth.mfa.unenroll({ factorId: factor.id }).catch(() => null)
    onClose()
  }

  return (
    <Modal open title="Turn on 2-step login" onClose={busy ? () => {} : () => void close()} footer={<DialogButtons form="mfa-form" label="Turn on" busy={busy} onCancel={() => void close()} />}>
      <form id="mfa-form" onSubmit={submit} className="space-y-4 text-sm text-slate-700">
        <ol className="list-decimal space-y-1 pl-5">
          <li>
            Install <span className="font-medium">Google Authenticator</span> on your phone (free, Play Store / App Store).
          </li>
          <li>In the app press +, then “Scan a QR code”, and scan the code below.</li>
          <li>Type the 6-digit code the app now shows for DocVault.</li>
        </ol>
        {!factor ? (
          !error && (
            <p className="flex items-center gap-2 text-slate-500">
              <LoaderCircle className="size-4 animate-spin" /> Preparing…
            </p>
          )
        ) : (
          <div className="flex flex-col items-center gap-3 rounded-xl bg-slate-50 p-4 sm:flex-row sm:items-start">
            <img src={factor.qr} alt="QR code for the authenticator app" className="size-40 rounded-lg bg-white p-2" />
            <div className="min-w-0">
              <p className="text-xs text-slate-500">Can't scan? In the app choose “Enter a setup key” and type:</p>
              <p className="mt-1 break-all font-mono text-sm font-semibold tracking-wider text-slate-900" data-testid="mfa-secret">
                {factor.secret}
              </p>
            </div>
          </div>
        )}
        <Field label="6-digit code from the app" htmlFor="mfa-code">
          <input
            id="mfa-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            className="field-input text-center font-mono text-lg tracking-[0.4em]"
            disabled={!factor}
          />
        </Field>
        {error && <Alert>{error}</Alert>}
      </form>
    </Modal>
  )
}
