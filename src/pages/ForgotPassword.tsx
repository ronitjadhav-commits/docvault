import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { ArrowLeft, LoaderCircle, MailCheck } from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import AuthLayout, { AuthAlert, authButtonClass, authInputClass } from '@/auth/AuthLayout'

export default function ForgotPassword() {
  const { requestPasswordReset } = useAuth()
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    setError(null)
    const address = email.trim()
    const message = await requestPasswordReset(address)
    if (message) setError(message)
    else setSentTo(address)
    setSubmitting(false)
  }

  return (
    <AuthLayout>
      <Link to="/login" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-700">
        <ArrowLeft className="size-4" />
        Back to sign in
      </Link>

      {sentTo ? (
        <div className="mt-6">
          <span className="flex size-11 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
            <MailCheck className="size-5" />
          </span>
          <h1 className="mt-4 text-2xl font-semibold text-slate-900">Check your email</h1>
          <div className="mt-4">
            {/* Supabase does not reveal whether an address is registered, so neither do we. */}
            <AuthAlert tone="success">
              If an account exists for <strong>{sentTo}</strong>, a password reset link has been sent. The link can be used once.
            </AuthAlert>
          </div>
          <p className="mt-4 text-sm text-slate-500">
            Didn’t get it? Check your spam folder, or{' '}
            <button
              type="button"
              onClick={() => setSentTo(null)}
              className="font-medium text-brand-700 hover:text-brand-800"
            >
              send another link
            </button>
            .
          </p>
        </div>
      ) : (
        <>
          <h1 className="mt-6 text-2xl font-semibold text-slate-900">Forgot password?</h1>
          <p className="mt-1 text-sm text-slate-500">We’ll send you a link to set a new password.</p>
          <p className="mt-2 text-sm text-slate-500" data-testid="username-reset-hint">Signed up with Google? Use “Continue with Google” on the sign-in page instead.</p>

          <form onSubmit={handleSubmit} className="mt-8 space-y-5">
            <div>
              <label htmlFor="email" className="block text-sm font-medium text-slate-700">
                Email
              </label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={authInputClass}
              />
            </div>

            {error && <AuthAlert tone="error">{error}</AuthAlert>}

            <button type="submit" disabled={submitting} className={authButtonClass}>
              {submitting && <LoaderCircle className="size-4 animate-spin" />}
              Send Reset Link
            </button>
          </form>
        </>
      )}
    </AuthLayout>
  )
}
