/*
 * Import from Drive: Google's own file picker. The user ticks the files; Google then lets DocVault reach exactly
 * those files ("drive.file"), nothing else in the Drive. The picker needs a public API key (restricted to DocVault's
 * website and the Picker API) and the Google Cloud project number (the first part of the client id).
 * The local test copy uses a pretend picker (LocalPicker in ImportPage) instead.
 */
import { isLocalGoogle } from '@/store/google'
import type { PickedFile } from './guess'

const KEY = import.meta.env.VITE_GOOGLE_PICKER_KEY ?? ''
const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? ''
export const MAX_PICK = 50
export const FOLDER_TYPE = 'application/vnd.google-apps.folder'
export const PICK_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
/** false until the platform owner has added the picker key (docs/setup.md) */
export const pickerReady = isLocalGoogle || (!!KEY && !!CLIENT_ID)

/* eslint-disable @typescript-eslint/no-explicit-any */
type GooglePicker = any
declare global {
  interface Window {
    gapi?: { load(name: string, cb: { callback: () => void; onerror: () => void }): void }
  }
}

let loading: Promise<GooglePicker> | null = null
function loadPicker(): Promise<GooglePicker> {
  loading ??= new Promise((ok, fail) => {
    const done = () =>
      window.gapi!.load('picker', {
        callback: () => ok((window as any).google.picker),
        onerror: () => fail(new Error('Google’s file picker could not load. Check your internet connection and try again.')),
      })
    if (window.gapi) return done()
    const s = document.createElement('script')
    s.src = 'https://apis.google.com/js/api.js'
    s.async = true
    s.onload = done
    s.onerror = () => fail(new Error('Google’s file picker could not load. Check your internet connection and try again.'))
    document.head.appendChild(s)
  })
  loading.catch(() => (loading = null))
  return loading
}
/** call early (when the Import page opens), so the picker opens at once on the button press */
export const preloadPicker = () => (isLocalGoogle || !pickerReady ? Promise.resolve() : loadPicker().then(() => undefined))

/** Opens Google's picker. Resolves with the picked files, or null when the person closed it. */
export async function pickFromDrive(token: string): Promise<PickedFile[] | null> {
  const picker = await loadPicker()
  return new Promise((ok) => {
    const view = new picker.DocsView(picker.ViewId.DOCS).setMimeTypes(PICK_TYPES.join(',')).setIncludeFolders(true).setSelectFolderEnabled(true).setMode(picker.DocsViewMode.GRID)
    const shared = new picker.DocsView(picker.ViewId.DOCS).setMimeTypes(PICK_TYPES.join(',')).setOwnedByMe(false).setMode(picker.DocsViewMode.GRID)
    new picker.PickerBuilder()
      .addView(view)
      .addView(shared)
      .enableFeature(picker.Feature.MULTISELECT_ENABLED)
      .setMaxItems(MAX_PICK)
      .setOAuthToken(token)
      .setDeveloperKey(KEY)
      .setAppId(CLIENT_ID.split('-')[0])
      .setOrigin(window.location.origin)
      .setTitle('Choose your documents (up to 50)')
      .setCallback((data: { action: string; docs?: { id: string; name: string; mimeType: string; sizeBytes?: number }[] }) => {
        if (data.action === picker.Action.PICKED) ok((data.docs ?? []).map((d) => ({ driveId: d.id, name: d.name, mime: d.mimeType, size: d.sizeBytes ?? null })))
        else if (data.action === picker.Action.CANCEL) ok(null)
      })
      .build()
      .setVisible(true)
  })
}
