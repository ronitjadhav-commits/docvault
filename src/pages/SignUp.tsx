import { useState, type FormEvent } from 'react'
import { Link, Navigate } from 'react-router'
import { LoaderCircle, MailCheck, ShieldCheck } from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import AuthLayout, { AuthAlert, authButtonClass, authInputClass } from '@/auth/AuthLayout'
import { GoogleMark } from '@/store/VaultGate'

const MIN_PASSWORD = 10

/** Create an account: anyone can, no admin needed. Email + password, or Continue with Google. */
export default function SignUp() {
  const { session, loading, signUp, signInWithGoogle } = useAuth()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [agree, setAgree] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  if (!loading && session) return <Navigate to="/" replace />

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!name.trim()) return setError('Enter your name.')
    if (password.length < MIN_PASSWORD) return setError(`Use at least ${MIN_PASSWORD} characters for the password.`)
    if (password.length > 72) return setError('Use at most 72 characters for the password.')
    if (password !== again) return setError('The two passwords do not match.')
    if (!agree) return setError('Please read and accept how DocVault keeps your documents.')
    setSubmitting(true)
    const result = await signUp(name.trim(), email.trim().toLowerCase(), password)
    setSubmitting(false)
    if (result === 'check-email') setSentTo(email.trim())
    else if (result) setError(result)
  }

  if (sentTo)
    return (
      <AuthLayout>
        <span className="flex size-11 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
          <MailCheck className="size-5" />
        </span>
        <h1 className="mt-4 text-2xl font-semibold text-slate-900">Check your email</h1>
        <p className="mt-2 text-sm text-slate-600">
          We sent a link to <strong>{sentTo}</strong>. Open it to confirm your email, then sign in.
        </p>
        <Link to="/login" className={`${authButtonClass} mt-6`}>
          Go to sign in
        </Link>
      </AuthLayout>
    )

  return (
    <AuthLayout>
      <h1 className="text-2xl font-semibold text-slate-900">Create your DocVault</h1>
      <p className="mt-1 text-sm text-slate-500">
        Already have an account?{' '}
        <Link to="/login" className="font-medium text-brand-700 hover:text-brand-800">
          Sign in
        </Link>
      </p>

      <div className="mt-6 space-y-2 rounded-xl bg-brand-50/60 p-4 text-sm text-slate-700 ring-1 ring-inset ring-brand-100" data-testid="promise">
        <p className="flex gap-2">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand-700" /> Your documents and their details are kept only in <strong>your own Google Drive</strong>, in a “DocVault” folder.
        </p>
        <p className="flex gap-2">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand-700" /> DocVault’s servers never receive them, so nobody else, not even the people who run DocVault, can see them.
        </p>
      </div>

      <label className="mt-5 flex items-start gap-2 text-sm text-slate-600">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 size-4 rounded border-slate-300 text-brand-600" data-testid="agree" />
        <span>
          I understand that DocVault keeps no copy: if I delete the DocVault folder in my Drive or lose my Google account, my documents are gone. I accept the{' '}
          <Link to="/terms" className="font-medium text-brand-700 hover:underline">
            Terms
          </Link>{' '}
          and the{' '}
          <Link to="/privacy" className="font-medium text-brand-700 hover:underline">
            Privacy policy
          </Link>
          .
        </span>
      </label>

      <button
        type="button"
        className="btn-secondary mt-5 h-12 w-full text-[15px] sm:h-11"
        onClick={() => (agree ? void signInWithGoogle().then(setError) : setError('Please read and accept how DocVault keeps your documents.'))}
      >
        <GoogleMark /> Continue with Google
      </button>
      <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
        <span className="h-px flex-1 bg-slate-200" /> or with email <span className="h-px flex-1 bg-slate-200" />
      </div>

      <form onSubmit={handleSubmit} className="space-y-4" data-testid="signup-form">
        <div>
          <label htmlFor="su-name" className="block text-sm font-medium text-slate-700">
            Your name
          </label>
          <input id="su-name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className={authInputClass} />
        </div>
        <div>
          <label htmlFor="su-email" className="block text-sm font-medium text-slate-700">
            Email
          </label>
          <input id="su-email" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} className={authInputClass} />
        </div>
        <div>
          <label htmlFor="su-password" className="block text-sm font-medium text-slate-700">
            Password
          </label>
          <input id="su-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={authInputClass} />
          <p className="mt-1 text-xs text-slate-500">At least {MIN_PASSWORD} characters. Don’t use a password from another site.</p>
        </div>
        <div>
          <label htmlFor="su-again" className="block text-sm font-medium text-slate-700">
            Password again
          </label>
          <input id="su-again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className={authInputClass} />
        </div>
        {error && <AuthAlert tone="error">{error}</AuthAlert>}
        <button type="submit" disabled={submitting} className={authButtonClass}>
          {submitting && <LoaderCircle className="size-4 animate-spin" />}
          Create account
        </button>
      </form>
    </AuthLayout>
  )
}
