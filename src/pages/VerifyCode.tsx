import { useState, type FormEvent } from 'react'
import { Navigate, useLocation } from 'react-router'
import { LoaderCircle, Smartphone } from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import AuthLayout, { AuthAlert, authButtonClass, authInputClass } from '@/auth/AuthLayout'

/** Step 2 of 2 for a login with 2-step: the 6-digit code from the authenticator app. */
export default function VerifyCode() {
  const { session, loading, needsCode, verifyCode, signOut } = useAuth()
  const location = useLocation()
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const from = (location.state as { from?: { pathname: string } } | null)?.from?.pathname ?? '/'

  if (!loading && !session) return <Navigate to="/login" replace />
  if (!loading && !needsCode) return <Navigate to={from} replace />

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!/^\d{6}$/.test(code.trim())) return setError('Enter the 6 digits your authenticator app shows.')
    setSubmitting(true)
    const message = await verifyCode(code)
    if (message) {
      setError(message)
      setCode('')
    }
    setSubmitting(false)
  }

  return (
    <AuthLayout>
      <span className="flex size-11 items-center justify-center rounded-full bg-brand-50 text-brand-700">
        <Smartphone className="size-5" />
      </span>
      <h1 className="mt-4 text-2xl font-semibold text-slate-900">Enter your code</h1>
      <p className="mt-1 text-sm text-slate-500">Open Google Authenticator (or your authenticator app) on your phone and type the 6-digit code shown for DocVault.</p>

      <form onSubmit={handleSubmit} className="mt-8 space-y-5">
        <div>
          <label htmlFor="code" className="block text-sm font-medium text-slate-700">
            6-digit code
          </label>
          <input
            id="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            className={`${authInputClass} text-center font-mono text-xl tracking-[0.5em]`}
            placeholder="000000"
          />
        </div>
        {error && <AuthAlert tone="error">{error}</AuthAlert>}
        <button type="submit" disabled={submitting} className={authButtonClass}>
          {submitting && <LoaderCircle className="size-4 animate-spin" />}
          Continue
        </button>
      </form>
      <p className="mt-6 text-sm text-slate-500">
        Lost your phone? Write to docvault8@gmail.com from your account’s email; after checking it is you, they can switch 2-step off.{' '}
        <button type="button" onClick={() => void signOut()} className="font-medium text-brand-700 hover:text-brand-800">
          Sign out
        </button>
      </p>
    </AuthLayout>
  )
}
