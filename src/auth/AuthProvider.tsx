import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { turnOffPush } from '@/lib/reminders'
import type { Profile } from '@/types'
import { friendlyAuthError } from './authErrors'

/**
 * Where the link in the password-reset email sends the person: the reset page of the address the app is open at.
 * Every such address must be listed in Supabase → Authentication → URL Configuration → Redirect URLs.
 */
export const passwordResetRedirectUrl = () => `${window.location.origin}/reset-password`

/** After this long without opening DocVault on a device, it signs out there (documents are private). */
const IDLE_DAYS = 30
const LAST_SEEN_KEY = 'docvault-last-seen'
const readLastSeen = () => {
  try {
    return Number(window.localStorage.getItem(LAST_SEEN_KEY) ?? 0)
  } catch {
    return 0
  }
}
const markSeen = () => {
  try {
    window.localStorage.setItem(LAST_SEEN_KEY, String(Date.now()))
  } catch {
    // private window: nothing to remember
  }
}

interface AuthContextValue {
  session: Session | null
  profile: Profile | null
  /** True until the stored session (its profile and 2-step state) has been checked. */
  loading: boolean
  /** True while a login with 2-step has given its password but not yet its code. */
  needsCode: boolean
  /** True after arriving through a password-reset link and until the password is changed or they sign out. */
  passwordRecovery: boolean
  /** 'google' for "Continue with Google" accounts, 'email' for email + password */
  provider: 'google' | 'email' | null
  signIn: (email: string, password: string) => Promise<string | null>
  /** creates an account; returns an error message, or 'check-email' when the email must be confirmed first, or null */
  signUp: (name: string, email: string, password: string) => Promise<string | null>
  /** "Continue with Google": goes to Google and comes back signed in */
  signInWithGoogle: () => Promise<string | null>
  /** re-reads the profile (after the Drive account changed) */
  refreshProfile: () => Promise<void>
  /** Checks a 6-digit code from the authenticator app. Returns an error message, or null when accepted. */
  verifyCode: (code: string) => Promise<string | null>
  signOut: (everywhere?: boolean) => Promise<void>
  requestPasswordReset: (email: string) => Promise<string | null>
  updatePassword: (password: string) => Promise<string | null>
  /** re-reads the 2-step state (after turning 2-step on or off) */
  refreshLevel: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [sessionChecked, setSessionChecked] = useState(false)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [profileUserId, setProfileUserId] = useState<string | null>(null)
  /** the login whose 2-step state has been read at least once (later token refreshes do not show "loading" again) */
  const [levelUser, setLevelUser] = useState<string | null>(null)
  const [needsCode, setNeedsCode] = useState(false)
  const [passwordRecovery, setPasswordRecovery] = useState(false)

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      // signed in on this device, but not used for a long time: sign out first
      const last = readLastSeen()
      if (data.session && last && Date.now() - last > IDLE_DAYS * 86_400_000) {
        await supabase.auth.signOut({ scope: 'local' })
        setSession(null)
      } else setSession(data.session)
      markSeen()
      setSessionChecked(true)
    })
    // Only store state here; Supabase advises against awaiting other calls inside this callback.
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next)
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true)
      if (event === 'SIGNED_OUT') setPasswordRecovery(false)
    })
    const seen = () => document.visibilityState === 'visible' && markSeen()
    document.addEventListener('visibilitychange', seen)
    return () => {
      data.subscription.unsubscribe()
      document.removeEventListener('visibilitychange', seen)
    }
  }, [])

  const userId = session?.user.id ?? null
  const accessToken = session?.access_token ?? null

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    supabase
      .from('profiles')
      .select('id, display_name, drive_email, is_admin')
      .eq('id', userId)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return
        setProfile(data as Profile | null)
        setProfileUserId(userId)
      })
    return () => {
      cancelled = true
    }
  }, [userId])

  const refreshProfile = useCallback(async () => {
    if (!userId) return
    const { data } = await supabase.from('profiles').select('id, display_name, drive_email, is_admin').eq('id', userId).maybeSingle()
    setProfile(data as Profile | null)
  }, [userId])

  const signUp = useCallback(async (name: string, email: string, password: string) => {
    const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { full_name: name }, emailRedirectTo: `${window.location.origin}/` } })
    if (error) return friendlyAuthError(error)
    markSeen()
    return data.session ? null : 'check-email'
  }, [])

  const signInWithGoogle = useCallback(async () => {
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${window.location.origin}/` } })
    return error ? friendlyAuthError(error) : null
  }, [])

  const refreshLevel = useCallback(async () => {
    const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
    setNeedsCode(!!data && data.nextLevel === 'aal2' && data.currentLevel !== 'aal2')
  }, [])

  // the 2-step state belongs to this exact sign-in (it changes when the code is entered)
  useEffect(() => {
    if (!accessToken) return
    let cancelled = false
    supabase.auth.mfa.getAuthenticatorAssuranceLevel().then(({ data }) => {
      if (cancelled) return
      setNeedsCode(!!data && data.nextLevel === 'aal2' && data.currentLevel !== 'aal2')
      setLevelUser(userId)
    })
    return () => {
      cancelled = true
    }
  }, [accessToken, userId])

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (!error) markSeen()
    return error ? friendlyAuthError(error) : null
  }, [])

  const verifyCode = useCallback(async (code: string) => {
    const { data: factors, error: listError } = await supabase.auth.mfa.listFactors()
    if (listError) return friendlyAuthError(listError)
    const factor = factors?.totp[0]
    if (!factor) return 'No authenticator app is set up for this login.'
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() })
    if (error) return /invalid|code/i.test(error.message) ? 'That code is not right, or it has just changed. Enter the code your app shows now.' : friendlyAuthError(error)
    return null
  }, [])

  const signOut = useCallback(async (everywhere = false) => {
    // reminders stop on this device: the next person to sign in here must not get them
    await turnOffPush().catch(() => null)
    await supabase.auth.signOut({ scope: everywhere ? 'global' : 'local' })
  }, [])

  const requestPasswordReset = useCallback(async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: passwordResetRedirectUrl() })
    return error ? friendlyAuthError(error) : null
  }, [])

  const updatePassword = useCallback(async (password: string) => {
    const { error } = await supabase.auth.updateUser({ password })
    if (error) return friendlyAuthError(error)
    setPasswordRecovery(false)
    return null
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      profile: userId && profileUserId === userId ? profile : null,
      // only the first check shows "loading": a refreshed sign-in must not reset the page (and a half-filled form)
      loading: !sessionChecked || (userId !== null && (profileUserId !== userId || levelUser !== userId)),
      needsCode: !!userId && needsCode,
      provider: session ? (session.user.app_metadata?.provider === 'google' ? 'google' : 'email') : null,
      passwordRecovery,
      signIn,
      signUp,
      signInWithGoogle,
      refreshProfile,
      verifyCode,
      signOut,
      requestPasswordReset,
      updatePassword,
      refreshLevel,
    }),
    [session, userId, profile, profileUserId, sessionChecked, levelUser, needsCode, passwordRecovery, signIn, signUp, signInWithGoogle, refreshProfile, verifyCode, signOut, requestPasswordReset, updatePassword, refreshLevel],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
