// Tests the DocVault store (src/store/vault.ts + drive.ts) end to end against a pretend Google Drive with separate
// accounts (dev/local-server.mjs): each user's DocVault lives only in their own Drive, one account's key can never
// reach another's files, saves from two devices do not overwrite each other, and nothing goes to DocVault's server.
// Run with:  npm run test:store
import { startLocal } from '../dev/local-server.mjs'
import { Drive, NeedGoogle } from '../src/store/drive.ts'
import { VaultStore } from '../src/store/vault.ts'
import * as R from '../src/store/rules.ts'

let passed = 0
let failed = 0
function check(name, ok, detail = '') {
  if (ok) {
    passed++
    console.log(`  ✓ ${name}`)
  } else {
    failed++
    console.log(`  ✗ ${name}${detail ? `\n      ${detail}` : ''}`)
  }
}
async function rejects(name, p, pattern) {
  try {
    await p
    check(name, false, 'expected an error')
  } catch (e) {
    check(name, pattern.test(e.message) || pattern.test(e.constructor?.name ?? ''), e.message)
  }
}

const local = await startLocal({ port: 54441, quiet: true })
const G = `${local.url}/__google`
const keyFor = async (account) => (await (await fetch(`${G}/gis-token`, { method: 'POST', body: JSON.stringify({ hint: account }) })).json()).access_token
const tree = async () => (await fetch(`${G}/tree`)).json()
const pathOf = (files, id) => {
  const f = files.find((x) => x.id === id)
  if (!f) return null
  const parent = f.parents[0] ? pathOf(files, f.parents[0]) : null
  return parent ? `${parent}/${f.name}` : f.name
}
let keyA = await keyFor('asha@example.com')
let keyB = await keyFor('bhavesh@example.com')
const storeFor = (key) => new VaultStore(new Drive(G, () => key()))
const base = { type_id: null, doc_number: null, issue_date: null, expiry_date: null, issued_by: null, amount: null, notes: null }

// ---------------------------------------------------------------------------
console.log('\nA new DocVault in the user’s own Drive')
const A = storeFor(() => keyA)
check('first time: a new DocVault is made', (await A.open()) === true)
let files = await tree()
const data = files.find((f) => f.name === 'DocVault data (do not edit).json')
check('DocVault / "DocVault data (do not edit).json" in Asha’s Drive', pathOf(files, data.id) === 'DocVault/DocVault data (do not edit).json' && data.account === 'asha@example.com')
check('it starts with the standard lists', A.data.categories.length === 9 && A.data.types.length === 41)
const A2 = storeFor(() => keyA)
check('next time (another device): the same DocVault is found, not a new one', (await A2.open()) === false && A2.data.created_at === A.data.created_at)

console.log('\nAdding people, documents and files')
const asha = await A.apply((d) => R.saveMember(d, null, { name: 'Asha', relation: 'self' }))
const idCat = A.data.categories.find((c) => c.name === 'Identity').id
const pass = await A.apply((d) => R.createDocument(d, { ...base, member_id: asha, category_id: idCat, title: 'Passport', doc_number: 'K7654321' }))
await A.uploadFile(pass, new File(['%PDF passport'], 'scan.pdf', { type: 'application/pdf' }), 'Front')
files = await tree()
const scanRow = A.data.files[0]
check('file kept at DocVault/Asha/Identity/"Passport (Front) - scan.pdf"', pathOf(files, scanRow.drive_file_id) === 'DocVault/Asha/Identity/Passport (Front) - scan.pdf', pathOf(files, scanRow.drive_file_id))
check('the file opens (straight from Drive)', (await (await A.openFile(scanRow)).text()) === '%PDF passport')
check('saved in the data file in Drive', (await A2.apply(() => A2.data.documents.length)) === 1 && A2.data.files.length === 1)

console.log('\nTwo users never see each other')
const B = storeFor(() => keyB)
check('Bhavesh gets his own, empty DocVault', (await B.open()) === true && B.data.documents.length === 0 && B.data.members.length === 0)
const bDrive = new Drive(G, () => keyB)
await rejects('Bhavesh’s key cannot open Asha’s file', bDrive.download(scanRow.drive_file_id), /no longer in your Google Drive/)
check('…cannot see Asha’s file at all', (await bDrive.meta(scanRow.drive_file_id)) === null)
await rejects('…cannot delete it', bDrive.trash(scanRow.drive_file_id).then(async () => {
  if ((await tree()).find((f) => f.id === scanRow.drive_file_id).trashed) throw new Error('trashed!')
  throw new Error('kept')
}), /kept/)
check('…cannot find Asha’s data file', (await bDrive.findMarked('data')).id !== data.id)
files = await tree()
check('each account has exactly one DocVault folder', files.filter((f) => f.name === 'DocVault' && f.account === 'asha@example.com').length === 1 && files.filter((f) => f.name === 'DocVault' && f.account === 'bhavesh@example.com').length === 1)

console.log('\nTwo devices of the same user')
await A.apply((d) => R.saveMember(d, null, { name: 'Mom', relation: 'mother' }))
await A2.apply((d) => R.saveMember(d, null, { name: 'Dad', relation: 'father' }))
const fresh = storeFor(() => keyA)
await fresh.open()
check('a change from each device: both kept (nothing overwritten)', ['Asha', 'Mom', 'Dad'].every((n) => fresh.data.members.some((m) => m.name === n)), fresh.data.members.map((m) => m.name).join(','))
await A.apply((d) => R.saveMember(d, null, { name: 'Dada', relation: 'grandfather' }))
await A2.apply(() => null)
check('the other device picks up the newest data on its next save', A2.data.members.some((m) => m.name === 'Dada'))

console.log('\nMoving, removing, deleting')
const mom = A.data.members.find((m) => m.name === 'Mom').id
await A.apply((d) => R.updateDocument(d, pass, { ...base, member_id: mom, category_id: idCat, title: 'Old passport', doc_number: 'K7654321' }))
const t = await A.tidy(pass)
files = await tree()
check('after moving the document to Mom, its file follows in Drive', t.moved === 1 && pathOf(files, scanRow.drive_file_id) === 'DocVault/Mom/Identity/Old passport (Front) - scan.pdf', pathOf(files, scanRow.drive_file_id))
await A.uploadFile(pass, new File(['back'], 'back.jpg', { type: 'image/jpeg' }), 'Back')
const back = A.data.files.find((f) => f.file_name === 'back.jpg')
check('removing a file', (await A.removeFile(back.id)) === null && !A.data.files.some((f) => f.id === back.id))
check('…puts it in the Drive bin', (await tree()).find((f) => f.id === back.drive_file_id).trashed === true)
const keepDoc = await A.apply((d) => R.createDocument(d, { ...base, member_id: asha, category_id: idCat, title: 'PAN' }))
await A.uploadFile(keepDoc, new File(['pan'], 'pan.pdf', { type: 'application/pdf' }), null)
const panFile = A.data.files.find((f) => f.file_name === 'pan.pdf')
await A.deleteDocument(keepDoc, false)
check('deleting a document can keep its files in Drive', (await tree()).find((f) => f.id === panFile.drive_file_id).trashed === false)
await A.deleteDocument(pass, true)
check('…or move them to the bin', (await tree()).find((f) => f.id === scanRow.drive_file_id).trashed === true && !A.data.documents.some((d) => d.id === pass))

console.log('\nGoogle’s key and a removed data file')
await fetch(`${G}/expire-keys`)
await rejects('an expired Google key asks to continue with Google', A.apply((d) => R.saveMember(d, null, { name: 'X' })), /Google needs you to confirm again/)
check('…as its own kind of error', await A.apply(() => null).then(() => false, (e) => e instanceof NeedGoogle))
keyA = await keyFor('asha@example.com')
check('with a new key it works again', (await A.apply((d) => d.members.length)) >= 4)
const adrive = new Drive(G, () => keyA)
await adrive.trash(data.id)
await rejects('data file deleted in Drive: clear message, nothing overwritten', A.apply((d) => R.saveMember(d, null, { name: 'Y' })), /restore it from the Drive bin/)
await fetch(`${G}/tree`)
const dataRow = (await tree()).find((f) => f.id === data.id)
check('…the file is untouched in the bin', dataRow.trashed === true)

console.log('\nImport from Drive: the user’s own files, picked by the user')
const userFile = async (account, name, sharedBy) =>
  (await (await fetch(`${G}/user-file`, { method: 'POST', body: JSON.stringify({ account, name, mimeType: 'image/jpeg', data: Buffer.from(`jpeg ${name}`).toString('base64'), sharedBy }) })).json()).id
let keyC = await keyFor('chitra@example.com')
const C = storeFor(() => keyC)
await C.open()
const chitra = await C.apply((d) => R.saveMember(d, null, { name: 'Chitra', relation: 'self' }))
const front = await userFile('chitra@example.com', 'IMG_0001.jpg')
const backId = await userFile('chitra@example.com', 'IMG_0002.jpg')
const shared = await userFile('chitra@example.com', 'rc-from-dad.jpg', 'dad@example.com')
const ident = C.data.categories.find((c) => c.name === 'Identity').id
const aadhaarType = C.data.types.find((t) => t.name === 'Aadhaar').id
const plan = (files, extra = {}) => ({ doc: { ...base, member_id: chitra, category_id: ident, type_id: aadhaarType, title: 'Aadhaar', doc_number: 'XXXX XXXX 9012', ...extra }, files })
const notPicked = await C.importDocument(plan([{ driveId: front, name: 'IMG_0001.jpg', label: 'Front' }]))
check('a file the user did not pick cannot be reached (drive.file)', notPicked.missing.length === 1 && notPicked.documentId === null)
const grant = (key, ids) => fetch(`${G}/picker-grant`, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify({ ids }) })
await grant(keyC, [front, backId, shared])
await rejects('details checked before any file moves (no name)', C.importDocument(plan([{ driveId: front, name: 'IMG_0001.jpg', label: 'Front' }], { title: ' ' })), /Give the document a name/)
check('…and the file did not move', pathOf(await tree(), front) === 'My Drive/IMG_0001.jpg')
const done = await C.importDocument(plan([
  { driveId: front, name: 'IMG_0001.jpg', label: 'Front' },
  { driveId: backId, name: 'IMG_0002.jpg', label: 'Back' },
]))
files = await tree()
check('picked files are moved (not copied)', done.moved === 2 && done.copied === 0 && files.filter((f) => f.account === 'chitra@example.com' && f.name.includes('IMG_0001')).length === 1)
check('…and renamed into DocVault/Chitra/Identity', pathOf(files, front) === 'DocVault/Chitra/Identity/Aadhaar (Front) - IMG_0001.jpg' && pathOf(files, backId) === 'DocVault/Chitra/Identity/Aadhaar (Back) - IMG_0002.jpg', `${pathOf(files, front)} | ${pathOf(files, backId)}`)
const imported = C.data.documents.find((d) => d.id === done.documentId)
check('one document with both files, labelled Front and Back', imported?.title === 'Aadhaar' && C.data.files.filter((f) => f.document_id === done.documentId).map((f) => f.label).sort().join() === 'Back,Front')
check('only the last 4 Aadhaar digits are saved', imported?.doc_number === 'XXXX XXXX 9012')
const again = await C.importDocument(plan([{ driveId: front, name: 'IMG_0001.jpg', label: 'Front' }]))
check('importing the same file again is skipped ("already in DocVault")', again.already.length === 1 && again.documentId === null && C.data.documents.filter((d) => d.title === 'Aadhaar').length === 1)
const vehicle = C.data.categories.find((c) => c.name === 'Vehicle').id
const rcDone = await C.importDocument({ doc: { ...base, member_id: null, category_id: vehicle, type_id: null, title: 'RC MH20AB1234' }, files: [{ driveId: shared, name: 'rc-from-dad.jpg', label: null }] })
files = await tree()
const copy = C.data.files.find((f) => f.document_id === rcDone.documentId)
check('a file someone else owns is copied, not moved', rcDone.copied === 1 && rcDone.moved === 0 && copy.drive_file_id !== shared)
check('…the copy is in DocVault/Family/Vehicle, the original stays where it was', pathOf(files, copy.drive_file_id) === 'DocVault/Family/Vehicle/RC MH20AB1234 - rc-from-dad.jpg' && pathOf(files, shared) === 'My Drive/rc-from-dad.jpg')
keyB = await keyFor('bhavesh@example.com')
check('another account’s key cannot reach the picked files', (await new Drive(G, () => keyB).picked(front)) === null)

console.log('\nImport: a whole picked folder, and files from the phone')
const folderFile = async (name, folder) =>
  (await (await fetch(`${G}/user-file`, { method: 'POST', body: JSON.stringify({ account: 'chitra@example.com', name, mimeType: name.endsWith('.pdf') ? 'application/pdf' : name.endsWith('.txt') ? 'text/plain' : 'image/jpeg', data: Buffer.from(name).toString('base64'), folder }) })).json()).id
const inA = await folderFile('policy.pdf', 'Scans')
await folderFile('pan.jpg', 'Scans')
await folderFile('notes.txt', 'Scans')
const scans = (await tree()).find((f) => f.account === 'chitra@example.com' && f.name === 'Scans').id
check('before it is picked, nothing inside the folder can be seen', (await C.filesInFolder(scans)).length === 0)
await grant(keyC, [scans])
const inside = await C.filesInFolder(scans)
check('a picked folder: its photos and PDFs are listed (not other files)', inside.map((f) => f.name).sort().join() === 'pan.jpg,policy.pdf', inside.map((f) => f.name).join())
const viaFolder = await C.importDocument({ doc: { ...base, member_id: chitra, category_id: C.data.categories.find((c) => c.name === 'Insurance').id, type_id: null, title: 'Health policy' }, files: [{ driveId: inA, name: 'policy.pdf', label: null }] })
check('a file from a picked folder is moved like a picked file', viaFolder.moved === 1 && pathOf(await tree(), inA) === 'DocVault/Chitra/Insurance/Health policy - policy.pdf')
const phone = new File(['%PDF phone scan'], 'Scan 12-03.pdf', { type: 'application/pdf' })
const fromPhone = await C.importDocument({ doc: { ...base, member_id: chitra, category_id: ident, type_id: null, title: 'Voter ID' }, files: [{ driveId: 'local-1', name: 'Scan 12-03.pdf', label: 'Front', file: phone }] })
files = await tree()
const up = C.data.files.find((f) => f.document_id === fromPhone.documentId)
check('a file from the phone is uploaded into DocVault/Chitra/Identity with the new name', fromPhone.uploaded === 1 && pathOf(files, up.drive_file_id) === 'DocVault/Chitra/Identity/Voter ID (Front) - Scan 12-03.pdf', up && pathOf(files, up.drive_file_id))

console.log('\nDelete everything (Delete my account)')
keyB = await keyFor('bhavesh@example.com')
const B2 = storeFor(() => keyB)
await B2.open()
await B2.trashEverything()
check('Bhavesh’s DocVault folder goes to his Drive bin', (await tree()).find((f) => f.name === 'DocVault' && f.account === 'bhavesh@example.com').trashed === true && B2.data === null)
check('Asha’s DocVault is untouched', (await tree()).find((f) => f.name === 'DocVault' && f.account === 'asha@example.com').trashed === false)

console.log('\nNothing reaches DocVault’s server')
check('no request from the store went to the server', local.seen.length === 0, JSON.stringify(local.seen).slice(0, 200))

await local.close()
console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
