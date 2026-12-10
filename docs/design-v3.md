# DocVault: final design (version 3, "nobody else can see")

Status: **approved ("start", 10-12-2026); Step 1 built on the local copy, not online.** Replaces docs/platform-design.md (version 2) and
docs/phase-1-design.md (version 1). Decisions by the platform owner on 10-12-2026: zero-knowledge design OK; sign up with
email + password **and** Google; English only; theme **Maroon**; numbers hidden until the eye is pressed; app locks after
5 minutes; optional "dates only" phone reminders (Step 2).

## 1. The promise to every user

> Your documents and their details are stored **only in your own Google Drive**. DocVault's servers never receive them,
> so nobody else (no other user, not the people who run DocVault) can see them.

## 2. Who holds what

| Where | What | Who can read it |
|---|---|---|
| **User's Google Drive**, folder `DocVault/` | `DocVault data (do not edit).json`: people, categories, document details, history. Files: `Ronit/Identity/Passport (Front) - scan.pdf` | Only that user (and Google, as with any Drive file) |
| **User's phone / browser** | The Google Drive key (1 hour, renewed by Google), the open data while unlocked | Only that user; cleared on lock and sign-out |
| **DocVault server (Supabase)** | Login (email, sign-up date, 2-step on/off), error reports with no document data; later, if the user switches reminders on: bare expiry dates with a random id | The user (own row); the admin sees counts and errors only |
| **Public code (GitHub)** | The app's code, open source | Everyone, so anyone can check there is no backdoor. No keys or secrets in it. |

## 3. Signing up and in

- **Sign up** page: name, email, password (at least 10 characters) → confirmation email → signed in. Or **Continue
  with Google** (one tap). Nobody adds users by hand.
- **Sign in**: email + password, or Google. **Forgot password** by email.
- Optional **2-step** code (authenticator app) under My account.
- **Connect your Google Drive** right after the first sign-in (Google's screen: "see only the files DocVault creates").
  An email + password user picks any Gmail here; their documents go to that Gmail's Drive.
- **Auto-lock after 5 minutes** without use: the documents are cleared from the screen and memory; unlock with the
  password (or Google) and the 2-step code if on.
- **Delete my account**: removes the login and everything on DocVault's server; asks whether to also move the
  DocVault folder in Drive to the bin.

## 4. Inside the app (unchanged from what you have tried)

Home with a tile per person and Family → Person → Category → Document; Expiring soon; search; add / edit / renew
(old copy kept) / delete; files with labels (Front, Back…); numbers hidden until the eye; history; Mom / Dad or
their names. English only. Maroon theme.

Saving: every change is written to the data file in the user's Drive straight away. If the same account changed it
from another device in the meantime, DocVault reloads it first and applies the change on top (nothing is lost).

## 5. The small server database

| Table | Holds |
|---|---|
| `profiles` | id, display name, created, `is_admin` (gives NO document access: there are none to access) |
| `error_reports` | time, app version, page name (no ids), short error text with long numbers masked; never document content |
| `reminder_dates` *(Step 2, only if the user switches it on)* | user, random id, expiry date: no names, no numbers |

Row rules: a user reads only their own profile; nobody reads error reports except admins; the tests check this.

**Admin page** (only for `is_admin`): number of users, sign-ups per week, error reports. No user list with documents,
because the server has none.

## 6. Security checklist (built in and tested)

1. No document data on DocVault's server, by design; the tests check that the app never sends any there.
2. Google Drive permission "drive.file": DocVault sees only the files it created, never the rest of the Drive.
3. The Google Drive key stays in the browser memory; it is never stored by DocVault.
4. Strict browser rules: the page may talk only to DocVault's server and Google; no ads, no analytics, no outside
   scripts; HTTPS only; nothing private in web addresses.
5. Auto-lock (5 min), sign out on every device, optional 2-step, numbers hidden.
6. Error reports are cleaned before sending (no numbers, no names of documents).
7. Full security review and Supabase's security check before going live; the owner's Supabase, Cloudflare, Google
   Cloud and GitHub accounts all with 2-step verification.
8. Open source with a security policy (how to report a problem privately).

**Honest limits:** the data is as safe as the user's Google account, so the app asks users to turn on Google 2-step
verification. If a user deletes the DocVault folder in their Drive, or loses their Google account, their documents
are gone: DocVault keeps no copy (that is the promise). The app shows this clearly at sign-up.

## 7. Accounts and services (free)

| Service | Used for | Notes |
|---|---|---|
| Supabase (owner's personal Gmail) | logins, the small database | Free plan |
| Email sender (e.g. Brevo free) | confirmation + password emails | Supabase's built-in email is for testing only (a few per hour) |
| Google Cloud project "DocVault" | Google sign-in + Drive permission | Publish the app; brand verification (free, needs privacy page) |
| Cloudflare Pages | the website | `docvault-app.pages.dev`, or an own domain later |
| GitHub | public code | open source licence (AGPL-3.0 suggested: copies must stay open) |

## 8. What changes in the code already built

- Kept: all screens, components, Maroon theme, date handling, file picker, tests approach.
- New: a "Drive store" in the app (read / save the data file, upload / open / move / trash files directly with
  Google), sign-up, lock screen, admin page, error reports, delete account, privacy / terms pages.
- Removed: the document tables, the two server functions (Drive and logins), the logins / roles screens, the
  language and theme samples.
- Tests: the data rules (renew, expiry, history) as unit tests; a pretend Google Drive for end-to-end tests; the
  server database rules; a browser click-through with **two users side by side** checking neither sees the other.

## 9. Steps

1. **Step 1 (this build):** everything above except phone reminders, on the local copy for you to try.
2. **Go live** after your check: accounts, Google verification, security review.
3. **Step 2:** optional "dates only" phone reminders; later, sharing a DocVault folder with family.
