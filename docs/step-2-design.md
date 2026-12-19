# DocVault Step 2: reminders, family sharing, Play Store (DRAFT, 19-12-2026)

Status: section 1 (reminders) **approved and built 19-12-2026**. Sections 2–4 wait for approval.

The promise does not change: documents and their details live only in each user's own Google Drive. Nobody else,
including the admin, can see them.

---

## 1. Expiry reminders on the phone (opt-in, "dates only")

### What the user sees
- Settings → **Reminders** → "Remind me before documents expire" (off by default).
- When they turn it on, the app explains that **only expiry dates** go to the DocVault server. No document names,
  numbers or person names are sent.
- Choices: when to remind (**30, 15, 7, 3, 1 days before** and on the day; default 30, 7, 1 and on the day), and
  **how** (phone notification, email, or both).
- A message reads: *"A document in DocVault expires on 05-01-2027. Open DocVault to see which one."* Tapping it opens
  the Expiring list, where the app (unlocked, on the device) shows which document it is.

### How it works
- Every time the vault is opened or changed, the browser sends the server the list of expiry dates, each with how
  many documents expire that day, and nothing else: `[{ "d": "2027-01-05", "n": 2 }]` (no ids at all).
- **Server, new tables** (one migration):
  - `reminder_dates`: user, random id, expiry date. Each user can only read and change their own rows.
  - `push_devices`: user, phone or browser push address. Removed on sign-out from that device.
  - `reminder_settings`: user, on or off, days before, phone and/or email.
- **An hourly job** (pg_cron → function `send-reminders`) sends each user's reminders on the first run after 9:00 in
  their own time zone: a phone notification (Web Push) and/or an email (the docvault8 Gmail sender, about 500 a day).
  Each step is recorded so it is never sent twice.
- Turning reminders off, or deleting the account, removes every date for that user at once.
- The phone needs a small **service worker** (a background script). On an iPhone, notifications work only after
  DocVault has been "Added to Home Screen" (iOS 16.4 or newer). Email works everywhere.

### What it means for the promise
The server learns **that** a user has something expiring on a date, but never **what** it is or **whose** it is.
This is the one exception to "the server knows nothing", and it is only switched on by the user.

### Setup needed from the platform owner
- Nothing secret to copy for notifications: the function makes its own key pair and keeps it in the Supabase Vault.
- Run the migration, deploy the function, add the Gmail app password as a function secret (for email), run the
  schedule script. Steps: docs/setup.md section 5.

---

## 2. Family sharing

### The idea
Share one person's folder (for example only "Mom") or the whole DocVault with a family member's Gmail. They open
**their own** DocVault account and see those documents, either view-only or able to add and edit.

### How it would work (zero-knowledge)
Sharing is done by **Google Drive's own sharing**: DocVault asks Google to share the chosen folder with the other Gmail.
The documents never pass through the DocVault server. The family member's DocVault then reads the shared folder
straight from Google.

### Open question that decides the design
DocVault uses Google's limited "only files you chose" permission (drive.file). With that permission, Google may not
let the family member's DocVault see inside a folder someone shared with them, the same unknown as **picking a
whole folder** in Import (released 14-12).

- **If whole-folder picking works on your phone:** the family member picks the shared folder once in Google's window,
  and DocVault can read it. Sharing can be built as described.
- **If it does not work:** the alternative is that the family member opens the shared folder in the Google Drive app
  (view-only, without DocVault's lists and expiry dates). Getting full access inside DocVault would need Google's
  wider "see all Drive files" permission, which requires a paid Google security audit. Not recommended.

So: **test whole-folder Import first**, then decide.

### Decisions needed from you
1. View-only, or also add and edit?
2. Share one person at a time, or the whole DocVault?

---

## 3. Play Store app

DocVault is wrapped as an Android app (a "Trusted Web Activity"): the Play Store app opens docvault-app.pages.dev
full-screen, with no browser bar. Updates to the website reach the app automatically; no new Play Store version is
needed for normal changes.

### What I prepare
- The service worker from section 1 (Google requires one).
- The app package made with Google's Bubblewrap tool or PWABuilder.
- The file `/.well-known/assetlinks.json`, which proves the app and website belong together.

### What you do (cost and time)
- Create a **Google Play developer account**: **US$25 once**, plus ID verification (a few days).
- Fill in the store listing (description, screenshots), the Data safety form (email, error reports; no documents) and
  the content rating. The privacy policy page already exists.
- **New personal accounts must run a closed test with at least 12 testers for 14 days** before going public.

---

## 4. Security check by an outside expert

- Free, now: the public security header scan is already clean (HSTS, strict CSP, no framing, no referrer).
- Before promoting widely: a paid web security test (penetration test) by a professional firm, typically a few days
  of work. Suggested once there are real users beyond family and friends.
- Already on: GitHub secret scanning, push protection, private vulnerability reporting, Dependabot.

---

## Suggested order

1. You test whole-folder Import on your phone (decides family sharing).
2. **Reminders** (section 1): about 1 day of work, plus your two setup steps.
3. **Service worker + Play Store** (section 3), once your Play account is ready.
4. **Family sharing** (section 2), depending on step 1.
