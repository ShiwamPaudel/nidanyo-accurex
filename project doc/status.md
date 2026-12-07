# Status

Last updated: **7 Dec 2026**

## Where things stand

| | State |
|---|---|
| Code | `main` pushed to `origin` (github.com/ShiwamPaudel/nidanyo-accurex), latest `bfd20ca`. **Uncommitted on this PC:** role dashboards, report text and signature settings, patient portal connection, Accurex + Nidanyo badge |
| Database | New Turso database for Accurex (Mumbai). 18 migrations (0000–0017) applied; **0018 is written but NOT applied**, basics loaded, **no tests and no patients yet** |
| Admin login | `admin@accurexdiagnostic.com.np`, display name `adminaccurex`. Sign-in is by **email**. Password is in `.env.local` only |
| Vercel | **Not set up yet.** The user is doing this. Steps in `deployment.md` |
| Address | `https://lab.accurexdiagnostic.com.np` recommended and set in `.env.local`; user has not confirmed it |
| File storage | Goes to Turso until a private Vercel Blob store is connected, then to Blob automatically |
| SMS / email | Off. No provider configured |

## Waiting on the user

0. **Approve applying migration `0018_report_layout` to production.** The uncommitted code fails on any database without it, so it must be applied before deploying or running the app locally against production.
1. Deploy on Vercel, connect a **private** Blob store, add the subdomain (`deployment.md`).
2. Fill in the lab: logo and letterhead, departments, tests with prices and ranges, profiles, report signatures, staff accounts. The app can't bill until tests exist.
3. After deploying: check one image upload end to end. Blob could not be tested before it was connected.

## Catalogue bugs found 7 Dec 2026, NOT fixed (user asked only for a check)

- **Saving a multi-value test blanks unapproved results.** `saveTest` deletes and recreates `test_parameters` with new ids; saved values and analyzer mappings point at the old ids. Confirmed in the browser.
- **Pick-list choices can't be typed.** The Choices box in `test-manager.tsx` re-parses on each key, so spaces and commas vanish ("Pale yellow, Red" becomes "PaleyellowRed").
- **A new test's report note is lost** (`description` missing from the insert in `saveTest`); it saves on a later edit.
- **Differential count autofill invents values** (`autofillDc`: lymphocytes = 90 − neutrophils, and so on).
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
