import type { AuthError } from '@supabase/supabase-js'

/** Turns Supabase auth errors into messages suitable for the login / reset screens. */
export function friendlyAuthError(error: AuthError): string {
  switch (error.code) {
    case 'invalid_credentials':
      return 'Incorrect email or password.'
    case 'user_already_exists':
    case 'email_exists':
      return 'An account with this email already exists. Sign in instead (or use Forgot password).'
    case 'email_not_confirmed':
      return 'Please confirm your email first: open the link in the mail DocVault sent you.'
    case 'signup_disabled':
      return 'New sign-ups are paused right now. Please try again later.'
    case 'user_banned':
      return 'This account is blocked from signing in. Please contact the administrator.'
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return 'Too many requests. Please wait a few minutes and try again.'
    case 'same_password':
      return 'Your new password must be different from your current password.'
    case 'weak_password':
      return error.message || 'That password is too weak. Please choose a stronger one.'
    case 'session_not_found':
    case 'session_expired':
      return 'Your reset link has expired. Please request a new one.'
  }
  if (error.name === 'AuthSessionMissingError') return 'Your reset link has expired. Please request a new one.'
  if (/failed to fetch|network/i.test(error.message)) return 'Could not reach the server. Check your internet connection and try again.'
  return error.message || 'Something went wrong. Please try again.'
}
