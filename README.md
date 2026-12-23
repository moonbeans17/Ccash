# CCash

CCash is a cloud-synced personal budget planner with separate Ann, Real and Household profiles, semi-monthly payday views, shared bills, shopping lists and reminders.

The site runs on Vercel with a server-side sign-in. A private Vercel Blob store retains the financial records in PHP across signed-in devices. Existing device records migrate into an empty cloud profile; device backups remain available. Backups are exported from each profile. No financial records or credentials are stored in this repository.

## Run tests

Node.js 24 or later:

```sh
npm test
```

## Deploy

Import this repository into Vercel and select the Other framework preset. The included vercel.json routes the homepage and index.html through the authentication function. Public assets are in public/ and gated HTML templates are in private/.

Configure these sensitive environment variables in Vercel:

- CCASH_PASSWORD_HASH — a random 16-byte salt encoded as hex, a colon, and the 64-byte Node.js scrypt password hash encoded as hex.
- BLOB_READ_WRITE_TOKEN — automatically configured by connecting a private Vercel Blob store.
- CCASH_SESSION_SECRET — a cryptographically random 32-byte secret encoded as hex.

The username is admin. The password hash should be derived from your chosen password without committing the password or environment values. The session cookie expires after eight hours.

The source design system is MIT licensed (see licenses/web-app-design.txt). Lucide icon credits are in public/icons/CREDITS.json.
