# Status

Last updated: **7 Dec 2026**

## Where things stand

| | State |
|---|---|
| Code | `main` pushed to `origin` (github.com/ShiwamPaudel/nidanyo-accurex), latest `948be49`. **Uncommitted on this PC:** Next.js 15.5.20 → 15.5.29 and other security updates, image-resizing endpoint switched off. **Push these before the first deploy** |
| Database | New Turso database for Accurex (Mumbai). All 19 migrations (0000–0018) applied, basics loaded, **no tests and no patients yet** |
| Admin login | `admin@accurexdiagnostic.com.np`, display name `adminaccurex`. Sign-in is by **email**. Password is in `.env.local` only |
| Vercel | **Not set up yet.** The user is doing this. Steps in `deployment.md` |
| Address | `https://nidanyo-accurex.infobytesnepal.com` for now (set in `.env.local`, DNS not added yet). Accurex's own domain is pending |
| File storage | Goes to Turso until a private Vercel Blob store is connected, then to Blob automatically |
| SMS / email | Off. No provider configured |

## Waiting on the user

1. Deploy on Vercel, connect a **private** Blob store, add the subdomain (`deployment.md`).
2. Fill in the lab: logo and letterhead, departments, tests with prices and ranges, profiles, report signatures, staff accounts. The app can't bill until tests exist.
3. After deploying: check one image upload end to end. Blob could not be tested before it was connected.

## Catalogue bugs fixed 7 Dec 2026

- **Saving a multi-value test no longer blanks unapproved results.** `saveParams` in `catalog-actions.ts` updates `test_parameters` in place. Keep it that way: results and analyzer channels point at those ids.
- **Pick-list choices can be typed** (`ChoicesInput` in `test-manager.tsx` keeps the raw text).
- **A new test's report note is saved on create.**
- **Differential count autofill removed.** It guessed values (lymphocytes = 90 − neutrophils). Enter now only moves to the next box.

## Catalogue gaps, not built

- **Age/sex reference ranges:** `test_parameters.ref_overrides` exists but nothing reads or writes it. No critical-low box on the form.
- Positive/Reactive is never flagged; a half-filled multi-value test can be submitted.

## Known issues, left as they are

- The report footer sits right under the content on a short last page, not at the bottom of the sheet.
- **"Page X of Y" doesn't appear on staff report prints.** `paged.js` fails because its target is `display:none`; the plain layout prints instead, correctly. Happens with or without images. Forcing it on gave a blank last page and a cut footer.
- **Commits `354e50d` and `464c74c` still show Claude as co-author.** Removing that needs a force-push; not requested.
- **Reopening a result doesn't always take the public link offline.** If other tests on the visit are approved and paid, the link shows those.
- **Client portal:** `clients.portal_status` exists, but no portal is built. (The *patient* portal connection is separate: `docs/patient-portal-api.md`.)
- **No backup routine is set up in this project.**

## Ideas raised, not built

- Moving off Turso if monthly limits are hit. See "If Turso gets too small" in `database.md`.
- "Collection by referrer" card on Financial Reports.
- UNIQUE constraint on `bills.visit_id` and `report_links.visit_id`.
