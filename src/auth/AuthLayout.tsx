import type { ReactNode } from 'react'
import { BrandMark } from '@/components/ui/Brand'

/** Two-panel layout shared by Sign in, 2-step code, Forgot password and Reset password. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-full">
      <div className="relative hidden w-1/2 flex-col justify-between overflow-hidden bg-linear-to-br from-brand-700 via-brand-800 to-slate-900 p-12 text-white lg:flex">
        <div className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-white/10 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-32 -left-16 size-96 rounded-full bg-brand-300/20 blur-3xl" aria-hidden="true" />
        <div className="relative flex items-center gap-3">
          <BrandMark light />
          <span className="font-display text-lg font-bold">DocVault</span>
        </div>
        <div className="relative">
          <p className="font-display text-4xl font-bold leading-tight tracking-tight">
            Every family paper,
            <br />
            safe and easy to find.
          </p>
          <p className="mt-4 max-w-md text-brand-100">Identity, education, property, insurance, vehicle and bank papers for the whole family, kept in your own Google Drive.</p>
        </div>
        <p className="relative text-sm text-brand-200">Your documents stay in your own Google Drive. Nobody else can see them.</p>
      </div>

      <div className="flex flex-1 items-center justify-center px-5 py-12 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="mb-10 flex items-center gap-3 lg:hidden">
            <BrandMark />
            <span className="font-display text-lg font-bold text-slate-900">DocVault</span>
          </div>
          {children}
        </div>
      </div>
    </div>
  )
}

export const authInputClass =
  'mt-1.5 block h-12 w-full rounded-xl border border-slate-200 bg-white px-4 text-base shadow-[0_1px_2px_rgb(15_23_42/0.04)] focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/15 sm:h-11 sm:text-sm'

export const authButtonClass =
  'flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 text-[15px] font-semibold text-white shadow-[0_2px_8px_-2px_rgb(var(--brand-rgb)/0.5)] transition-colors hover:bg-brand-700 disabled:opacity-60 sm:h-11'

export function AuthAlert({ tone, children }: { tone: 'error' | 'success'; children: ReactNode }) {
  return (
    <p role={tone === 'error' ? 'alert' : 'status'} className={tone === 'error' ? 'rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700' : 'rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800'}>
      {children}
    </p>
  )
}
