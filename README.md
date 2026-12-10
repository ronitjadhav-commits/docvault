# DocVault

A family's important documents in one place, **kept only in your own Google Drive**. DocVault's servers never receive
your documents or their details, so nobody else can see them, including the people who run DocVault.

- Person → Category → Document; expiring soon; renew (old copy kept); search; numbers hidden until you tap the eye.
- Sign up with email + password or with Google. Connect any Gmail's Drive; everything goes into its "DocVault" folder.
- Locks itself after 5 minutes; optional 2-step login; delete your account any time.
- The server keeps only accounts and cleaned error reports (`supabase/migrations`), checked by tests.

Design: [docs/design-v3.md](docs/design-v3.md) · Running it: [docs/setup.md](docs/setup.md) · Security: [SECURITY.md](SECURITY.md)

```
npm run local -- --sample   # local stand-in (testing only)
npm test                    # server database rules, DocVault rules, Drive storage with two accounts
npm run build
```

## Licence

DocVault is open source under the [GNU AGPL-3.0](LICENSE): you may use, study and change it; if you run a changed copy for others, you must publish your changes too.
