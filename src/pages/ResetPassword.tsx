import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { LoaderCircle } from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import AuthLayout, { AuthAlert, authButtonClass, authInputClass } from '@/auth/AuthLayout'

const MIN_PASSWORD_LENGTH = 8

/**
 * An expired or already-used link arrives as ?error_description=… or #error_description=….
 * Read it when this module loads: the Supabase client clears the URL once it has processed it.
 */
function readLinkError(): string | null {
  if (typeof window === 'undefined') return null
  const params = new URLSearchParams(window.location.hash.slice(1) || window.location.search)
  const code = params.get('error_code')
  if (code === 'otp_expired') return 'This reset link has expired or has already been used.'
  return params.get('error_description')?.replace(/\+/g, ' ') ?? null
}
const linkError = readLinkError()

export default function ResetPassword() {
  const { session, loading, updatePassword, signOut } = useAuth()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`)
      return
    }
    if (password !== confirm) {
      setError('The two passwords do not match.')
      return
    }

    setSubmitting(true)
    const message = await updatePassword(password)
    if (message) {
      setError(message)
      setSubmitting(false)
      return
    }
    // End the recovery session so the user signs in again with the new password.
    await signOut()
    navigate('/login', {
      replace: true,
      state: { notice: 'Your password has been updated. Please sign in with your new password.' },
    })
  }

  if (loading) {
    return (
      <AuthLayout>
        <p className="flex items-center gap-2 text-sm text-slate-500">
          <LoaderCircle className="size-4 animate-spin" />
          Checking your reset link…
        </p>
      </AuthLayout>
    )
  }

  // No session means the link was missing, invalid, expired or already used.
  if (!session) {
    return (
      <AuthLayout>
        <h1 className="text-2xl font-semibold text-slate-900">Reset link not valid</h1>
        <div className="mt-6">
          <AuthAlert tone="error">
            {linkError ?? 'This password reset link is invalid or has expired.'} Please request a new link.
          </AuthAlert>
        </div>
        <div className="mt-6 space-y-3">
          <Link to="/forgot-password" className={authButtonClass}>
            Request a new link
          </Link>
          <Link to="/login" className="block text-center text-sm font-medium text-slate-500 hover:text-slate-700">
            Back to sign in
          </Link>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout>
      <h1 className="text-2xl font-semibold text-slate-900">Set a new password</h1>
      <p className="mt-1 text-sm text-slate-500">
        For <span className="font-medium text-slate-700">{session.user.email}</span>. Use at least {MIN_PASSWORD_LENGTH} characters.
      </p>

      <form onSubmit={handleSubmit} className="mt-8 space-y-5">
        <div>
          <label htmlFor="new-password" className="block text-sm font-medium text-slate-700">
            New Password
          </label>
          <input
            id="new-password"
            type="password"
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD_LENGTH}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={authInputClass}
          />
        </div>
        <div>
          <label htmlFor="confirm-password" className="block text-sm font-medium text-slate-700">
            Confirm Password
          </label>
          <input
            id="confirm-password"
            type="password"
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className={authInputClass}
          />
        </div>

        {error && <AuthAlert tone="error">{error}</AuthAlert>}

        <button type="submit" disabled={submitting} className={authButtonClass}>
          {submitting && <LoaderCircle className="size-4 animate-spin" />}
          Update Password
        </button>
      </form>
    </AuthLayout>
  )
}
