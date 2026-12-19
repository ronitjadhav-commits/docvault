import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { BrandMark } from '@/components/ui/Brand'

/*
 * Privacy policy and terms (10-12-2026). Plain words; they describe exactly what the app does (docs/design-v3.md).
 * Not legal advice: have them read by someone who knows Indian law (DPDP Act 2023) when DocVault grows.
 */
const UPDATED = '19-12-2026'
/** where people write with questions, complaints, account help and security problems */
export const CONTACT_EMAIL = 'docvault8@gmail.com'
const Mail = () => <a href={`mailto:${CONTACT_EMAIL}`} className="font-medium text-brand-700 hover:underline">{CONTACT_EMAIL}</a>

function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-2xl px-5 py-10">
      <Link to="/" className="mb-8 flex items-center gap-3">
        <BrandMark />
        <span className="font-display text-lg font-bold text-slate-900">DocVault</span>
      </Link>
      <h1 className="text-3xl font-bold text-slate-900">{title}</h1>
      <p className="mt-1 text-sm text-slate-500">Last changed {UPDATED}</p>
      <div className="mt-6 space-y-4 text-[15px] leading-relaxed text-slate-700 [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-slate-900 [&_li]:ml-5 [&_li]:list-disc">{children}</div>
    </div>
  )
}

export function Privacy() {
  return (
    <Page title="Privacy policy">
      <p>DocVault helps you keep your family’s documents in one place. It is built so that your documents stay yours.</p>
      <h2>Where your documents are kept</h2>
      <p>
        Your documents, their details (names, numbers, dates, notes) and the list of your family members are saved only in <strong>your own Google Drive</strong>, in a folder called
        “DocVault”. The app reads and writes them directly between your phone or computer and your Google Drive. <strong>DocVault’s servers never receive them</strong>, and the people
        who run DocVault cannot see them.
      </p>
      <p>DocVault asks Google only for permission to see the files DocVault itself creates (“drive.file”). It cannot see anything else in your Drive.</p>
      <h2>What DocVault’s server keeps</h2>
      <ul>
        <li>Your account: email address, name, when you signed up, whether 2-step login is on, and which Google account keeps your DocVault.</li>
        <li>Error reports when the app breaks: the page, a short error text with any numbers removed, the app version and the browser. Never document content. They are deleted after 90 days.</li>
        <li>
          Only if you switch on reminders (Settings → Reminders): the expiry dates of your documents with how many expire on each date (no names, numbers, people or files), your reminder
          choices and time zone, and the notification address of each phone or browser you turn notifications on. Turning reminders off deletes all of this.
        </li>
      </ul>
      <p>These are used only to run DocVault. They are never sold or shared, and there are no ads, trackers or analytics.</p>
      <h2>Google user data</h2>
      <p>
        DocVault uses Google only to let you sign in (your name and email address) and to save and open your DocVault files in your own Google Drive. This happens in your browser;
        DocVault’s server never receives your Drive files or Google’s Drive key. DocVault’s use and transfer of information received from Google APIs adheres to the{' '}
        <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 hover:underline">
          Google API Services User Data Policy
        </a>
        , including the Limited Use requirements. It is not used for advertising, not sold, not used to train AI models, and not read by people.
      </p>
      <h2>Services DocVault uses</h2>
      <ul>
        <li>Supabase (servers in Mumbai, India): accounts, error reports and, if you switch them on, reminder dates.</li>
        <li>Cloudflare: delivers the website.</li>
        <li>Google: sign-in, and your own Google Drive for your documents.</li>
        <li>Gmail: sends the sign-up and password emails, and reminder emails if you choose them.</li>
        <li>Your phone’s own notification service (Google for Android and Chrome, Apple for iPhone, Mozilla for Firefox): delivers reminder notifications if you turn them on. The message is encrypted for your device.</li>
      </ul>
      <h2>Your rights</h2>
      <ul>
        <li>Settings → My account → Delete my account removes everything DocVault’s server holds about you, at once. You can also move your DocVault folder to the Drive bin there.</li>
        <li>Settings → Google Drive → Download a copy gives you all your details as a file.</li>
        <li>If you stop using DocVault without deleting your account, your account stays until you delete it. Error reports are removed when they are no longer needed to fix a problem.</li>
        <li>
          Questions, complaints, a lost 2-step phone, or a security problem: write to <Mail /> from your account’s email address.
        </li>
      </ul>
      <h2>Keeping it safe</h2>
      <p>
        Turn on Google’s 2-step verification for the Google account that keeps your DocVault, and DocVault’s own 2-step login in Settings. DocVault locks itself after 5 minutes
        without use.
      </p>
    </Page>
  )
}

export function Terms() {
  return (
    <Page title="Terms">
      <p>By creating an account you agree to these terms.</p>
      <h2>Your documents are your responsibility</h2>
      <ul>
        <li>Your documents live in your own Google Drive. DocVault keeps no copy, so it cannot restore them.</li>
        <li>If you delete the DocVault folder, its data file, or lose access to your Google account, your documents may be lost.</li>
        <li>Keep your password and Google account safe; anyone who can open them can open your DocVault.</li>
      </ul>
      <h2>Use</h2>
      <ul>
        <li>You must be 18 or older to create an account. Parents can keep their children’s documents in their own DocVault.</li>
        <li>Store only documents you are allowed to keep: your own and your family’s.</li>
        <li>Don’t try to break into DocVault or other people’s accounts.</li>
      </ul>
      <h2>The service</h2>
      <ul>
        <li>DocVault is offered as it is, free of charge, without a promise that it will always be available.</li>
        <li>DocVault’s code is open source, so anyone can check how it works.</li>
        <li>These terms may change; important changes will be shown in the app.</li>
        <li>
          Contact: <Mail />.
        </li>
      </ul>
    </Page>
  )
}
