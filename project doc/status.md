# Status

Last updated: **7 Dec 2026**

## Where things stand

| | State |
|---|---|
| Code | `main` pushed to `origin` (github.com/ShiwamPaudel/nidanyo-accurex), latest `2665fc4` |
| Database | New Turso database for Accurex (Mumbai). 18 migrations (0000–0017) applied, basics loaded, **no tests and no patients yet** |
| Admin login | `admin@accurexdiagnostic.com.np`, display name `adminaccurex`. Sign-in is by **email**. Password is in `.env.local` only |
| Vercel | **Not set up yet.** The user is doing this. Steps in `deployment.md` |
| Address | `https://lab.accurexdiagnostic.com.np` recommended and set in `.env.local`; user has not confirmed it |
| File storage | Goes to Turso until a private Vercel Blob store is connected, then to Blob automatically |
| SMS / email | Off. No provider configured |

## Waiting on the user

1. Deploy on Vercel, connect a **private** Blob store, add the subdomain (`deployment.md`).
2. Fill in the lab: logo and letterhead, departments, tests with prices and ranges, profiles, report signatures, staff accounts. The app can't bill until tests exist.
3. After deploying: check one image upload end to end. Blob could not be tested before it was connected.

## Known issues, left as they are

- **"Page X of Y" doesn't appear on staff report prints.** `paged.js` fails because its target is `display:none`; the plain layout prints instead, correctly. Happens with or without images. Forcing it on gave a blank last page and a cut footer.
- **Commits `354e50d` and `464c74c` still show Claude as co-author.** Removing that needs a force-push; not requested.
- **Reopening a result doesn't always take the public link offline.** If other tests on the visit are approved and paid, the link shows those.
- **Client portal:** `clients.portal_status` exists, but no portal is built.
- **No backup routine is set up in this project.**

## Ideas raised, not built

- Moving off Turso if monthly limits are hit. See "If Turso gets too small" in `database.md`.
- "Collection by referrer" card on Financial Reports.
- UNIQUE constraint on `bills.visit_id` and `report_links.visit_id`.
