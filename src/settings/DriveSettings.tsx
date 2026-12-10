import { useState } from 'react'
import { Link } from 'react-router'
import { Download, FolderInput, FolderTree, HardDrive, LoaderCircle, Trash2, Unplug } from 'lucide-react'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import { Alert, Panel } from '@/components/ui/bits'
import { downloadCopy, tidyDocumentFiles } from '@/data/api'
import { pickerReady } from '@/import/picker'
import { useVault } from '@/store/VaultProvider'

/** Settings → Google Drive: which Drive keeps this DocVault, tidy folders, download a copy, disconnect. */
export function DriveSettings() {
  const { driveEmail, disconnect } = useVault()
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)

  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what)
    setError(null)
    setNotice(null)
    try {
      await fn()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Panel title="Google Drive" id="google-drive">
      <div className="space-y-4 text-sm">
        <p className="flex items-start gap-2 text-slate-700">
          <HardDrive className="mt-0.5 size-4 shrink-0 text-slate-500" />
          <span>
            Your DocVault is kept in the Google Drive of <span className="font-medium [overflow-wrap:anywhere]">{driveEmail ?? '…'}</span>, in the folder “DocVault”: one folder per person, then
            per category. The file “DocVault data (do not edit).json” holds the details; please don’t change or delete it in Drive.
          </span>
        </p>
        {notice && <Alert tone="success">{notice}</Alert>}
        {error && <Alert>{error}</Alert>}
        <div className="flex flex-wrap gap-2">
          {pickerReady && (
            <Link to="/import" className="btn-primary h-9 px-3" data-testid="open-import">
              <FolderInput className="size-4" /> Import from Drive
            </Link>
          )}
          <button
            type="button"
            className="btn-secondary h-9 px-3"
            disabled={!!busy}
            onClick={() =>
              void run('tidy', async () => {
                const r = await tidyDocumentFiles()
                setNotice(`${r.moved ? `${r.moved} file${r.moved === 1 ? '' : 's'} moved into the right folders.` : 'Every file was already in the right folder.'}${r.missing ? ` ${r.missing} could not be found in Drive.` : ''}`)
              })
            }
          >
            {busy === 'tidy' ? <LoaderCircle className="size-4 animate-spin" /> : <FolderTree className="size-4" />} Sort files into folders
          </button>
          <button type="button" className="btn-secondary h-9 px-3" disabled={!!busy} onClick={() => downloadCopy()} data-testid="download-copy">
            <Download className="size-4" /> Download a copy of the details
          </button>
          <button type="button" className="btn-secondary h-9 px-3" disabled={!!busy} onClick={() => setConfirm(true)}>
            <Unplug className="size-4" /> Disconnect on this device
          </button>
        </div>
      </div>
      <ConfirmDialog
        open={confirm}
        title="Disconnect Google Drive?"
        confirmLabel="Disconnect"
        message={<p>DocVault closes and forgets Google’s permission on this device. Your documents stay in your Drive; connect again any time to open them.</p>}
        onCancel={() => setConfirm(false)}
        onConfirm={() => void disconnect()}
      />
    </Panel>
  )
}

/** Settings → My account → Delete my account */
export function DeleteAccount() {
  const { deleteAccount } = useVault()
  const [open, setOpen] = useState(false)
  const [trash, setTrash] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <Panel title="Delete my account" id="delete-account">
      <p className="text-sm text-slate-600">Removes your DocVault account and everything DocVault’s server holds about you. Your documents are in your own Google Drive: you choose whether they go to the Drive bin too.</p>
      <button type="button" className="btn-secondary mt-3 h-9 px-3 text-red-700" onClick={() => setOpen(true)} data-testid="delete-account">
        <Trash2 className="size-4" /> Delete my account
      </button>
      <ConfirmDialog
        open={open}
        title="Delete your DocVault account?"
        tone="danger"
        confirmLabel="Delete my account"
        busy={busy}
        error={error}
        message={
          <>
            <p>Your account is deleted at once and cannot be brought back.</p>
            <label className="flex items-start gap-2 rounded-lg bg-slate-50 p-3">
              <input type="checkbox" checked={trash} onChange={(e) => setTrash(e.target.checked)} className="mt-0.5 size-4 rounded border-slate-300 text-brand-600" />
              <span>Also move my DocVault folder (documents and details) in Google Drive to the bin. Google keeps it there for 30 days, then deletes it.</span>
            </label>
            <label className="block">
              <span className="text-slate-700">Type DELETE to confirm</span>
              <input value={typed} onChange={(e) => setTyped(e.target.value)} className="field-input" data-testid="delete-confirm" />
            </label>
          </>
        }
        onCancel={() => {
          setOpen(false)
          setError(null)
        }}
        onConfirm={async () => {
          if (typed.trim() !== 'DELETE') return setError('Type DELETE to confirm.')
          setBusy(true)
          setError(null)
          try {
            await deleteAccount(trash)
          } catch (e) {
            setError((e as Error).message)
            setBusy(false)
          }
        }}
      />
    </Panel>
  )
}
