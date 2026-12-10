import type { ReactNode } from 'react'
import { BrandMark } from './Brand'

interface FullPageMessageProps {
  title: string
  message?: ReactNode
  action?: { label: string; onClick: () => void }
}

/** Centered card used for loading, setup and login-state screens outside the main layout. */
export default function FullPageMessage({ title, message, action }: FullPageMessageProps) {
  return (
    <div className="flex min-h-full items-center justify-center px-4 py-12">
      <div className="w-full max-w-lg text-center">
        <BrandMark className="mx-auto size-12" />
        <h1 className="mt-4 text-lg font-semibold text-slate-900">{title}</h1>
        {message && <div className="mt-2 text-sm text-slate-600">{message}</div>}
        {action && (
          <button type="button" onClick={action.onClick} className="btn-primary mt-6">
            {action.label}
          </button>
        )}
      </div>
    </div>
  )
}
