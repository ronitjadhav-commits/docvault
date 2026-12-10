// Tests the DocVault rules that run in the user's browser (src/store/rules.ts). Run with:  npm run test:rules
import * as R from '../src/store/rules.ts'

let passed = 0
let failed = 0
function check(name: string, ok: boolean, detail = '') {
  if (ok) {
    passed++
    console.log(`  ✓ ${name}`)
  } else {
    failed++
    console.log(`  ✗ ${name}${detail ? `\n      ${detail}` : ''}`)
  }
}
function throws(name: string, fn: () => unknown, pattern: RegExp) {
  try {
    fn()
    check(name, false, 'expected an error')
  } catch (e) {
    check(name, pattern.test((e as Error).message), (e as Error).message)
  }
}
const TODAY = '2026-12-10'
const day = (n: number) => new Date(Date.parse(`${TODAY}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const base = { type_id: null, doc_number: null, issue_date: null, expiry_date: null, issued_by: null, amount: null, notes: null }

console.log('\nA new DocVault')
const v = R.emptyVault()
check('9 categories, 41 types', v.categories.length === 9 && v.types.length === 41)
check('Passport has an expiry, Aadhaar not', v.types.find((t) => t.name === 'Passport')!.has_expiry && !v.types.find((t) => t.name === 'Aadhaar')!.has_expiry)
check('no family members yet', v.members.length === 0)
check('round trip through the data file', R.parseVault(JSON.stringify(v)).types.length === 41)
throws('a file that is not DocVault data is refused', () => R.parseVault('{"hello":1}'), /not in the expected format/)
throws('a broken file is refused', () => R.parseVault('{oops'), /could not be read/)
check('today in India', /^\d{4}-\d{2}-\d{2}$/.test(R.todayIST()) && R.todayIST(new Date('2026-12-10T20:00:00Z')) === '2026-12-11')

console.log('\nFamily members')
const ronit = R.saveMember(v, null, { name: ' Ronit ', relation: 'self' })
const mom = R.saveMember(v, null, { name: 'Mom', relation: 'mother' })
check('added, name trimmed', v.members.find((m) => m.id === ronit)!.name === 'Ronit')
throws('names are unique', () => R.saveMember(v, null, { name: 'ronit' }), /already exists/)
throws('a name is needed', () => R.saveMember(v, null, { name: ' ' }), /Enter the name/)
throws('relation from the list', () => R.saveMember(v, null, { name: 'Dog', relation: 'pet' as never }), /relation/)
throws('date of birth must be a real date', () => R.saveMember(v, null, { name: 'X', date_of_birth: '2026-02-30' }), /DD-MM-YYYY/)
const ids = (t: string) => v.categories.find((c) => c.name === t)!.id
const type = (t: string) => v.types.find((x) => x.name === t)!.id

console.log('\nDocuments')
const passport = R.createDocument(v, { ...base, member_id: ronit, category_id: ids('Identity'), type_id: type('Passport'), title: ' Passport ', doc_number: 'Z1234567', issue_date: '2017-01-20', expiry_date: day(25) })
const lic = R.createDocument(v, { ...base, member_id: mom, category_id: ids('Insurance'), type_id: type('Life insurance'), title: 'LIC', expiry_date: day(-4), amount: 24800 })
const deed = R.createDocument(v, { ...base, member_id: null, category_id: ids('Property'), title: 'Flat sale deed' })
R.createDocument(v, { ...base, member_id: ronit, category_id: ids('Vehicle'), type_id: type('PUC'), title: 'PUC', expiry_date: day(200) })
const list = R.documentList(v, TODAY)
const lp = list.find((d) => d.id === passport)!
check('list: names, days left', lp.title === 'Passport' && lp.member_name === 'Ronit' && lp.category_name === 'Identity' && lp.type_name === 'Passport' && lp.days_left === 25)
check('Family document has no person', list.find((d) => d.id === deed)!.member_name === null)
check('expiring in 30 days: LIC (expired), then Passport', R.expiring(v, 30, TODAY).map((d) => d.title).join(',') === 'LIC,Passport')
throws('type must belong to the category', () => R.createDocument(v, { ...base, member_id: ronit, category_id: ids('Medical'), type_id: type('Passport'), title: 'x' }), /does not belong/)
throws('expiry not before issue', () => R.createDocument(v, { ...base, member_id: ronit, category_id: ids('Identity'), title: 'x', issue_date: '2020-01-01', expiry_date: '2019-01-01' }), /cannot be before/)
throws('a name is needed', () => R.createDocument(v, { ...base, member_id: ronit, category_id: ids('Identity'), title: '' }), /Give the document a name/)
throws('no negative amounts', () => R.createDocument(v, { ...base, member_id: ronit, category_id: ids('Identity'), title: 'x', amount: -1 }), /negative/)
throws('the person must exist', () => R.createDocument(v, { ...base, member_id: 'nobody', category_id: ids('Identity'), title: 'x' }), /not found/)

R.updateDocument(v, passport, { ...base, member_id: ronit, category_id: ids('Identity'), type_id: type('Passport'), title: 'Passport', doc_number: 'Z7654321', issue_date: '2017-01-20', expiry_date: '2034-01-09', issued_by: 'Passport Office Pune' })
const h = R.historyFor(v, passport)[0]
check('history describes the change', /^Document "Passport" of Ronit changed: number changed; expiry .* → 09-01-2034; issued by "" → "Passport Office Pune"$/.test(h.summary), h.summary)
check('history never holds a number', !v.history.some((x) => /Z1234567|Z7654321/.test(x.summary)))

console.log('\nRenew')
const renewed = R.renewDocument(v, lic, { title: 'LIC', doc_number: 'POL-2', issue_date: TODAY, expiry_date: day(365), issued_by: 'LIC', amount: 26000, notes: null })
const nl = v.documents.find((d) => d.id === renewed)!
check('new current copy, same person / category / type', nl.status === 'current' && nl.member_id === mom && nl.category_id === ids('Insurance') && nl.type_id === type('Life insurance') && nl.renewed_from === lic)
check('earlier copy becomes Old copy', v.documents.find((d) => d.id === lic)!.status === 'old')
check('history: renewed, valid till', R.historyFor(v, renewed).some((x) => x.action === 'renewed' && /valid till/.test(x.summary)))
check('old copies leave the expiring list', !R.expiring(v, 30, TODAY).some((d) => d.id === lic))
throws('an old copy cannot be renewed', () => R.renewDocument(v, lic, { ...base, title: 'LIC' }), /Only the current copy/)

console.log('\nFiles and Drive places')
const f1 = R.addFile(v, { document_id: passport, label: 'Front', file_name: 'scan.pdf', drive_file_id: 'g1', url: null, mime_type: 'application/pdf', size_bytes: 10 })
check('file added; counted', R.documentList(v, TODAY).find((d) => d.id === passport)!.file_count === 1 && !!f1)
throws('a link must be https', () => R.addFile(v, { document_id: passport, label: null, file_name: 'x', drive_file_id: null, url: 'http://x', mime_type: null, size_bytes: null }), /https/)
throws('either Drive or a link', () => R.addFile(v, { document_id: passport, label: null, file_name: 'x', drive_file_id: null, url: null, mime_type: null, size_bytes: null }), /either/)
const place = R.placeFor(v, passport, 'Front', 'scan.pdf')
check('Drive place: Ronit/Identity, "Passport (Front) - scan.pdf"', place.path.join('/') === 'Ronit/Identity' && place.name === 'Passport (Front) - scan.pdf', JSON.stringify(place))
check('Family place', R.placeFor(v, deed, null, 'd.pdf').path.join('/') === 'Family/Property')

console.log('\nDeleting')
throws('a person with documents cannot be deleted', () => R.deleteMember(v, mom), /Hide them instead/)
throws('a category with documents cannot be deleted', () => R.deleteCategory(v, ids('Identity')), /Hide it instead/)
throws('a type in use cannot be deleted', () => R.deleteType(v, type('Passport')), /Hide it instead/)
const gone = R.deleteDocument(v, passport)
check('deleting a document gives back its Drive files and removes the rows', gone.join() === 'g1' && !v.files.some((f) => f.document_id === passport))
check('history: one deleted line', R.historyFor(v, passport)[0].summary === 'Document "Passport" of Ronit deleted')
R.deleteDocument(v, lic)
check('the renewed copy no longer points at a deleted one', v.documents.find((d) => d.id === renewed)!.renewed_from === null)
const temp = R.saveMember(v, null, { name: 'Temp' })
R.deleteMember(v, temp)
check('a person without documents can be deleted', !v.members.some((m) => m.id === temp))
R.saveMember(v, mom, { is_active: false })
check('hiding a person is written in history', v.history[0].summary === 'Family member "Mom" hidden')

console.log('\nLists')
const t = R.saveType(v, null, { category_id: ids('Identity'), name: 'Ration card', has_expiry: false })
throws('type names unique within the category', () => R.saveType(v, null, { category_id: ids('Identity'), name: 'ration CARD' }), /already has/)
R.reorder(v, 'types', [t])
check('order saved', v.types.find((x) => x.id === t)!.sort_order === 10)
const c = R.saveCategory(v, null, { name: 'Pets', icon: 'paw-print' })
R.deleteCategory(v, c)
check('an empty category can be deleted', !v.categories.some((x) => x.id === c))

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
