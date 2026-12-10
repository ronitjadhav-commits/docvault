import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import { LoaderCircle } from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import AuthLayout, { AuthAlert, authButtonClass, authInputClass } from '@/auth/AuthLayout'
import { GoogleMark } from '@/store/VaultGate'

/** Sign in: email + password, or Continue with Google. New people go to Sign up. */
export default function Login() {
  const { session, loading, signIn, signInWithGoogle } = useAuth()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const state = location.state as { from?: { pathname: string }; notice?: string } | null
  const from = state?.from?.pathname ?? '/'

  if (!loading && session) return <Navigate to={from} replace />

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    setError(null)
    const message = await signIn(email.trim().toLowerCase(), password)
    if (message) setError(message)
    setSubmitting(false)
  }

  return (
    <AuthLayout>
      <h1 className="text-2xl font-semibold text-slate-900">Sign in</h1>
      <p className="mt-1 text-sm text-slate-500">
        New to DocVault?{' '}
        <Link to="/signup" className="font-medium text-brand-700 hover:text-brand-800" data-testid="to-signup">
          Create an account
        </Link>
      </p>
      {state?.notice && !error && (
        <div className="mt-6">
          <AuthAlert tone="success">{state.notice}</AuthAlert>
        </div>
      )}

      <button type="button" className="btn-secondary mt-8 h-12 w-full text-[15px] sm:h-11" onClick={() => void signInWithGoogle().then(setError)} data-testid="google-signin">
        <GoogleMark /> Continue with Google
      </button>
      <div className="my-6 flex items-center gap-3 text-xs text-slate-400">
        <span className="h-px flex-1 bg-slate-200" /> or with email <span className="h-px flex-1 bg-slate-200" />
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label htmlFor="email" className="block text-sm font-medium text-slate-700">
            Email
          </label>
          <input id="email" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} required value={email} onChange={(e) => setEmail(e.target.value)} className={authInputClass} />
        </div>
        <div>
          <label htmlFor="password" className="block text-sm font-medium text-slate-700">
            Password
          </label>
          <input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className={authInputClass} />
          <div className="mt-2 text-right">
            <Link to="/forgot-password" className="text-sm font-medium text-brand-700 hover:text-brand-800">
              Forgot password?
            </Link>
          </div>
        </div>
        {error && <AuthAlert tone="error">{error}</AuthAlert>}
        <button type="submit" disabled={submitting} className={authButtonClass}>
          {submitting && <LoaderCircle className="size-4 animate-spin" />}
          Sign in
        </button>
      </form>
      <p className="mt-8 text-xs text-slate-500">
        <Link to="/privacy" className="hover:underline">
          Privacy
        </Link>{' '}
        ·{' '}
        <Link to="/terms" className="hover:underline">
          Terms
        </Link>
      </p>
    </AuthLayout>
  )
}
