// Import from Drive: the guessing rules on sample texts (as OCR gives them). Run: node tests/import.test.ts
import { buildRows, datesIn, guessDocument, guessPerson, maskAadhaar, nameScore, splitRow, type ReadFile } from '../src/import/guess.ts'
import { emptyVault, saveMember } from '../src/store/rules.ts'

let passed = 0
let failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++
  else failed++
  console.log(`  ${ok ? '✓' : '✗'} ${name}${ok || detail === undefined ? '' : `  → ${JSON.stringify(detail)}`}`)
}
const g = (text: string) => guessDocument(text)!

console.log('Identity')
const pan = g(`आयकर विभाग INCOME TAX DEPARTMENT  भारत सरकार GOVT. OF INDIA
Permanent Account Number Card
ABCPJ1234K
नाम / Name
RONIT JADHAV
पिता का नाम / Father's Name
SANJAY JADHAV
जन्म की तारीख / Date of Birth
14/08/1995`)
check('PAN card', pan.type === 'PAN' && pan.category === 'Identity' && pan.doc_number === 'ABCPJ1234K' && pan.title === 'PAN card', pan)
check('PAN: a birth date is not an issue or expiry date', pan.issue_date === null && pan.expiry_date === null, pan)

const aadhaarFront = g(`भारत सरकार Government of India
Ronit Sanjay Jadhav
जन्म तिथि/DOB: 14/08/1995
पुरुष/ MALE
1234 5678 9012
VID : 9134 5678 9012 3456
मेरा आधार, मेरी पहचान`)
check('Aadhaar front', aadhaarFront.type === 'Aadhaar' && aadhaarFront.side === 'Front', aadhaarFront)
check('Aadhaar: only the last 4 digits are kept', aadhaarFront.doc_number === 'XXXX XXXX 9012', aadhaarFront.doc_number)
check('Aadhaar: the 16-digit VID is not taken as the number', !String(aadhaarFront.doc_number).includes('3456'))

const aadhaarBack = g(`Unique Identification Authority of India
पत्ता: S/O Sanjay Jadhav, Flat 4, Shivaji Nagar, Aurangabad, Maharashtra 431001
Address: S/O Sanjay Jadhav, Flat 4, Shivaji Nagar
1234 5678 9012
help@uidai.gov.in www.uidai.gov.in`)
check('Aadhaar back (address side)', aadhaarBack.type === 'Aadhaar' && aadhaarBack.side === 'Back' && aadhaarBack.doc_number === 'XXXX XXXX 9012', aadhaarBack)
check('maskAadhaar keeps 4 digits', maskAadhaar('9876 5432 1098') === 'XXXX XXXX 1098')

const passport = g(`REPUBLIC OF INDIA  भारत गणराज्य
PASSPORT  पासपोर्ट
Type P  Country Code IND  Passport No. Z1234567
Surname JADHAV  Given Name(s) RONIT SANJAY
Date of Birth 14/08/1995
Place of Issue PUNE
Date of Issue 20/01/2017   Date of Expiry 19/01/2027
P<INDJADHAV<<RONIT<SANJAY<<<<<<<<<<<<<<<<<<<
Z1234567<4IND9508147M2701198<<<<<<<<<<<<<<<6`)
check('Passport', passport.type === 'Passport' && passport.doc_number === 'Z1234567' && passport.side === 'Front', passport)
check('Passport dates (issue / expiry, birth date ignored)', passport.issue_date === '2017-01-20' && passport.expiry_date === '2027-01-19', passport)
const passportMrzOnly = g(`P<INDJADHAV<<RONIT<<<<<<<<<<
Z1234567<4IND9508147M2701198<<<<<<<<<<<<<<<6`)
check('Passport expiry from the machine-readable line', passportMrzOnly.expiry_date === '2027-01-19', passportMrzOnly)

const dl = g(`Union of India  Maharashtra State Motor Driving Licence
DL No. MH20 20150012345
Issue Date : 05-03-2015   Validity (NT) : 04-03-2035
Name : RONIT JADHAV   DOB : 14-08-1995
Transport Department, Government of Maharashtra`)
check('Driving Licence', dl.type === 'Driving Licence' && dl.doc_number === 'MH20 20150012345', dl)
check('Driving Licence dates', dl.issue_date === '2015-03-05' && dl.expiry_date === '2035-03-04', dl)

const voter = g(`ELECTION COMMISSION OF INDIA  IDENTITY CARD
ABC1234567
Elector's Name : Ronit Jadhav`)
check('Voter ID', voter.type === 'Voter ID' && voter.doc_number === 'ABC1234567', voter)

console.log('Vehicle and insurance')
const rc = g(`Transport Department Govt of Maharashtra
REGISTRATION CERTIFICATE
Regn. No. MH 20 AB 1234   Date of Regn. 10-02-2019
Regn. Validity 09-02-2034
Chassis No. MA3EYD32S00123456  Engine No. K12MN1234567
Owner Name RONIT JADHAV`)
check('RC with vehicle number in the title', rc.type === 'RC' && rc.title === 'RC MH20AB1234' && rc.doc_number === 'MH20AB1234', rc)
check('RC is not taken for a driving licence', rc.type !== 'Driving Licence')
check('RC valid till', rc.expiry_date === '2034-02-09', rc)

const puc = g(`POLLUTION UNDER CONTROL CERTIFICATE
Certificate SL. No. : MH0200123456
Vehicle No. MH20AB1234   Date : 01-06-2026   Valid Upto : 30-11-2026`)
check('PUC', puc.type === 'PUC' && puc.category === 'Vehicle' && puc.expiry_date === '2026-11-30' && puc.title === 'PUC MH20AB1234', puc)

const motor = g(`ICICI Lombard  Private Car Package Policy
Policy No: 3001/123456789/00/000
Registration No. MH-20-AB-1234  Engine No K12MN1234567 Chassis No MA3EYD32S00123456
Period of Insurance: From 15/03/2026 to 14/03/2027 midnight`)
check('Vehicle insurance (not RC, though it has chassis / engine)', motor.type === 'Vehicle insurance' && motor.category === 'Insurance', motor)
check('Vehicle insurance number and period', motor.doc_number === '3001/123456789/00/000' && motor.issue_date === '2026-03-15' && motor.expiry_date === '2027-03-14', motor)

const health = g(`Star Health and Allied Insurance Co. Ltd.
Family Health Optima Insurance Plan  POLICY SCHEDULE
Policy Number : P/211100/01/2026/000123
Policy Start Date 01/04/2026  Policy End Date 31/03/2027
Insured persons: Ronit Jadhav, Sunita Jadhav`)
check('Health insurance', health.type === 'Health insurance' && health.doc_number === 'P/211100/01/2026/000123' && health.expiry_date === '2027-03-31', health)
check('Policy number with slashes is not read as a date', !datesIn('P/211100/01/2026/000123').length)

const lic = g(`LIFE INSURANCE CORPORATION OF INDIA
Jeevan Anand  Policy No. 987654321  Sum Assured Rs. 5,00,000
Date of Commencement 28/03/2010  Date of Maturity 28/03/2035`)
check('Life insurance', lic.type === 'Life insurance' && lic.doc_number === '987654321', lic)

console.log('Education, property, money, medical')
check('10th marksheet', g('MAHARASHTRA STATE BOARD OF SECONDARY AND HIGHER SECONDARY EDUCATION  SECONDARY SCHOOL CERTIFICATE EXAMINATION MARCH 2011 STATEMENT OF MARKS').type === '10th marksheet')
check('12th marksheet', g('HIGHER SECONDARY CERTIFICATE EXAMINATION FEBRUARY 2013 STATEMENT OF MARKS').type === '12th marksheet')
check('Degree certificate', g('Dr. Babasaheb Ambedkar Marathwada University  The degree of Bachelor of Commerce has been conferred upon').type === 'Degree certificate')
const deed = g('SALE DEED  This deed of sale is made at Aurangabad on 02/04/2015 between ...')
check('Sale deed is a family document', deed.type === 'Sale deed' && deed.category === 'Property' && deed.family, deed)
check('Electricity bill', g('MSEDCL Maharashtra State Electricity Distribution  Consumer No 490012345678 Units consumed 212').type === 'Electricity bill')
check('Rent agreement', g('LEAVE AND LICENSE AGREEMENT between the Licensor and the Licensee for 11 months').type === 'Rent agreement')
check('Form 16 (not PAN)', g('FORM NO. 16  Certificate under section 203 of the Income-tax Act  PAN of the Employee ABCPJ1234K').type === 'Form 16')
check('ITR (not PAN)', g('INDIAN INCOME TAX RETURN ACKNOWLEDGEMENT  ITR-V  Income Tax Department  PAN ABCPJ1234K  Acknowledgement Number 123456789012345').type === 'ITR')
check('Fixed deposit', g('STATE BANK OF INDIA  FIXED DEPOSIT ADVICE  Deposit amount 2,00,000  Maturity Date 01/12/2027').type === 'FD receipt')
check('Medical report', g('CITY PATHOLOGY LABORATORY  Haemoglobin 13.2 g/dL  Reference Range 13-17').type === 'Reports')
check('Warranty card', g('WARRANTY CARD  Samsung  Date of purchase 12/05/2026').type === 'Warranty card')
const unknown = g('Lorem ipsum dolor sit amet, a page with nothing known on it')
check('Unknown text → Other', unknown.type === 'Other' && unknown.category === 'Other', unknown)
check('Too little text → nothing', guessDocument('  ab  ') === null)
check('Dates: 12 Mar 2031 and 12-03-31', datesIn('12 Mar 2031 and 12-03-31').map((d) => d.iso).join() === '2031-03-12,2031-03-12')

console.log('Whose document')
const v = emptyVault()
const ronit = saveMember(v, null, { name: 'Ronit Jadhav', relation: 'self' })
const mom = saveMember(v, null, { name: 'Sunita Jadhav', relation: 'mother' })
const dad = saveMember(v, null, { name: 'Dad', relation: 'father' })
check('the full name found → that person, sure', JSON.stringify(guessPerson('Name RONIT JADHAV', v.members)) === JSON.stringify({ id: ronit, sure: true }))
check('a small OCR slip still matches (RONlT → RONIT? no; JADHAW → JADHAV)', nameScore('RONIT JADHAW', 'Ronit Jadhav') >= 0.9)
check('only the surname shared by two people → not sure', guessPerson('Name: JADHAV', v.members).sure === false)
check('"Dad" is never found in a document → no person', guessPerson('Name: SANJAY JADHAV', [{ id: dad, name: 'Dad' }]).id === null)
check('two names on one page (insurance) → the better match, not sure', (() => {
  const p = guessPerson('Insured persons: Ronit Jadhav, Sunita Jadhav', v.members)
  return p.sure === false && (p.id === ronit || p.id === mom)
})())

console.log('Check list rows')
const file = (name: string, text: string, unreadable: string | null = null): ReadFile => ({ driveId: `d-${name}`, name, mime: 'image/jpeg', size: 1000, text, unreadable, preview: null })
const rows = buildRows(v, [
  file('aadhaar-front.jpg', 'Government of India  Ronit Jadhav  DOB: 14/08/1995  MALE  1234 5678 9012  आधार'),
  file('pan.jpg', 'INCOME TAX DEPARTMENT  Permanent Account Number  ABCPJ1234K  RONIT JADHAV'),
  file('aadhaar-back.jpg', 'Unique Identification Authority of India  Address: S/O Sanjay Jadhav, Aurangabad  1234 5678 9012'),
  file('blurry.jpg', '', 'This photo could not be read.'),
  file('deed.pdf', 'SALE DEED  made at Aurangabad'),
  file('mom-aadhaar.jpg', 'Government of India  Sunita Jadhav  DOB: 01/01/1965  FEMALE  9876 5432 1098  आधार'),
])
check('front + back of the same Aadhaar are joined (5 rows from 6 files)', rows.length === 5, rows.map((r) => r.files.map((f) => f.name)))
const ad = rows.find((r) => r.files.length === 2)!
check('joined files are labelled Front / Back', ad && ad.files[0].name === 'aadhaar-front.jpg' && ad.files[0].label === 'Front' && ad.files[1].label === 'Back', ad?.files.map((f) => [f.name, f.label]))
check('joined Aadhaar is Ronit’s and sure', ad.member_id === ronit && ad.confidence === 'sure', ad)
check('another person’s Aadhaar is not joined to it', rows.some((r) => r.files[0].name === 'mom-aadhaar.jpg' && r.files.length === 1 && r.member_id === mom))
const pr = rows.find((r) => r.files[0].name === 'pan.jpg')!
check('PAN row: Identity / PAN in the user’s own lists', v.categories.find((c) => c.id === pr.category_id)?.name === 'Identity' && v.types.find((t) => t.id === pr.type_id)?.name === 'PAN', pr)
const bl = rows.find((r) => r.files[0].name === 'blurry.jpg')!
check('unreadable file: still a row, "Couldn’t read", category Other, title from the file name', bl.confidence === 'none' && bl.title === 'blurry' && v.categories.find((c) => c.id === bl.category_id)?.name === 'Other' && bl.notes[0] === 'This photo could not be read.', bl)
const dr = rows.find((r) => r.files[0].name === 'deed.pdf')!
check('sale deed: Family (no person), sure', dr.member_id === null && dr.confidence === 'sure', dr)
check('split gives one row per file again', splitRow(ad).length === 2 && splitRow(ad).every((r) => r.files.length === 1 && r.files[0].label === null))
check('a renamed type is still found; a deleted one leaves the category only', (() => {
  const w = emptyVault()
  w.types = w.types.filter((t) => t.name !== 'PAN')
  const r = buildRows(w, [file('p.jpg', 'Permanent Account Number ABCPJ1234K')])[0]
  return w.categories.find((c) => c.id === r.category_id)?.name === 'Identity' && r.type_id === null
})())

console.log(`\n${passed} passed, ${failed} failed`)
if (failed) process.exit(1)
