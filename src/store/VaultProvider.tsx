import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { supabase } from '@/lib/supabase'
import { Drive, NeedGoogle } from './drive.ts'
import { GOOGLE_API, preloadGoogle, requestDriveAccess, revokeDriveAccess, type DriveAccess } from './google.ts'
import type { VaultData } from './rules.ts'
import { VaultStore } from './vault.ts'
import { setActiveVault } from '@/data/api'
import { syncReminderDates } from '@/lib/reminders'

/** the app locks itself after this long without use (docs/design-v3.md: 5 minutes) */
const LOCK_MINUTES = 5
const lockMs = () => {
  if (import.meta.env.DEV) {
    try {
      const s = Number(window.localStorage.getItem('docvault-test-lock-seconds'))
      if (s > 0) return s * 1000
    } catch {
      // ignore
    }
  }
  return LOCK_MINUTES * 60_000
}

type Status = 'locked' | 'opening' | 'open'
export type LockReason = 'start' | 'idle' | 'google' | 'manual'

interface VaultValue {
  status: Status
  reason: LockReason
  data: VaultData | null
  /** the Google account whose Drive is open */
  driveEmail: string | null
  /** a different Google account than the one saved for this DocVault was chosen */
  otherAccount: string | null
  /**
   * Opens the DocVault: asks Google for Drive access (MUST be called straight from a button press), then finds or
   * makes the DocVault in that Drive. useAccount: open even if it is another Google account than before.
   */
  unlock: (opts?: { useAccount?: boolean; beforeOpen?: () => Promise<string | null> }) => Promise<string | null>
  lock: (reason?: LockReason) => void
  /** Settings: forget Google's permission on this device (and withdraw it at Google) */
  disconnect: () => Promise<void>
  /** Delete my account: the DocVault folder to the Drive bin (optional), then the account on the server */
  deleteAccount: (trashDrive: boolean) => Promise<void>
  /** true when this DocVault was just made (first visit) */
  justCreated: boolean
  /** Google's Drive key while the DocVault is open (for Google's file picker); never stored */
  driveToken: () => string | null
  /** counts as use of the app (the idle lock starts counting again) */
  keepOpen: () => void
}

const Ctx = createContext<VaultValue | null>(null)

export function VaultProvider({ children }: { children: ReactNode }) {
  const { session, profile, refreshProfile, signOut } = useAuth()
  const access = useRef<DriveAccess | null>(null)
  const pending = useRef<DriveAccess | null>(null)
  /** last time the person used the app (the idle lock counts from here) */
  const lastUse = useRef(Date.now())
  const store = useMemo(() => new VaultStore(new Drive(GOOGLE_API, () => (access.current && access.current.expiresAt > Date.now() ? access.current.token : null))), [])
  const data = useSyncExternalStore(
    (fn) => store.subscribe(fn),
    () => store.data,
  )
  const [status, setStatus] = useState<Status>('locked')
  const [reason, setReason] = useState<LockReason>('start')
  const [driveEmail, setDriveEmail] = useState<string | null>(null)
  const [otherAccount, setOtherAccount] = useState<string | null>(null)
  const [justCreated, setJustCreated] = useState(false)

  useEffect(() => {
    void preloadGoogle().catch(() => null)
  }, [])

  const lock = useCallback(
    (why: LockReason = 'manual') => {
      store.close()
      access.current = null
      pending.current = null
      setOtherAccount(null)
      setActiveVault(null)
      setStatus('locked')
      setReason(why)
    },
    [store],
  )

  // a Google key that ran out while the app was open: lock, and ask to continue with Google
  useEffect(() => {
    const onReject = (e: PromiseRejectionEvent) => {
      if (e.reason instanceof NeedGoogle) {
        e.preventDefault()
        lock('google')
      }
    }
    window.addEventListener('unhandledrejection', onReject)
    return () => window.removeEventListener('unhandledrejection', onReject)
  }, [lock])

  // signed out (or another account): nothing of the previous DocVault stays in memory
  const userId = session?.user.id ?? null
  useEffect(() => {
    lock('start')
  }, [userId, lock])

  // lock after a few minutes without use, and when Google's key runs out
  useEffect(() => {
    if (status !== 'open') return
    lastUse.current = Date.now()
    const seen = () => {
      lastUse.current = Date.now()
    }
    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const
    for (const e of events) window.addEventListener(e, seen, { passive: true })
    const timer = window.setInterval(() => {
      if (Date.now() - lastUse.current > lockMs()) lock('idle')
      else if (access.current && access.current.expiresAt - Date.now() < 30_000) lock('google')
    }, 1000)
    return () => {
      for (const e of events) window.removeEventListener(e, seen)
      window.clearInterval(timer)
    }
  }, [status, lock])

  const unlock = useCallback<VaultValue['unlock']>(
    async (opts) => {
      // Google's window first, straight from the button press (browsers block it after a wait)
      const hint = profile?.drive_email ?? session?.user.email ?? null
      const asking = opts?.useAccount && pending.current ? Promise.resolve(pending.current) : requestDriveAccess(hint)
      setStatus('opening')
      try {
        const extra = opts?.beforeOpen ? await opts.beforeOpen() : null
        if (extra) {
          await asking.catch(() => null)
          setStatus('locked')
          return extra
        }
        const got = await asking
        const drive = new Drive(GOOGLE_API, () => got.token)
        const who = await drive.about()
        if (profile?.drive_email && who.email && who.email.toLowerCase() !== profile.drive_email.toLowerCase() && !opts?.useAccount) {
          pending.current = got
          setOtherAccount(who.email)
          setStatus('locked')
          return null
        }
        pending.current = null
        setOtherAccount(null)
        access.current = got
        const created = await store.open()
        setJustCreated(created)
        if (who.email && who.email !== profile?.drive_email) {
          await supabase.from('profiles').update({ drive_email: who.email }).eq('id', session!.user.id)
          await refreshProfile()
        }
        setDriveEmail(who.email || null)
        setActiveVault(store)
        setStatus('open')
        return null
      } catch (e) {
        access.current = null
        setStatus('locked')
        return (e as Error).message
      }
    },
    [profile, session, store, refreshProfile],
  )

  const disconnect = useCallback(async () => {
    const t = access.current?.token
    lock('manual')
    if (t) await revokeDriveAccess(t).catch(() => null)
  }, [lock])

  const deleteAccount = useCallback(
    async (trashDrive: boolean) => {
      if (trashDrive) await store.trashEverything()
      const t = access.current?.token
      const { error } = await supabase.rpc('delete_my_account')
      if (error) throw new Error(error.message)
      if (t) await revokeDriveAccess(t).catch(() => null)
      lock('manual')
      await signOut()
    },
    [store, lock, signOut],
  )

  // reminders (if the person turned them on): the expiry dates only, a moment after the DocVault opens or changes
  useEffect(() => {
    if (status !== 'open' || !data) return
    const t = window.setTimeout(() => void syncReminderDates(data).catch((e) => console.warn('reminder dates not sent', e)), 1500)
    return () => window.clearTimeout(t)
  }, [status, data])

  // long work the person started (Import reading 50 files) counts as use, so the app does not lock in the middle
  const keepOpen = useCallback(() => void (lastUse.current = Date.now()), [])
  const driveToken = useCallback(() => (access.current && access.current.expiresAt > Date.now() ? access.current.token : null), [])
  const value = useMemo<VaultValue>(
    () => ({ status, reason, data, driveEmail, otherAccount, unlock, lock, disconnect, deleteAccount, justCreated, driveToken, keepOpen }),
    [status, reason, data, driveEmail, otherAccount, unlock, lock, disconnect, deleteAccount, justCreated, driveToken, keepOpen],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useVault(): VaultValue {
  const c = useContext(Ctx)
  if (!c) throw new Error('useVault must be used inside <VaultProvider>')
  return c
}
