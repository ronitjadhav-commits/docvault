import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { createClient } from '@supabase/supabase-js'
import { HardDrive, LoaderCircle, Lock, ShieldCheck } from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import AuthLayout, { AuthAlert, authButtonClass, authInputClass } from '@/auth/AuthLayout'
import { supabase } from '@/lib/supabase'
import { useVault } from './VaultProvider'

/** a separate, throw-away sign-in, only to check the password (the open sign-in is not touched) */
async function passwordIsRight(email: string, password: string): Promise<boolean> {
  const probe = createClient(import.meta.env.VITE_SUPABASE_URL!, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'docvault-password-check' },
  })
  const { error } = await probe.auth.signInWithPassword({ email, password })
  if (!error) await probe.auth.signOut({ scope: 'local' }).catch(() => null)
  return !error
}

export function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="size-5" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  )
}

/**
 * Shows the app only while the user's DocVault is open. Otherwise: "Connect your Google Drive" (first time) or the
 * lock screen (after 5 minutes without use, after Google's key ran out, or when the page was opened again).
 */
export default function VaultGate({ children }: { children: ReactNode }) {
  const { status, reason, otherAccount, unlock } = useVault()
  const { session, profile, provider, signOut } = useAuth()
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [hasCode, setHasCode] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // checked again every time it locks: 2-step may have been switched on since
  useEffect(() => {
    if (status !== 'locked') return
    let cancelled = false
    void supabase.auth.mfa.listFactors().then(({ data }) => !cancelled && setHasCode(!!data?.totp.length))
    return () => {
      cancelled = true
    }
  }, [status])

  if (status === 'open') return children

  const busy = status === 'opening'
  const first = !profile?.drive_email
  const needPassword = !first && provider === 'email'

  // everything checked AFTER Google's window was asked for (it must open straight from the button press)
  const beforeOpen = async () => {
    if (needPassword && !(await passwordIsRight(session!.user.email!, password))) return 'That password is not right.'
    // asked again here, so a lock screen drawn before 2-step was switched on cannot skip the code
    const { data: now } = await supabase.auth.mfa.listFactors()
    if (now?.totp.length && !hasCode) {
      setHasCode(true)
      return 'Enter the 6 digits your authenticator app shows.'
    }
    if (hasCode) {
      if (!/^\d{6}$/.test(code.trim())) return 'Enter the 6 digits your authenticator app shows.'
      const { data } = await supabase.auth.mfa.listFactors()
      const f = data?.totp[0]
      if (f) {
        const { error: e } = await supabase.auth.mfa.challengeAndVerify({ factorId: f.id, code: code.trim() })
        if (e) return 'That code is not right, or it has just changed. Enter the code your app shows now.'
      }
    }
    return null
  }
  const open = (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (needPassword && !password) return setError('Enter your DocVault password.')
    void unlock({ beforeOpen }).then((m) => {
      setError(m)
      setPassword('')
      setCode('')
    })
  }

  return (
    <AuthLayout>
      {otherAccount ? (
        <div data-testid="other-account">
          <h1 className="text-2xl font-semibold text-slate-900">A different Google account</h1>
          <p className="mt-2 text-sm text-slate-600">
            You chose <span className="font-medium">{otherAccount}</span>, but your DocVault is kept in the Drive of <span className="font-medium">{profile?.drive_email}</span>.
          </p>
          <div className="mt-6 space-y-3">
            <button type="button" className={authButtonClass} onClick={open as never} disabled={busy}>
              <GoogleMark /> Try again with {profile?.drive_email}
            </button>
            <button
              type="button"
              className="btn-secondary w-full"
              disabled={busy}
              onClick={() => void unlock({ useAccount: true }).then(setError)}
              data-testid="use-other-account"
            >
              Use {otherAccount} from now on
            </button>
            <p className="text-xs text-slate-500">Using another account starts a new, empty DocVault there; the documents in {profile?.drive_email} stay where they are.</p>
          </div>
        </div>
      ) : first ? (
        <div data-testid="connect-drive">
          <span className="flex size-11 items-center justify-center rounded-full bg-brand-50 text-brand-700">
            <HardDrive className="size-5" />
          </span>
          <h1 className="mt-4 text-2xl font-semibold text-slate-900">Connect your Google Drive</h1>
          <p className="mt-2 text-sm text-slate-600">Your documents and their details are saved only in your own Google Drive, in a folder called “DocVault”. DocVault’s servers never receive them.</p>
          <ul className="mt-4 space-y-2 text-sm text-slate-600">
            <li className="flex gap-2">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" /> Google will ask to let DocVault see only the files it creates, never the rest of your Drive.
            </li>
            <li className="flex gap-2">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" /> Use any Gmail you like; it can be different from the email you signed up with.
            </li>
          </ul>
          <form onSubmit={open} className="mt-6 space-y-4">
            {error && <AuthAlert tone="error">{error}</AuthAlert>}
            <button type="submit" className={authButtonClass} disabled={busy} data-testid="connect-button">
              {busy ? <LoaderCircle className="size-4 animate-spin" /> : <GoogleMark />} {busy ? 'Opening your DocVault…' : 'Connect Google Drive'}
            </button>
          </form>
        </div>
      ) : (
        <div data-testid="locked">
          <span className="flex size-11 items-center justify-center rounded-full bg-brand-50 text-brand-700">
            <Lock className="size-5" />
          </span>
          <h1 className="mt-4 text-2xl font-semibold text-slate-900">DocVault is locked</h1>
          <p className="mt-1 text-sm text-slate-500">
            {reason === 'idle'
              ? 'Locked after 5 minutes without use, to keep your documents private.'
              : reason === 'google'
                ? 'Google needs you to confirm again to keep using your Drive.'
                : `Your documents are in the Google Drive of ${profile?.drive_email}.`}
          </p>
          <form onSubmit={open} className="mt-6 space-y-4">
            {needPassword && (
              <div>
                <label htmlFor="unlock-password" className="block text-sm font-medium text-slate-700">
                  Password
                </label>
                <input id="unlock-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={authInputClass} autoFocus />
              </div>
            )}
            {hasCode && (
              <div>
                <label htmlFor="unlock-code" className="block text-sm font-medium text-slate-700">
                  6-digit code from your authenticator app
                </label>
                <input
                  id="unlock-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  className={`${authInputClass} text-center font-mono tracking-[0.4em]`}
                />
              </div>
            )}
            {error && <AuthAlert tone="error">{error}</AuthAlert>}
            <button type="submit" className={authButtonClass} disabled={busy} data-testid="unlock-button">
              {busy ? <LoaderCircle className="size-4 animate-spin" /> : <GoogleMark />} {busy ? 'Opening your DocVault…' : needPassword ? 'Unlock' : 'Continue with Google'}
            </button>
          </form>
        </div>
      )}
      <p className="mt-8 text-sm text-slate-500">
        Not {session?.user.email}?{' '}
        <button type="button" onClick={() => void signOut()} className="font-medium text-brand-700 hover:text-brand-800">
          Sign out
        </button>
      </p>
    </AuthLayout>
  )
}
