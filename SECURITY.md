# Security

DocVault holds identity and property papers, so security comes first.

## How DocVault is built to keep documents private

- Documents and their details are stored only in each user's own Google Drive, read and written directly from the
  user's browser. DocVault's server never receives them (`tests/store.test.mjs` and the browser tests check that no
  request to the server carries document data).
- Google permission `drive.file`: DocVault can see only the files it created, never the rest of a user's Drive.
- Google's key stays in the page's memory only; it is never stored or sent to DocVault's server.
- The server database (`supabase/migrations`) has two tables, both with row-level security: `profiles` (own row only)
  and `error_reports` (written only through a function that removes numbers; readable only by admins).
- The app locks after 5 minutes without use; optional 2-step login (authenticator app); sign out on every device.
- Strict Content-Security-Policy (`public/_headers`): only DocVault's server and Google; no third-party scripts.

## Reporting a problem

Please report security problems privately to **docvault8@gmail.com**, not in a public issue.
Describe what you found and how to repeat it. We will answer within a few days and fix confirmed problems first.
