# Status

Last updated: **17 Dec 2026**

## Where things stand

| | State |
|---|---|
| Code | `main` pushed to `origin` (github.com/ShiwamPaudel/nidanyo-accurex), deployed by Vercel. The 16 Dec 2026 version adds Sync, optional short codes, the new look, dark mode and the phone layout (see `memory.md`) |
| Latest release | 17 Dec 2026: ranges by gender/age, Units & Methods, Microbiology lists, collected and printed times on reports. Migration 0022 applied to production the same day, before the push |
| Test entries | The test patient, 2 visits, 2 bills and their payments of 16 Dec 2026 were deleted on 17 Dec 2026 at the owner's request, and numbering restarted. Copy: `backups/accurex-test-entries-removed-2026-12-17.json` (this PC only) |
| Database | New Turso database for Accurex (Mumbai). All 23 migrations (0000–0022) applied; **Price list imported 16 Dec 2026:** 498 tests, 33 profiles, 1 package, 4 new departments. Later that day all 309 OUTSOURCE rows were added as tests in a new billing-only department, **Outsource** (807 tests in all): billed, never on reports. Short codes were added to the common tests, outsource ones included (about 530 have one); the lab's own codes win over ours. Copy from before: `backups/accurex-before-codes-and-panels-2026-12-16.json`. No patients at that time. Backup from just before: `backups/accurex-before-price-list-2026-12-16.db` (this PC only) |
| Admin login | `admin@accurexdiagnostic.com.np`, display name `adminaccurex`. Sign-in is by **email**. Password is in `.env.local` only |
| Super Admin login | Infobytes only. Created on production 16 Dec 2026, shown as "System Support". `npm run db:super-admin` resets its password. ID and password are in `.env.local` |
| Vercel | Live |
| Address | `https://lab.accurexdiagnostic.com.np`, answering since 15 Dec 2026. The earlier temporary address returns 404 |
| File storage | Goes to Turso until a private Vercel Blob store is connected, then to Blob automatically |
| SMS / email | Off. No provider configured |

## Waiting on the user

1. Check `NEXT_PUBLIC_APP_URL` in Vercel is `https://lab.accurexdiagnostic.com.np` and redeploy if it was changed. Connect a **private** Blob store if not done.
2. Fill in the lab: logo and letterhead, **sample type, unit and reference range of each test, tests inside each profile** (all left empty on purpose), report signatures, staff accounts. Then press Sync.
3. Confirm with the lab what to do with the price list rows under SPECIAL (still skipped, among them CBC, D-Dimer, AMH, Hs-CRP, Procalcitonin) and the likely duplicates listed in `memory.md`.
4. Ranges and units to correct in Tests (17 Dec 2026): **Testosterone, female under 50 is typed `0.084-0.0480`** (low is above high; the lab must give the right value); ALT, AST, ALP and GGT have the unit mg/dL, normally U/L. 28 tests have a typed range without low/high, so they don't flag until the range is entered (Male/Female ones with "Range by gender / age").
5. Merge duplicate units and methods (mg/dL and mg/dl, ng/mL and ng/ml, GOD/POD and GOD-POD). Replace the test signature "Test Signarure" before real reports go out.
6. After deploying: check one image upload end to end. Blob could not be tested before it was connected.

## Catalogue bugs fixed 7 Dec 2026

- **Saving a multi-value test no longer blanks unapproved results.** `saveParams` in `catalog-actions.ts` updates `test_parameters` in place. Keep it that way: results and analyzer channels point at those ids.
- **Pick-list choices can be typed** (`ChoicesInput` in `test-manager.tsx` keeps the raw text).
- **A new test's report note is saved on create.**
- **Differential count autofill removed.** It guessed values (lymphocytes = 90 − neutrophils). Enter now only moves to the next box.

## Catalogue gaps, not built

- No critical-low box on the form. One organism per culture.
- Positive/Reactive is never flagged; a half-filled multi-value test can be submitted.

## Known issues, left as they are

- **"Ask patients to verify their phone" never did anything.** The setting was saved but no page read it, so it was taken off Lab Profile. The column `require_phone_verification` remains.
- **No change-password screen.** Passwords are changed in Settings → Users.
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
