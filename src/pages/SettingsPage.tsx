import { useEffect } from 'react'
import { useLocation } from 'react-router'
import PageHeader from '@/components/ui/PageHeader'
import { HistoryList, Loading, Panel } from '@/components/ui/bits'
import { fetchHistory } from '@/data/api'
import { useLoad } from '@/lib/useLoad'
import { AccountSection } from '@/settings/AccountSection'
import { DeleteAccount, DriveSettings } from '@/settings/DriveSettings'
import { CategoriesSection, MembersSection } from '@/settings/ListsSections'
import { RemindersSection } from '@/settings/RemindersSection'

/** Settings: my account, the family, the lists, reminders, Google Drive, recent changes, delete my account. */
export default function SettingsPage() {
  const { hash } = useLocation()

  // open at a section (#members, #account, #google-drive…)
  useEffect(() => {
    if (!hash) return
    const t = window.setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' }), 150)
    return () => window.clearTimeout(t)
  }, [hash])

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Settings" description="Your account, your family, the lists and your Google Drive." />
      <div className="space-y-5 [&>section]:scroll-mt-20">
        <AccountSection />
        <MembersSection />
        <CategoriesSection />
        <RemindersSection />
        <DriveSettings />
        <RecentChanges />
        <DeleteAccount />
      </div>
    </div>
  )
}

function RecentChanges() {
  const history = useLoad(() => fetchHistory({ limit: 40 }), [])
  return (
    <Panel title="Recent changes" id="history">
      {history.data ? <HistoryList items={history.data} /> : <Loading />}
    </Panel>
  )
}
