# DocVault: running it

Design: [design-v3.md](design-v3.md). Users' documents live only in their own Google Drive; this project's server
(Supabase) keeps accounts and error reports only.

## 1. Try it on this computer (no accounts needed)

```
npm install
npm run local -- --sample      # pretend Supabase + pretend Google (separate accounts); forgets everything when stopped
VITE_SUPABASE_URL=http://localhost:54420 VITE_SUPABASE_PUBLISHABLE_KEY=local-anon \
VITE_GOOGLE_CLIENT_ID=local VITE_GOOGLE_API=http://localhost:54420/__google npx vite --port 5210
```

Open http://localhost:5210. Demo account `ronit@example.com` / `DocVault@2026` (also the admin), with a sample family.
Anyone can sign up (email, or "Continue with Google" with any made-up Gmail). **Testing only: never put real
documents in it.**

Checks: `npm test` (server database rules, the DocVault rules, Drive storage with two accounts).

## 2. Going live (the platform owner's accounts, all free)

Turn on 2-step verification on every account below first: they are the keys to the platform.

1. **Supabase** (personal Gmail): new project, region Mumbai.
   - `npx supabase link --project-ref <ref>` then `npx supabase db push`
     (or paste each file of `supabase/migrations/` into the SQL Editor, oldest first, and run it)
   - Authentication → Sign In / Providers: Email on (confirm email on), **Google on** (client ID + secret from step 3).
   - Authentication → Multi-Factor: TOTP on.
   - Authentication → URL Configuration: Site URL `https://<name>.pages.dev`; Redirect URLs `https://<name>.pages.dev/**`.
   - Authentication → Emails → SMTP: an email sender (e.g. Brevo free plan). Supabase's own sender is only for testing.
   - Make yourself admin (SQL editor): `update profiles set is_admin = true where id = '<your user id>';`
2. **Google Cloud** (personal Gmail): project "DocVault".
   - APIs & Services → Library → **Google Drive API** → Enable.
   - Google Auth Platform → Branding: name DocVault, support email, logo, home page, **privacy policy** and **terms**
     links (`/privacy`, `/terms`). Audience: External → **Publish app**. Data access: `openid`, `email`, `profile`,
     `.../auth/drive.file`. Then ask for **brand verification** (free, a few days).
   - Clients → Create client → Web application:
     - Authorised JavaScript origins: `https://<name>.pages.dev` (and `http://localhost:5173` for testing)
     - Authorised redirect URIs: `https://<ref>.supabase.co/auth/v1/callback` (for Google sign-in through Supabase)
   - The client ID goes into the app (`VITE_GOOGLE_CLIENT_ID`) and into Supabase's Google provider; the client secret
     only into Supabase.
   - **Import from Drive** (optional): APIs & Services → Library → **Google Picker API** → Enable. Credentials →
     Create credentials → **API key** → Edit: Application restrictions **Websites** = `https://<name>.pages.dev/*`
     (and `http://localhost:5210/*`), API restrictions **Restrict key** = Google Picker API only. The key is public by
     design; it goes into `.env.production` as `VITE_GOOGLE_PICKER_KEY`. Without it, Import stays hidden.
3. **Cloudflare Pages** (automatic: every push to `main` is tested and deployed by `.github/workflows/deploy.yml`): build with `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (publishable key, **never**
   the secret key) and `VITE_GOOGLE_CLIENT_ID`; then
   `npx wrangler pages deploy dist --project-name <name> --branch main`.
   `public/_headers` sets the strict browser rules (only DocVault's server and Google are allowed). Its `connect-src` names the Supabase project (`angyzsbzsegtloxbgzax.supabase.co`): a copy on another project must change it there.
4. **GitHub**: public repository, with a licence (AGPL-3.0 suggested) and `SECURITY.md`. Never commit `.env.local`.
5. Before announcing it: security review of the code, Supabase → Advisors (security), and a full try-out with a real
   Gmail on a phone and a laptop.
