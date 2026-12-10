# DocVault: Import from Drive (design)

Status: **approved and built (10-12-2026)**; owner's choices: Aadhaar last 4 digits, 50 files a round, front + back joined.
Live once the picker key is added (section 5). Code: `src/import/`; tests: `tests/import.test.ts`, `tests/store.test.mjs`.

Decisions already made (10-12-2026): the user **picks** the files (Google's file picker, no whole-Drive scan); the
files are read **on the user's own device**; a **check list** comes before anything changes; the original file is
**moved and renamed** (not copied). Built after the GitHub step (done).

## 1. What the user sees

1. **Where it starts**
   - Right after "Connect your Google Drive" (first time): *"Already have documents in this Drive? Import them."*
   - Settings → Google Drive → **Import from Drive**, any time later.
2. **Pick.** Google's own file picker opens (photos, PDFs). The user ticks files, or opens a folder and selects all.
   At most **50 files** per round (more: run it again).
3. **Read.** A progress bar: "Reading 7 of 23…". Each file is read on the phone or computer, one at a time:
   - PDF with text inside: the text is taken directly (fast).
   - Photo or scanned PDF: text recognition (OCR) on the device. About 2–5 seconds a page on a phone.
   - A file that can't be read (HEIC on some phones, Word files, very blurry photos) still gets a line; the user fills
     it in.
4. **Check list.** One line per document, already filled in:

   | Preview | Person | Category / type | Title | Number | Dates | File label |
   |---|---|---|---|---|---|---|
   | thumbnail | Abhishek ▾ | Identity / PAN ▾ | PAN card | XXXX234F 👁 | — | Front |
   | thumbnail | Mom ▾ | Vehicle / RC ▾ | RC MH12AB1234 | 👁 | expires 12-03-2031 | — |

   - A badge per line: **Sure** (green) / **Please check** (amber) / **Couldn't read** (grey).
   - Two files that look like the same document (same person, same type, same number, e.g. Aadhaar front + back)
     are **joined into one document** with labels Front / Back; the user can split them.
   - **Skip** on any line: that file is left exactly where it is.
   - A person who is not in the family list yet: "Add as new person" right in the list.
5. **Import.** For each line: the document is created, and its file is **renamed and moved** to
   `DocVault/<Person>/<Category>/<Title> (<label>) - <original name>`, the same place an upload goes today.
   At the end: "22 imported, 1 skipped".

## 2. How the guessing works (all on the device)

- **Type** by key words, for example:

  | Words found | Guess |
  |---|---|
  | "Income Tax Department", "Permanent Account Number", pattern ABCDE1234F | PAN |
  | "Unique Identification Authority", "Aadhaar", 12 digits in 4-4-4 | Aadhaar |
  | "Republic of India", "Passport", P< line | Passport (+ expiry) |
  | "Driving Licence", "Transport Department", MH12 2015… | Driving Licence (+ valid till) |
  | "Election Commission", "Elector" | Voter ID |
  | "Registration Certificate", "Chassis", "Engine No" | RC (+ valid upto) |
  | "Pollution Under Control" | PUC |
  | "Policy", "Insured", "Sum Insured", "Premium" + health / motor / life words | the matching insurance |
  | "Secondary School Certificate", "Board", "Statement of Marks" | 10th / 12th marksheet |
  | "Form 16", "ITR-V", "Acknowledgement" | Form 16 / ITR |
  | anything else | Other (user chooses) |

- **Person**: the names of the people already in DocVault are looked for in the text (spelling-tolerant). One match →
  that person; none or several → "Please check".
- **Number and dates**: the usual patterns for each type; dates read as DD-MM-YYYY (Indian order).
- **Title**: the type name, plus a short number hint for vehicles (e.g. "RC MH12AB1234").
- Nothing of this leaves the device: the reading software is part of DocVault's own website, loaded only when Import
  opens. No AI company, no server.

## 3. Privacy and safety

- Google permission stays **"drive.file"**: DocVault sees only the files the user picked, never the rest of the Drive.
- Google's picker needs a **public "API key"** (restricted to the DocVault website and the Picker only). It is not a
  secret; it goes in `.env.production` like the client id.
- The browser rules (`public/_headers`) allow Google's picker window (`apis.google.com`, `docs.google.com`) and the
  on-device reader (`'wasm-unsafe-eval'`, workers from DocVault itself). Still no outside scripts besides Google's.
- **Aadhaar**: by default only the **last 4 digits** are kept (XXXX XXXX 1234), as UIDAI advises; the user can choose
  to keep the full number.
- Files that someone else owns (shared with the user) can't be moved: they are **copied** into DocVault instead, and
  the list says so.
- If a move fails halfway (internet lost), the documents already done stay done; running Import again shows only the
  files not yet imported.

## 4. What changes in the code

- New: `src/import/` (picker, reader, rules for guessing, check list page); a "pending" area in the data file is not
  needed (nothing is saved until Import is pressed).
- Changed: Connect screen (import offer), Settings → Google Drive (button), `public/_headers`, `.env.production`
  (picker key), `src/store/drive.ts` (copy a file; move a file the user picked).
- **No server or database change.**
- New packages: `tesseract.js` (on-device text reading, English), `pdfjs-dist` (PDF text). Both are served from
  DocVault's own website, not from outside.
- Tests: guessing rules on sample texts (PAN, Aadhaar, passport, DL, RC, policy, marksheet); joining front/back;
  move vs copy in the pretend Drive; a browser click-through of pick → check list → import; no file content in any
  request to DocVault's server.

## 5. Owner's setup (one time, ~5 minutes)

Google Cloud → DocVault project: enable **Google Picker API**; create an **API key** restricted to websites
`https://docvault-app.pages.dev/*` and `http://localhost:5210/*` and to the Picker API only. Paste the key here (it
is public by design).

## 6. Questions for the owner

1. Aadhaar: keep only the **last 4 digits** by default (recommended), or the full number?
2. **50 files** per round OK?
3. Join front + back into one document automatically (recommended), or always one file = one document?
