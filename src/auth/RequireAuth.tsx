import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { useAuth } from './AuthProvider'
import FullPageMessage from '@/components/ui/FullPageMessage'

/** Renders children only for a signed-in, active login that has finished 2-step (if it uses it); otherwise /login. */
export default function RequireAuth({ children }: { children: ReactNode }) {
  const { session, profile, loading, needsCode, passwordRecovery, signOut } = useAuth()
  const location = useLocation()

  if (loading) return <FullPageMessage title="Opening DocVault…" />
  if (!session) return <Navigate to="/login" replace state={{ from: location }} />
  // A reset link that landed on another page: finish setting the new password before entering the app.
  if (passwordRecovery) return <Navigate to="/reset-password" replace />
  if (needsCode) return <Navigate to="/verify" replace state={{ from: location }} />

  if (!profile) {
    return (
      <FullPageMessage
        title="Account not ready"
        message="Your account could not be read. Please sign out and sign in again."
        action={{ label: 'Sign out', onClick: () => void signOut() }}
      />
    )
  }
  return children
}
