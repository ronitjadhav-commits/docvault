import FullPageMessage from '@/components/ui/FullPageMessage'

/** Shown when .env.local has no Supabase URL / key. */
export default function SetupRequired() {
  return (
    <FullPageMessage
      title="Connect to Supabase"
      message={
        <div className="space-y-3 text-left">
          <p>The app needs your Supabase project details before it can start.</p>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              Copy <code className="rounded bg-slate-100 px-1">.env.example</code> to{' '}
              <code className="rounded bg-slate-100 px-1">.env.local</code>.
            </li>
            <li>Fill in the Project URL and publishable key from Supabase → Project Settings → API Keys.</li>
            <li>Restart <code className="rounded bg-slate-100 px-1">npm run dev</code>.</li>
          </ol>
          <p>Full steps: docs/setup.md</p>
        </div>
      }
    />
  )
}
